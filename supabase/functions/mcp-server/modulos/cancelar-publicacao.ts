/**
 * MCP 2.50.0 (30/11/2026): cancela publicações da Agenda como a pessoa conectada,
 * igual ao botão "Cancelar publicação" (EditorialDetailSheet → transitionPublication
 * → transition_editorial_publication com p_action='cancel').
 *
 * A regra fica no banco: a RPC confere auth.uid() e editorial_can_publish_client,
 * recusa publicada e grava editorial_events 'publication_cancelled' com o motivo
 * (p_failure_reason). O trigger autopublish_publication_transition_trg cancela o job
 * pendente do publicador e recusa (55000) se o envio à rede já começou. Este módulo
 * não escreve em tabela nenhuma: só lê a publicação e chama a RPC.
 *
 * Nada é apagado. Reabrir cancelada continua ação humana na Agenda.
 */

import { z } from 'https://esm.sh/zod@3.23.8';
import type { ToolDefinition } from '../../_shared/mcp-tools.ts';
import type { AuthContext } from '../../_shared/mcp-auth.ts';
import { DataScopeError } from '../../_shared/mcp-auth.ts';
import { dataScopeAllowsClient } from '../../_shared/mcp-security.ts';
import { MCP_VERSION } from '../../_shared/mcp-release.ts';
import { db } from './aceleriq-read-services.ts';
import { rpcComoPessoa, umaVez } from './mcp-mesas-acoes.ts';
import { feitoPor } from './mcp-mesas-ponte.ts';

const NOME = 'aceleriq_cancelar_publicacao';
const UUID = z.string().uuid();
const MAX_IDS = 50;
const MAX_NOTA = 500;

export const AVISO_DO_CANCELAMENTO =
  'Nada foi apagado: a publicação e o histórico ficam na Agenda. Reabrir é ação humana na Agenda.';

export const cancelarSchema = z.object({
  publication_id: UUID.optional(),
  publication_ids: z.array(UUID).min(1).max(MAX_IDS).optional(),
  confirmar: z.literal(true),
  motivo: z.string().trim().min(5).max(300).optional(),
  idempotency_key: z.string().trim().min(8).max(120),
}).strict().refine(
  (v) => (v.publication_id === undefined) !== (v.publication_ids === undefined),
  { message: 'Mande publication_id OU publication_ids (exatamente um dos dois).' },
);

export type EntradaDoCancelamento = z.infer<typeof cancelarSchema>;

export type MotivoDaRecusa =
  | 'nao_encontrada'
  | 'fora_do_escopo'
  | 'ja_publicada'
  | 'em_andamento_no_publicador'
  | 'aprovacao_mudou'
  | 'aprovacao_em_andamento'
  | 'post_indisponivel'
  | 'sem_permissao'
  | 'versao_mudou'
  | 'erro_da_agenda';

export interface ItemDoCancelamento {
  publication_id: string;
  resultado: 'cancelada' | 'ja_cancelada' | 'recusada';
  motivo_recusa?: MotivoDaRecusa;
  erro?: string;
  status: string | null;
  version: number | null;
  cancelada_por: string | null;
  cancelada_em: string | null;
}

type Publicacao = { id: string; client_id: string; post_id: string | null; status: string; version: number };

export interface DependenciasDoCancelamento {
  // deno-lint-ignore no-explicit-any
  banco: { from(tabela: string): any };
  rpc: (nome: string, args: Record<string, unknown>, ctx: AuthContext) => Promise<unknown>;
  umaVez: typeof umaVez;
  agora?: () => Date;
}

/** Ids na ordem pedida, sem repetir. */
export function idsDoPedido(input: EntradaDoCancelamento): string[] {
  const lista = input.publication_ids ?? (input.publication_id ? [input.publication_id] : []);
  return [...new Set(lista.map((id) => id.toLowerCase()))];
}

