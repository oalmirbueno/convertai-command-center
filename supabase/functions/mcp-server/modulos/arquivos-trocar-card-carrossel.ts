/**
 * MCP 2.52.0 (02/12/2026): aceleriq_arquivos_trocar_card_carrossel.
 *
 * Troca um FILHO de um carrossel já agrupado por uma imagem solta do mesmo
 * cliente e projeto. Mesmo modelo de arquivos-agrupar-carrossel.ts e
 * carrossel-de-arquivos.ts: a raiz é o id do carrossel, os filhos apontam para
 * ela por parent_file_id e a ordem sai do storage_path e do nome "(i/N)".
 *
 * O que fica igual: a raiz, a posição do card, o total, os ids dos outros
 * cards e TODOS os objetos do Storage (nada é movido nem apagado). O card novo
 * recebe o nome do antigo (é o nome que fixa a posição); o antigo sai do grupo
 * como arquivo solto, com outro nome, sem excluir registro nem blob.
 *
 * Por que RPC e não a sequência de UPDATEs do agrupar: aqui duas linhas
 * precisam mudar juntas. trocar_card_de_carrossel (migration 20261202170302)
 * trava a raiz e os dois cards, confere aprovação, visibilidade, membro real,
 * cliente, projeto, MIME e referências, compara com o estado lido aqui e só
 * então escreve, tudo na mesma transação. Nunca fica carrossel pela metade.
 *
 * A capa não troca: ela É a raiz. Trocar a capa mudaria o id do carrossel
 * (post da Agenda, aprovação, envio). O pedido é recusado dizendo isso.
 *
 * Não aprova, não envia ao cliente, não toca em callbacks, portal ou storage.
 */

import { z } from 'https://esm.sh/zod@3.23.8';
import type { ToolDefinition } from '../../_shared/mcp-tools.ts';
import type { AuthContext } from '../../_shared/mcp-auth.ts';
import { DataScopeError } from '../../_shared/mcp-auth.ts';
import { dataScopeAllowsClient } from '../../_shared/mcp-security.ts';
import { auditLog } from '../../_shared/mcp-audit.ts';
import { db } from './aceleriq-read-services.ts';
import { rpcComoPessoa, umaVez } from './mcp-mesas-acoes.ts';
import { ehRpcAusente } from './audio-instagram-regras.ts';
import { ErroDaFerramenta } from './robustez.ts';
import { COLUNAS_DO_ARQUIVO } from './arquivos-agrupar-carrossel.ts';
import {
  type ArquivoDoCarrossel,
  planoDaTroca,
  type PlanoDaTroca,
  rotuloDoEnvio,
} from './carrossel-de-arquivos.ts';

export const NOME_TROCAR_CARD = 'aceleriq_arquivos_trocar_card_carrossel';
const ESCRITA = { readOnlyHint: false, idempotentHint: false, destructiveHint: false, openWorldHint: false };
const UUID = z.string().uuid();

export const trocarCardSchema = z.object({
  root_file_id: UUID,
  card_antigo_id: UUID,
  card_novo_id: UUID,
  confirmar: z.boolean().optional(),
  idempotency_key: z.string().trim().min(8).max(120).optional(),
}).strict().refine((v) => v.confirmar !== true || !!v.idempotency_key, {
  message: 'idempotency_key (8 a 120 caracteres) é obrigatória com confirmar=true',
  path: ['idempotency_key'],
});

export type PedidoDeTrocarCard = z.infer<typeof trocarCardSchema>;

// deno-lint-ignore no-explicit-any
type Consulta = any;
type Resultado = { data: unknown; error: { message: string } | null };

export interface DependenciasDaTroca {
  /** Chave de serviço: só LEITURA (a escrita é a RPC, como a pessoa). */
  banco: { from(tabela: string): Consulta };
  rpc: (nome: 'trocar_card_de_carrossel', args: Record<string, unknown>, ctx: AuthContext) => Promise<unknown>;
  umaVez: typeof umaVez;
  auditar: typeof auditLog;
}

function dependenciasPadrao(): DependenciasDaTroca {
  return { banco: db(), rpc: rpcComoPessoa, umaVez, auditar: auditLog };
}

function lido<T>(r: Resultado, oque: string): T {
  if (r.error) throw new Error(`Não foi possível ler ${oque} agora. Tente de novo.`);
  return r.data as T;
}

const aguardandoMigracao = () =>
  new ErroDaFerramenta(
    'aguardando_migracao',
    'A troca de card de carrossel ainda não existe neste banco (migration 20261202170302 pendente).',
    'Não repita até o Almir aplicar a migração; nada foi alterado.',
    false,
  );

