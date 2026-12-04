/**
 * MCP 2.53.0 (INF-14): tira uma publicação da Agenda sem apagar nada.
 *
 * Caso real: post agendado (automático ou manual) sem o ok do dono precisa
 * sair da Agenda. As mensagens do MCP já citavam aceleriq_cancelar_publicacao,
 * que não existia. Aqui ela existe e só usa a transição oficial
 * transition_editorial_publication, como a pessoa conectada (auth.uid()):
 *
 * - 'cancel': status → cancelled. O banco recusa publicada, aprovação em
 *   andamento e retrato de aprovação mudado; o gatilho do motor marca o job de
 *   autopublicação como cancelled e recusa se o envio final já saiu.
 * - 'reopen' (voltar_para_planejado, padrão): cancelada → planned, sem
 *   scheduled_at, published_at, permalink e external_post_id. Post, arquivos
 *   e aprovação do post ficam como estão. Se o reopen falhar, a publicação
 *   fica cancelada (fora da Agenda, nada apagado) e a resposta diz isso.
 *
 * Regra do banco (20261111143000): cancelada reaberta volta SEM o selo da
 * aprovação na publicação, de propósito: o robô que agenda sozinho não a pega
 * de novo. A data nova entra por uma pessoa (admin ou gestor) na Agenda.
 */

import { z } from 'https://esm.sh/zod@3.23.8';
import type { ToolDefinition } from '../../_shared/mcp-tools.ts';
import type { AuthContext } from '../../_shared/mcp-auth.ts';
import { DataScopeError } from '../../_shared/mcp-auth.ts';
import { dataScopeAllowsClient } from '../../_shared/mcp-security.ts';
import { db } from './aceleriq-read-services.ts';
import { motorComoPessoa, rpcComoPessoa, umaVez } from './mcp-mesas-acoes.ts';
import { versoesDoPost } from './formato-do-post.ts';
import { ErroDaFerramenta } from './robustez.ts';

const UUID = z.string().uuid();
const ESCRITA = { readOnlyHint: false, idempotentHint: false, destructiveHint: false, openWorldHint: false };

export const cancelarSchema = z.object({
  publication_id: UUID,
  expected_version: z.number().int().min(0),
  confirmar: z.literal(true),
  idempotency_key: z.string().trim().min(8).max(120),
  voltar_para_planejado: z.boolean().default(true),
  motivo: z.string().trim().min(1).max(200).optional(),
}).strict();

/** Etapas do motor em que nada está saindo agora. */
const ETAPAS_PARADAS = new Set(['done', 'failed', 'cancelled']);

/** O teste troca a leitura, as RPCs e o motor; sem deps, o caminho é o de sempre. */
export interface DependenciasDoCancelar {
  // deno-lint-ignore no-explicit-any
  banco: { from(tabela: string): any };
  rpc: (nome: string, args: Record<string, unknown>, ctx: AuthContext) => Promise<unknown>;
  motor: (publicationId: string, ctx: AuthContext) => Promise<{ stage: string; last_error: string | null } | null>;
  umaVez: typeof umaVez;
  agora?: () => Date;
}

type Publicacao = {
  id: string;
  client_id: string;
  post_id: string;
  status: string;
  version: number;
  scheduled_at: string | null;
};

async function lerPublicacao(banco: DependenciasDoCancelar['banco'], id: string): Promise<Publicacao | null> {
  const { data, error } = await banco
    .from('editorial_publications')
    .select('id, client_id, post_id, status, version, scheduled_at')
    .eq('id', id)
    .maybeSingle();
  if (error) throw new ErroDaFerramenta('indisponivel', 'Não foi possível ler a publicação agora. Nada foi alterado.', 'Tente de novo em alguns segundos.', true);
  return (data as Publicacao | null) ?? null;
}

const textoDe = (e: unknown) => (e instanceof Error ? e.message : String(e ?? ''));