/** Nota que vai em editorial_events.metadata.failure_reason (motivo + autoria), até 500 caracteres. */
export function notaDoCancelamento(autor: string, motivo?: string): string {
  const base = `Cancelada via MCP ${MCP_VERSION} por ${autor}`;
  return (motivo ? `${base}: ${motivo}` : base).slice(0, MAX_NOTA);
}

/** Falha de infraestrutura (sessão do dono, OAuth, configuração): sobe intacta. */
function falhaDeInfra(e: unknown): boolean {
  return e instanceof Error && /^mesa:(dono_da_chave|exige_oauth|configuracao)\s/.test(e.message);
}

function versaoMudou(m: string): boolean {
  return /40001|publication changed; refresh before transitioning/i.test(m);
}

/** Erro da RPC (ou do trigger) em recusa curta em pt-BR. */
export function traduzirErroDoCancelamento(e: unknown): { motivo: MotivoDaRecusa; erro: string } {
  const m = e instanceof Error ? e.message : String(e);
  if (/55000|envio a plataforma ja foi iniciado|envio à plataforma já foi iniciado/i.test(m)) {
    return {
      motivo: 'em_andamento_no_publicador',
      erro: 'O publicador já começou a enviar esta publicação para a rede. Confira o resultado na Agenda; nada foi cancelado.',
    };
  }
  if (/published records cannot be cancelled/i.test(m)) {
    return { motivo: 'ja_publicada', erro: 'A publicação já foi ao ar e não se cancela. Nada foi mudado.' };
  }
  if (/approval snapshot changed/i.test(m)) {
    return { motivo: 'aprovacao_mudou', erro: 'A aprovação do post mudou. Leia de novo na Agenda antes de cancelar; nada foi cancelado.' };
  }
  if (/approval is in progress/i.test(m)) {
    return {
      motivo: 'aprovacao_em_andamento',
      erro: 'A aprovação deste plano está em andamento: não dá para cancelar agora (crie uma revisão na Agenda). Nada foi cancelado.',
    };
  }
  if (/editorial post is unavailable/i.test(m)) {
    return { motivo: 'post_indisponivel', erro: 'O post desta publicação não está disponível (arquivado ou removido). Nada foi cancelado.' };
  }
  if (/not found or transition access denied/i.test(m)) {
    return { motivo: 'sem_permissao', erro: 'Publicação não encontrada ou a pessoa conectada não pode publicar neste cliente. Nada foi cancelado.' };
  }
  if (versaoMudou(m)) {
    return { motivo: 'versao_mudou', erro: 'A publicação mudou duas vezes durante o cancelamento. Leia de novo na Agenda; nada foi cancelado.' };
  }
  const limpo = m.replace(/^mesa:\S+\s*/, '').replace(/^transition_editorial_publication:\s*/, '').slice(0, 200);
  return { motivo: 'erro_da_agenda', erro: `A Agenda recusou o cancelamento: ${limpo}` };
}

function recusa(id: string, motivo: MotivoDaRecusa, erro: string, pub?: Publicacao | null): ItemDoCancelamento {
  return {
    publication_id: id,
    resultado: 'recusada',
    motivo_recusa: motivo,
    erro,
    status: pub?.status ?? null,
    version: pub?.version ?? null,
    cancelada_por: null,
    cancelada_em: null,
  };
}

async function lerUma(banco: DependenciasDoCancelamento['banco'], id: string): Promise<Publicacao | null> {
  const { data, error } = await banco
    .from('editorial_publications')
    .select('id, client_id, post_id, status, version')
    .eq('id', id)
    .maybeSingle();
  if (error) throw new Error(`Não foi possível ler a publicação agora (${error.message}). Tente de novo.`);
  return (data as Publicacao | null) ?? null;
}