/**
 * Referências que impedem a troca (as mesmas que a RPC confere de novo, com as
 * linhas travadas): o card novo não pode já servir a post, publicação ou
 * trabalho do Estúdio; o antigo e a raiz não podem estar presos a publicação,
 * aprovação do post ou trabalho do Estúdio.
 */
export async function referenciasDaTroca(
  banco: DependenciasDaTroca['banco'],
  clientId: string,
  raizId: string,
  antigoId: string,
  novoId: string,
): Promise<string[]> {
  const [posts, pubsDosArquivos, estudioNovo, estudioAntigo, estudioRaiz, revisoes] = await Promise.all([
    banco.from('editorial_posts').select('id, primary_file_id, archived_at').in('primary_file_id', [raizId, novoId]).eq('client_id', clientId),
    banco.from('editorial_publications').select('id, file_id, status').in('file_id', [antigoId, novoId]).eq('client_id', clientId),
    banco.from('estudio_trabalhos').select('id').eq('client_id', clientId).contains('file_ids', [novoId]),
    banco.from('estudio_trabalhos').select('id').eq('client_id', clientId).contains('file_ids', [antigoId]),
    banco.from('estudio_trabalhos').select('id').eq('client_id', clientId).contains('file_ids', [raizId]),
    banco.from('files').select('id, revision_of_file_id').in('revision_of_file_id', [antigoId, novoId]),
  ]);
  const problemas: string[] = [];
  const postsLidos = lido<Array<{ id: string; primary_file_id: string; archived_at: string | null }> | null>(posts, 'os posts da Agenda') ?? [];
  const pubs = lido<Array<{ id: string; file_id: string; status: string }> | null>(pubsDosArquivos, 'as publicações') ?? [];
  const revs = lido<Array<{ id: string; revision_of_file_id: string }> | null>(revisoes, 'as revisões') ?? [];
  const tem = (r: Resultado, oque: string) => (lido<unknown[] | null>(r, oque) ?? []).length > 0;

  if (postsLidos.some((p) => p.primary_file_id === novoId)) problemas.push('O card novo já é o arquivo principal de um post da Agenda.');
  if (pubs.some((p) => p.file_id === novoId)) problemas.push('O card novo já é o arquivo de uma publicação.');
  if (tem(estudioNovo, 'os trabalhos do Estúdio')) problemas.push('O card novo é de um trabalho do Estúdio.');
  if (revs.some((r) => r.revision_of_file_id === novoId)) problemas.push('O card novo tem revisão ligada a ele.');
  if (pubs.some((p) => p.file_id === antigoId)) problemas.push('O card antigo é o arquivo de uma publicação.');
  if (tem(estudioAntigo, 'os trabalhos do Estúdio')) problemas.push('O card antigo é de um trabalho do Estúdio: troque pela Mesa.');
  if (revs.some((r) => r.revision_of_file_id === antigoId)) problemas.push('O card antigo tem revisão ligada a ele.');
  if (tem(estudioRaiz, 'os trabalhos do Estúdio')) problemas.push('Este carrossel é de um trabalho do Estúdio: troque o card pela Mesa.');

  const vivos = postsLidos.filter((p) => p.primary_file_id === raizId && !p.archived_at).map((p) => p.id);
  if (vivos.length) {
    const pubsDoPost = await banco.from('editorial_publications').select('id, post_id, status').in('post_id', vivos);
    if ((lido<Array<{ status: string }> | null>(pubsDoPost, 'as publicações do post') ?? []).some((p) => p.status !== 'cancelled')) {
      problemas.push('O post da Agenda deste carrossel tem publicação. Use a revisão da Agenda.');
    }
  }
  return problemas;
}

function planoParaResposta(plano: PlanoDaTroca) {
  return {
    root_file_id: plano.root_file_id,
    total: plano.total,
    rotulo: rotuloDoEnvio(plano.total),
    posicao: plano.posicao,
    card_antigo: { file_id: plano.card_antigo_id, nome_depois: plano.nome_do_antigo, sai_do_carrossel: true, apagado: false },
    card_novo: { file_id: plano.card_novo_id, nome_depois: plano.nome_do_novo },
    ordem_antes: plano.ordem_antes,
    ordem_depois: plano.ordem_depois,
    ordem_confere: plano.ordem_confere,
    problemas: plano.problemas,
    ...(plano.avisos.length ? { avisos: plano.avisos } : {}),
  };
}