/** Recusas conhecidas do banco, em frase que o agente entende. Desconhecida sobe como veio. */
export function recusaDoCancelar(e: unknown): unknown {
  const t = textoDe(e);
  if (/published records cannot be cancelled/i.test(t)) {
    return new ErroDaFerramenta('publicada', 'Esta publicação já foi publicada: não é cancelada nem desagendada. Nada foi alterado.', 'Publicação no ar sai pelo app da rede, por uma pessoa.', false);
  }
  if (/envio a plataforma ja foi iniciado/i.test(t)) {
    return new ErroDaFerramenta('envio_em_andamento', 'O envio para a rede já começou: o painel não garante interromper esta publicação. Nada foi alterado.', 'Confira o resultado na Agenda (ou no perfil) antes de qualquer outra ação.', false);
  }
  if (/approval is in progress/i.test(t)) {
    return new ErroDaFerramenta('aprovacao_em_andamento', 'A aprovação deste post está em andamento com o cliente: a publicação não é cancelada agora. Nada foi alterado.', 'Espere a decisão do cliente ou resolva a aprovação no painel.', false);
  }
  if (/approval snapshot changed/i.test(t)) {
    return new ErroDaFerramenta('aprovacao_mudou', 'O post mudou depois da aprovação: o banco não cancela por cima disso. Nada foi alterado.', 'Leia o post de novo na Agenda; quem mexeu decide o próximo passo.', false);
  }
  if (/publication changed; refresh/i.test(t)) {
    return new ErroDaFerramenta('versao_desatualizada', 'A publicação mudou entre a leitura e o cancelamento. Nada foi alterado.', 'Leia de novo e repita com a versão atual (publication_version).', false);
  }
  if (/transition access denied/i.test(t)) {
    return new ErroDaFerramenta('sem_permissao', 'A pessoa conectada não pode mexer nas publicações deste cliente (só admin ou gestor do cliente). Nada foi alterado.', 'Peça a um admin ou gestor, ou conecte com a conta certa.', false);
  }
  return e;
}