async function cancelarUma(
  pub: Publicacao,
  nota: string,
  autor: string,
  ctx: AuthContext,
  deps: DependenciasDoCancelamento,
  agora: () => Date,
): Promise<ItemDoCancelamento> {
  let atual = pub;
  for (let tentativa = 0; tentativa < 2; tentativa++) {
    if (atual.status === 'cancelled') {
      return { publication_id: atual.id, resultado: 'ja_cancelada', status: 'cancelled', version: atual.version, cancelada_por: null, cancelada_em: null };
    }
    if (atual.status === 'published') {
      return recusa(atual.id, 'ja_publicada', 'A publicação já foi ao ar e não se cancela. Nada foi mudado.', atual);
    }
    try {
      const r = await deps.rpc('transition_editorial_publication', {
        p_publication_id: atual.id,
        p_action: 'cancel',
        p_expected_version: atual.version,
        p_scheduled_at: null,
        p_timezone: null,
        p_permalink: null,
        p_external_post_id: null,
        p_failure_code: null,
        p_failure_reason: nota,
        p_published_at: null,
      }, ctx);
      const resp = (r && typeof r === 'object' ? r : {}) as { status?: string; version?: number; recovered?: boolean };
      if (resp.recovered === true) {
        return { publication_id: atual.id, resultado: 'ja_cancelada', status: resp.status ?? 'cancelled', version: resp.version ?? atual.version, cancelada_por: null, cancelada_em: null };
      }
      return {
        publication_id: atual.id,
        resultado: 'cancelada',
        status: resp.status ?? 'cancelled',
        version: typeof resp.version === 'number' ? resp.version : atual.version + 1,
        cancelada_por: autor,
        cancelada_em: agora().toISOString(),
      };
    } catch (e) {
      if (falhaDeInfra(e)) throw e;
      const m = e instanceof Error ? e.message : String(e);
      if (tentativa === 0 && versaoMudou(m)) {
        // Versão mudou entre a leitura e a RPC: relê uma vez e tenta de novo uma vez.
        // Falha na releitura fica neste item: o lote segue (as já canceladas entram no relatório).
        try {
          const relida = await lerUma(deps.banco, atual.id);
          if (!relida) return recusa(atual.id, 'nao_encontrada', 'Publicação não encontrada.');
          atual = relida;
          continue;
        } catch (e2) {
          if (falhaDeInfra(e2)) throw e2;
          const detalhe = e2 instanceof Error ? e2.message : String(e2);
          return recusa(
            atual.id,
            'erro_da_agenda',
            `Não foi possível reler a publicação agora (${detalhe}). Tente de novo; nada foi cancelado neste item.`,
            atual,
          );
        }
      }
      const t = traduzirErroDoCancelamento(e);
      return recusa(atual.id, t.motivo, t.erro, atual);
    }
  }
  // Só chega aqui se as duas tentativas deram 40001 (a segunda cai no traduzir acima); defensivo.
  return recusa(atual.id, 'versao_mudou', traduzirErroDoCancelamento(new Error('40001')).erro, atual);
}