function traduzir(e: unknown): string {
  const m = String((e as { message?: string })?.message || e || '').replace(/^mesa:rpc_recusada\s+/, '').replace(/^trocar_card_de_carrossel:\s*/, '');
  return m ? m.slice(0, 300) : 'O painel não respondeu. Tente de novo.';
}

export async function trocarCardDeCarrossel(
  input: PedidoDeTrocarCard,
  ctx: AuthContext,
  deps: DependenciasDaTroca = dependenciasPadrao(),
): Promise<Record<string, unknown>> {
  const { banco } = deps;
  const ids = [...new Set([input.root_file_id, input.card_antigo_id, input.card_novo_id])];
  const [arquivosRes, filhosRes, filhosDoNovoRes] = await Promise.all([
    banco.from('files').select(COLUNAS_DO_ARQUIVO).in('id', ids),
    banco.from('files').select(COLUNAS_DO_ARQUIVO).eq('parent_file_id', input.root_file_id),
    banco.from('files').select('id, parent_file_id').eq('parent_file_id', input.card_novo_id),
  ]);
  const arquivos = lido<ArquivoDoCarrossel[] | null>(arquivosRes, 'os arquivos') ?? [];
  const filhos = lido<ArquivoDoCarrossel[] | null>(filhosRes, 'os cards do carrossel') ?? [];
  const novoTemFilhos = (lido<unknown[] | null>(filhosDoNovoRes, 'os cards do arquivo novo') ?? []).length > 0;

  // Fronteira do cliente antes de qualquer resposta com detalhe.
  if ([...arquivos, ...filhos].some((f) => !dataScopeAllowsClient(ctx.dataScope, f.client_id))) {
    throw new DataScopeError('resource is outside this MCP principal data scope');
  }
  const por = (id: string) => arquivos.find((f) => f.id === id) ?? null;
  const raiz = por(input.root_file_id);
  const antigo = por(input.card_antigo_id);
  const novo = por(input.card_novo_id);

  const plano = planoDaTroca(
    input.root_file_id, input.card_antigo_id, input.card_novo_id,
    raiz, filhos, antigo, novo, novoTemFilhos,
    (c) => dataScopeAllowsClient(ctx.dataScope, c),
  );
  if (plano.problemas.includes('fora_do_escopo')) {
    throw new DataScopeError('resource is outside this MCP principal data scope');
  }
  if (!plano.problemas.length && raiz) {
    plano.problemas.push(...await referenciasDaTroca(banco, raiz.client_id, raiz.id, input.card_antigo_id, input.card_novo_id));
  }

  if (input.confirmar !== true) {
    return {
      ok: true,
      simulacao: true,
      pode_trocar: plano.problemas.length === 0,
      client_id: plano.client_id,
      plano: planoParaResposta(plano),
      aviso: 'Simulação: nada foi escrito. Para trocar, chame de novo com confirmar=true e uma idempotency_key. A troca confere tudo de novo no banco, com os cards travados.',
    };
  }
  return await deps.umaVez(NOME_TROCAR_CARD, ctx, input.idempotency_key!, async () => {
    if (plano.problemas.length || !antigo || !novo) {
      throw new Error(`Não dá para trocar o card: ${plano.problemas.join(' ')}`);
    }
    const esperado = {
      filhos: filhos.map((f) => f.id),
      nomes_e_caminhos: Object.fromEntries(filhos.map((f) => [f.id, [f.file_name, f.storage_path ?? null]])),
      nome_do_antigo: antigo.file_name,
      nome_do_novo: novo.file_name,
      caminho_do_novo: novo.storage_path ?? null,
    };
    if (ctx.resultRefHolder) ctx.resultRefHolder.value = `files:${plano.root_file_id}`;
    let feito: unknown;
    try {
      feito = await deps.rpc('trocar_card_de_carrossel', {
        p_root_file_id: plano.root_file_id,
        p_card_antigo_id: plano.card_antigo_id,
        p_card_novo_id: plano.card_novo_id,
        p_nome_do_antigo: plano.nome_do_antigo,
        p_esperado: esperado,
      }, ctx);
    } catch (e) {
      if (ehRpcAusente(e)) throw aguardandoMigracao();
      // Falha de infraestrutura (sessão do dono, OAuth, configuração) sobe intacta.
      if (e instanceof Error && /^mesa:(dono_da_chave|exige_oauth|configuracao)\s/.test(e.message)) throw e;
      // A RPC é uma transação: se recusou, nenhuma das duas linhas mudou.
      throw new Error(`mesa:rpc_recusada ${traduzir(e)} Nada ficou alterado.`);
    }
    // Os nomes de antes ficam na trilha (a entrada da chamada não os tem).
    await deps.auditar({
      correlationId: ctx.correlationId ?? crypto.randomUUID(),
      toolName: `${NOME_TROCAR_CARD}.antes`,
      origin: ctx.origin,
      keyId: ctx.keyId,
      scopes: ctx.scopes,
      input: {
        root_file_id: plano.root_file_id,
        posicao: plano.posicao,
        antes: [
          { file_id: antigo!.id, file_name: antigo!.file_name, parent_file_id: antigo!.parent_file_id },
          { file_id: novo!.id, file_name: novo!.file_name, file_type: novo!.file_type ?? null, folder: novo!.folder ?? null, parent_file_id: null },
        ],
      },
      success: true,
      statusCode: 200,
      durationMs: 0,
      resultRef: `files:${plano.root_file_id}`,
    }).catch(() => undefined);
    return {
      ref: `files:${plano.root_file_id}`,
      resultado: {
        ja_trocado: false,
        simulacao: false,
        client_id: plano.client_id,
        ...planoParaResposta(plano),
        banco: feito ?? null,
        observacao: 'A raiz, a posição, o total e os ids dos outros cards são os mesmos. O card antigo continua em Arquivos, solto. Nada foi apagado, movido no storage, aprovado ou enviado ao cliente.',
        proximo_passo: `Para o cliente receber o carrossel, chame aceleriq_arquivos_enviar_para_aprovacao com file_id ${plano.root_file_id} (a raiz).`,
      },
    };
  }, {
    root_file_id: input.root_file_id,
    card_antigo_id: input.card_antigo_id,
    card_novo_id: input.card_novo_id,
    confirmar: true,
  });
}