export async function cancelarPublicacao(
  input: z.infer<typeof cancelarSchema>,
  ctx: AuthContext,
  deps: DependenciasDoCancelar = {
    banco: db(),
    // Só a transição oficial, sempre como a pessoa conectada.
    rpc: (_nome, args, c) => rpcComoPessoa('transition_editorial_publication', args, c),
    motor: motorComoPessoa,
    umaVez,
  },
) {
  const pub = await lerPublicacao(deps.banco, input.publication_id);
  if (!pub) throw new Error('Publicação não encontrada.');
  // O cliente primeiro: fora do escopo não vê nem o status.
  if (!dataScopeAllowsClient(ctx.dataScope, pub.client_id)) {
    throw new DataScopeError('resource is outside this MCP principal data scope');
  }
  return await deps.umaVez('aceleriq_cancelar_publicacao', ctx, input.idempotency_key, async () => {
    if (ctx.resultRefHolder) ctx.resultRefHolder.value = `editorial_publications:${pub.id}`;
    // Dentro do umaVez: o replay da mesma chave devolve o sucesso, não a versão velha.
    if (pub.status === 'published') throw recusaDoCancelar(new Error('published records cannot be cancelled'));
    if (pub.version !== input.expected_version) {
      throw new ErroDaFerramenta(
        'versao_desatualizada',
        `A versão atual da publicação é ${pub.version} (você mandou ${input.expected_version}). Leia de novo e mande expected_version ${pub.version}. Nada foi alterado.`,
        'expected_version aqui é editorial_publications.version (o publication_version que as tools da Agenda devolvem), não a versão do post.',
        false,
        { versao_atual: pub.version, versao_enviada: input.expected_version },
      );
    }

    const versoes = async (aviso?: string) => {
      const final = await lerPublicacao(deps.banco, pub.id);
      const v = await versoesDoPost(deps.banco, pub.post_id, pub.id);
      const status = final?.status ?? null;
      const estado = status === 'cancelled' ? 'cancelada' : status === 'planned' ? 'planejada' : status;
      return {
        estado,
        status,
        client_id: pub.client_id,
        post_id: pub.post_id,
        post_version: v.post_version,
        publication_version: final?.version ?? v.publication_version ?? null,
        scheduled_at: final?.scheduled_at ?? null,
        nada_apagado: true,
        ...(aviso ? { aviso } : {}),
        proximo_passo: status === 'cancelled'
          ? 'Fora da Agenda e cancelada. Para voltar a agendar, um admin ou gestor usa "Reagendar" na Agenda do painel (reabrir cancelada é ação humana).'
          : 'Fora da Agenda, planejada e sem data. Quando o dono der o ok: aceleriq_reagendar_publicacao com expected_version = publication_version. Se o banco recusar por falta do selo da aprovação (regra de cancelada reaberta), a data entra por um admin ou gestor na Agenda do painel.',
      };
    };

    // Já fora da Agenda: nada a fazer (não reabre cancelada: isso é ação humana).
    if (pub.status === 'cancelled') {
      return { ref: `editorial_publications:${pub.id}`, resultado: { mudou: false, ...(await versoes('A publicação já estava cancelada (fora da Agenda). Nada foi alterado.')) } };
    }
    // Planejada sem data só é "nada a fazer" quando o pedido é voltar para planejada (o destino já é esse).
    // Com voltar_para_planejado=false o pedido é cancelar de fato (ex.: liberar substitui_post_id).
    if (pub.status === 'planned' && !pub.scheduled_at && input.voltar_para_planejado) {
      return { ref: `editorial_publications:${pub.id}`, resultado: { mudou: false, ...(await versoes('A publicação já estava planejada e sem data (fora da Agenda). Nada foi alterado.')) } };
    }

    // Envio em andamento: o motor pegou a publicação e ainda não terminou. Não mexe.
    let motor: { stage: string; last_error: string | null } | null;
    try {
      motor = await deps.motor(pub.id, ctx);
    } catch (e) {
      // Sem conseguir ler o motor (ex.: credencial sem pessoa), não arrisca.
      if (e instanceof Error && /^mesa:exige_oauth/.test(e.message)) throw e;
      throw new ErroDaFerramenta('indisponivel', 'Não foi possível conferir se o envio para a rede já começou. Nada foi alterado.', 'Tente de novo em alguns segundos.', true);
    }
    const agora = (deps.agora ?? (() => new Date()))();
    // 'queued' com horário no futuro é o job pronto de uma reagendada, ainda sem envio.
    const naFila = motor?.stage === 'queued' && !!pub.scheduled_at && new Date(pub.scheduled_at) > agora;
    if (motor && !ETAPAS_PARADAS.has(motor.stage) && !naFila) {
      throw new ErroDaFerramenta(
        'envio_em_andamento',
        `O envio desta publicação para a rede está em andamento (etapa ${motor.stage}). Não dá para cancelar com segurança agora. Nada foi alterado.`,
        'Espere o envio terminar e confira o resultado na Agenda antes de qualquer outra ação.',
        false,
        { etapa: motor.stage },
      );
    }

    try {
      await deps.rpc('transition_editorial_publication', {
        p_publication_id: pub.id,
        p_action: 'cancel',
        p_expected_version: input.expected_version,
        p_failure_reason: input.motivo ?? null,
      }, ctx);
    } catch (e) {
      throw recusaDoCancelar(e);
    }

    if (!input.voltar_para_planejado) {
      return { ref: `editorial_publications:${pub.id}`, resultado: { mudou: true, ...(await versoes()) } };
    }

    // Reopen com a versão relida (o cancel subiu a versão).
    const cancelada = await lerPublicacao(deps.banco, pub.id).catch(() => null);
    let aviso: string | undefined;
    if (!cancelada || cancelada.status !== 'cancelled') {
      aviso = 'A publicação foi cancelada, mas não deu para reler a versão para voltar a planejada. Ela fica cancelada: fora da Agenda, nada apagado.';
    } else {
      try {
        await deps.rpc('transition_editorial_publication', {
          p_publication_id: pub.id,
          p_action: 'reopen',
          p_expected_version: cancelada.version,
          p_failure_reason: input.motivo ?? null,
        }, ctx);
      } catch (e) {
        const t = textoDe(e);
        const porque = /not approved; create a revision/i.test(t)
          ? 'o banco não reabre plano que não estava aprovado (pede revisão)'
          : t.replace(/^mesa:[a-z_0-9]+\s/, '').slice(0, 300);
        aviso = `A publicação foi cancelada, mas não voltou para planejada (${porque}). Ela fica cancelada: fora da Agenda, nada apagado.`;
      }
    }
    return { ref: `editorial_publications:${pub.id}`, resultado: { mudou: true, ...(await versoes(aviso)) } };
  });
}