export async function cancelarPublicacao(
  input: EntradaDoCancelamento,
  ctx: AuthContext,
  deps: DependenciasDoCancelamento = {
    banco: db(),
    rpc: rpcComoPessoa as unknown as DependenciasDoCancelamento['rpc'],
    umaVez,
  },
) {
  const ids = idsDoPedido(input);
  if (ids.length === 0) throw new Error('Invalid input: mande publication_id ou publication_ids.');
  const agora = deps.agora ?? (() => new Date());

  // Uma leitura para todas, com o banco de serviço; o escopo é conferido aqui, antes de qualquer RPC.
  const { data, error } = await deps.banco
    .from('editorial_publications')
    .select('id, client_id, post_id, status, version')
    .in('id', ids);
  if (error) throw new Error(`Não foi possível ler as publicações agora (${error.message}). Tente de novo.`);
  const porId = new Map<string, Publicacao>(((data ?? []) as Publicacao[]).map((p) => [p.id.toLowerCase(), p]));

  const sozinha = ids.length === 1;
  if (sozinha) {
    const p = porId.get(ids[0]);
    if (p && !dataScopeAllowsClient(ctx.dataScope, p.client_id)) {
      throw new DataScopeError('resource is outside this MCP principal data scope');
    }
  }

  const feito = feitoPor(ctx);
  const autor = feito.pessoa ?? `operador ${ctx.keyId}`;
  const nota = notaDoCancelamento(autor, input.motivo);

  return await deps.umaVez(NOME, ctx, input.idempotency_key, async () => {
    const ref = sozinha ? `editorial_publications:${ids[0]}` : `editorial_publications:${ids[0]} (+${ids.length - 1})`;
    if (ctx.resultRefHolder) ctx.resultRefHolder.value = ref;
    const itens: ItemDoCancelamento[] = [];
    // Sequencial: a falha de uma não derruba as outras (só falha de infraestrutura sobe).
    for (const id of ids) {
      const pub = porId.get(id);
      if (!pub) {
        itens.push(recusa(id, 'nao_encontrada', 'Publicação não encontrada.'));
        continue;
      }
      if (!dataScopeAllowsClient(ctx.dataScope, pub.client_id)) {
        itens.push(recusa(id, 'fora_do_escopo', 'O cliente desta publicação está fora do escopo desta credencial. Nada foi lido nem cancelado.'));
        continue;
      }
      itens.push(await cancelarUma(pub, nota, autor, ctx, deps, agora));
    }
    const canceladas = itens.filter((i) => i.resultado === 'cancelada').length;
    const jaCanceladas = itens.filter((i) => i.resultado === 'ja_cancelada').length;
    const recusadas = itens.filter((i) => i.resultado === 'recusada').length;
    return {
      ref,
      resultado: {
        ok: recusadas === 0,
        total: itens.length,
        canceladas,
        ja_canceladas: jaCanceladas,
        recusadas,
        itens,
        aviso: AVISO_DO_CANCELAMENTO,
      },
    };
  });
}

const tool: ToolDefinition = {
  name: NOME,
  title: 'Cancelar publicação',
  description:
    'Cancela publicações da Agenda (planejada, agendada ou com falha) pelo mesmo caminho do botão "Cancelar publicação" (transition_editorial_publication com cancel, como a pessoa conectada). O job pendente do publicador é cancelado junto; se o envio à rede já começou, recusa (em_andamento_no_publicador). Publicada não se cancela (ja_publicada); já cancelada volta ja_cancelada sem refazer. Nada é apagado e reabrir cancelada é ação humana na Agenda (aceleriq_reagendar_publicacao não reabre). publication_id OU publication_ids (até 50, um resultado por item; a falha de uma não derruba as outras). motivo opcional (5 a 300) vai para o histórico da Agenda com a autoria. Exige confirmar=true, idempotency_key, editorial:write e o cliente no escopo.',
  scopes: ['editorial:write'],
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['confirmar', 'idempotency_key'],
    properties: {
      publication_id: { type: 'string', format: 'uuid', description: 'Uma publicação. Não mande junto com publication_ids.' },
      publication_ids: {
        type: 'array',
        items: { type: 'string', format: 'uuid' },
        minItems: 1,
        maxItems: MAX_IDS,
        description: 'Várias publicações (1 a 50; repetidas contam uma vez). Não mande junto com publication_id.',
      },
      confirmar: { type: 'boolean', const: true, description: 'Tem que ser true: tira a publicação da fila de postagem do cliente.' },
      motivo: { type: 'string', minLength: 5, maxLength: 300, description: 'Por que cancelou. Vai para o histórico da Agenda.' },
      idempotency_key: { type: 'string', description: 'Chave estável de 8 a 120 caracteres. Repetir não cancela de novo.' },
    },
  },
  handler: async (input, ctx) => {
    const parsed = cancelarSchema.safeParse(input ?? {});
    if (!parsed.success) throw new Error(`Invalid input: ${parsed.error.issues.map((i) => i.message).join('; ')}`);
    return await cancelarPublicacao(parsed.data, ctx);
  },
};

export const FERRAMENTA_DE_CANCELAR_PUBLICACAO: readonly ToolDefinition[] = [tool];