function erroDeEntrada(e: z.ZodError): Error {
  return new Error(`Invalid input: ${e.issues.map((i) => `${i.path.join('.') || 'entrada'}: ${i.message}`).join('; ')}`);
}

const tool: ToolDefinition = {
  name: NOME_TROCAR_CARD,
  title: 'Arquivos: trocar um card do carrossel',
  description:
    'Troca UM card (filho) de um carrossel já agrupado em Arquivos por uma imagem solta que já existe, do mesmo cliente e projeto. A raiz, a posição do card, o total e os ids dos outros cards ficam iguais; o card novo recebe o nome do antigo e o antigo sai do carrossel como arquivo solto, sem apagar registro nem objeto do storage. A capa não troca: ela é a raiz, e trocar mudaria o id do carrossel (a resposta diz isso). Sem confirmar (ou confirmar=false) é SIMULAÇÃO e devolve o plano (posição, ordem antes e depois, problemas). confirmar=true executa numa transação só, com os cards travados, e exige idempotency_key. Só carrossel e imagem internos e fora da aprovação (retire antes com aceleriq_workspace_retirar_aprovacao); card novo png/jpg/webp pronto, solto, sem uso em post, publicação, revisão ou trabalho do Estúdio; carrossel com post já liberado ou com publicação é recusado. Se a posição não se mantém pela regra de ordem do painel (número no storage), recusa explicando. Não aprova, não envia ao cliente e não mexe no storage. Exige files:write, sessão de pessoa da equipe com o cliente na carteira e o cliente no escopo.',
  scopes: ['files:write'],
  annotations: ESCRITA,
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['root_file_id', 'card_antigo_id', 'card_novo_id'],
    properties: {
      root_file_id: { type: 'string', format: 'uuid', description: 'A raiz (capa) do carrossel em public.files. Não muda.' },
      card_antigo_id: { type: 'string', format: 'uuid', description: 'O card que sai: tem que ser filho desta raiz (a capa é recusada).' },
      card_novo_id: { type: 'string', format: 'uuid', description: 'A imagem solta que entra no lugar, do mesmo cliente e projeto.' },
      confirmar: { type: 'boolean', description: 'true executa; ausente ou false só simula.' },
      idempotency_key: { type: 'string', minLength: 8, maxLength: 120, description: 'Obrigatória com confirmar=true. Repetir não refaz.' },
    },
  },
  handler: async (input, ctx) => {
    const parsed = trocarCardSchema.safeParse(input ?? {});
    if (!parsed.success) throw erroDeEntrada(parsed.error);
    return await trocarCardDeCarrossel(parsed.data, ctx);
  },
};

export const FERRAMENTA_DE_TROCAR_CARD: readonly ToolDefinition[] = [tool];