const tool: ToolDefinition = {
  name: 'aceleriq_cancelar_publicacao',
  title: 'Cancelar/desagendar publicação',
  description:
    'Tira uma publicação da Agenda SEM apagar nada: desagenda post agendado (automático ou manual) que ainda não tem o ok do dono. Usa a transição oficial (cancel) como a pessoa conectada; com voltar_para_planejado=true (padrão) em seguida reabre (reopen) com a versão relida: a publicação fica planned, sem data. Post, arquivos, legenda e aprovação do post ficam intocados; o job do motor de publicação é marcado cancelado pelo banco. Se o reopen falhar, a publicação fica cancelada (fora da Agenda, nada apagado) e a resposta traz aviso e estado=cancelada. Recusa publicação já publicada e envio em andamento (o motor já pegou e não terminou). Já cancelada: nada muda (mudou=false). Planejada sem data: com voltar_para_planejado=true nada muda (mudou=false); com false, é cancelada de fato (status cancelled). NÃO apaga, NÃO fala com o cliente e NÃO publica. Exige confirmar=true, idempotency_key, editorial:write e o cliente no escopo. expected_version é a versão da PUBLICAÇÃO (editorial_publications.version = publication_version); versão errada volta recusada antes de mudar nada, com versao_atual. motivo opcional e curto fica no histórico. Devolve estado (planejada ou cancelada), status, post_version, publication_version e scheduled_at. Para agendar de novo depois do ok: aceleriq_reagendar_publicacao com o publication_version devolvido; publicação que volta de cancelada fica sem o selo da aprovação (regra do banco), e se o reagendar for recusado por isso a data entra por um admin ou gestor na Agenda do painel.',
  scopes: ['editorial:write'],
  annotations: ESCRITA,
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['publication_id', 'expected_version', 'confirmar', 'idempotency_key'],
    properties: {
      publication_id: { type: 'string', format: 'uuid' },
      expected_version: { type: 'integer', minimum: 0, description: 'Versão atual da PUBLICAÇÃO (editorial_publications.version = publication_version).' },
      confirmar: { type: 'boolean', const: true, description: 'Tem que ser true: tira a publicação da Agenda.' },
      idempotency_key: { type: 'string', description: 'Chave estável de 8 a 120 caracteres. Repetir não cancela de novo.' },
      voltar_para_planejado: { type: 'boolean', default: true, description: 'true (padrão): volta para planejada sem data. false: fica cancelada.' },
      motivo: { type: 'string', maxLength: 200, description: 'Opcional e curto. Ex.: "aguardando ok do Almir".' },
    },
  },
  handler: async (input, ctx) => {
    const parsed = cancelarSchema.safeParse(input ?? {});
    if (!parsed.success) throw new Error(`Invalid input: ${parsed.error.issues.map((i) => i.message).join('; ')}`);
    return await cancelarPublicacao(parsed.data, ctx);
  },
};

export const FERRAMENTA_DE_CANCELAR: readonly ToolDefinition[] = [tool];
