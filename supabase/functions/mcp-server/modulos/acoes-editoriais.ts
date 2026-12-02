/**
 * MCP 2.51.0 (02/12/2026): ações da Agenda pedidas pelo Ritmo.
 *
 *  - aceleriq_arquivar_post: tira o post da Agenda e da Simulação pela máquina
 *    de estados que já existe (production_status 'archived', archived_at), só
 *    quando ele não tem publicação ou todas estão canceladas. Não cancela nada:
 *    publicação viva é recusa sem mudança.
 *  - aceleriq_restaurar_post_arquivado: desfaz só o arquivamento feito pela
 *    ferramenta acima (a evidência fica no evento post_archived) e devolve o
 *    estado de produção que estava.
 *  - aceleriq_reabrir_publicacao_cancelada: publicação cancelada de conteúdo
 *    ainda aprovado volta a planejada, sem data e com o selo de aprovação
 *    desligado. A data vem de uma pessoa na Agenda.
 *
 * A regra mora no banco (migration 20261202190000). Este arquivo só confere a
 * fronteira do cliente, exige a pessoa real, recusa cedo o que o banco também
 * recusa (com frase de gente) e aplica a idempotência do MCP.
 *
 * Identidade: só conexão OAuth da própria pessoa. Chave de API não age aqui,
 * nem com a sessão emprestada do dono: a RPC roda com auth.uid() de quem está
 * conectado e o banco confere public.editorial_can_publish_client.
 *
 * Nenhuma destas ações agenda, publica, avisa, apaga, muda tarefa ou altera
 * arquivo e legenda.
 */

import { z } from 'https://esm.sh/zod@3.23.8';
import type { ToolDefinition } from '../../_shared/mcp-tools.ts';
import type { AuthContext } from '../../_shared/mcp-auth.ts';
import { DataScopeError } from '../../_shared/mcp-auth.ts';
import { dataScopeAllowsClient } from '../../_shared/mcp-security.ts';
import { db } from './aceleriq-read-services.ts';
import { rpcComoPessoa, umaVez } from './mcp-mesas-acoes.ts';
import { uuidEstavel } from '../../estudio-arte/modulos/entrega-na-agenda.ts';
import { aprovadoPeloCliente, type ArquivoDaAprovacao } from './criar-publicacao-de-aprovado.ts';

const UUID = z.string().uuid();
const ESCRITA = { readOnlyHint: false, idempotentHint: false, destructiveHint: false, openWorldHint: false };

export const NOME_ARQUIVAR = 'aceleriq_arquivar_post';
export const NOME_RESTAURAR = 'aceleriq_restaurar_post_arquivado';
export const NOME_REABRIR = 'aceleriq_reabrir_publicacao_cancelada';

/** As três RPCs novas (migration 20261202190000). Todas rodam como a pessoa conectada. */
export const RPCS_DAS_ACOES_EDITORIAIS = [
  'arquivar_post_editorial_reversivel',
  'restaurar_post_editorial_arquivado',
  'reabrir_publicacao_cancelada_sem_data',
] as const;
export type RpcDaAcaoEditorial = (typeof RPCS_DAS_ACOES_EDITORIAIS)[number];

/** Marcas que o banco grava nos eventos; o restaurar só aceita a evidência com esta origem. */
export const ORIGEM_DO_ARQUIVAMENTO = 'arquivar_post_editorial_reversivel';
export const ORIGEM_DA_RESTAURACAO = 'restaurar_post_editorial_arquivado';

const MOTIVO = z.string().trim().min(10).max(500);
const CHAVE = z.string().trim().min(8).max(120);

export const arquivarPostSchema = z.object({
  post_id: UUID,
  expected_version: z.number().int().min(1),
  motivo: MOTIVO,
  confirmar: z.literal(true),
  idempotency_key: CHAVE,
}).strict();

export const restaurarPostSchema = arquivarPostSchema;

export const reabrirPublicacaoSchema = z.object({
  publication_id: UUID,
  expected_version: z.number().int().min(1),
  expected_post_version: z.number().int().min(1),
  motivo: MOTIVO,
  confirmar: z.literal(true),
  idempotency_key: CHAVE,
}).strict();

export type PedidoDoPost = z.infer<typeof arquivarPostSchema>;
export type PedidoDeReabrir = z.infer<typeof reabrirPublicacaoSchema>;

// ------------------------------------------------------------------ regras puras

export const ESTADOS_ARQUIVAVEIS = ['draft', 'production', 'ready'] as const;

export interface PublicacaoDoPost {
  id: string;
  status: string;
  version: number;
  platform?: string | null;
  external_account_id?: string | null;
}

/** Publicações que impedem o arquivamento: qualquer uma que não esteja cancelada. */
export function publicacoesVivas(pubs: readonly PublicacaoDoPost[]): PublicacaoDoPost[] {
  return pubs.filter((p) => p.status !== 'cancelled');
}

export interface EventoDoPost {
  id: string;
  event_type: string;
  from_status: string | null;
  to_status: string | null;
  metadata: Record<string, unknown> | null;
}

/**
 * A evidência do arquivamento reversível do post NA VERSÃO ATUAL. Post
 * arquivado não muda, então a versão arquivada é a versão que o evento
 * guardou. Arquivamento da Agenda (archive_editorial_post) não tem a marca e
 * não é desfeito por aqui.
 */
export function evidenciaDoArquivamento(eventos: readonly EventoDoPost[], versaoDoPost: number): EventoDoPost | null {
  return eventos.find((e) => {
    const m = e.metadata || {};
    return e.event_type === 'post_archived' &&
      e.to_status === 'archived' &&
      (ESTADOS_ARQUIVAVEIS as readonly string[]).includes(String(e.from_status)) &&
      m.reversible === true &&
      m.source === ORIGEM_DO_ARQUIVAMENTO &&
      Number(m.version) === versaoDoPost &&
      m.previous_production_status === e.from_status;
  }) || null;
}

/** Semente estável do pedido: a mesma chave, no mesmo post e versão, gera a mesma mutação no banco. */
export function sementeDaMutacao(acao: 'arquivar' | 'restaurar', postId: string, versao: number, chave: string): string {
  return `mcp-${acao}-post:${postId}:v${versao}:${chave}`;
}

/** Erro do banco em frase de gente. O que não for conhecido volta com o texto do banco. */
export function traduzirErroDaAcao(bruto: unknown): string {
  const m = String((bruto as { message?: string })?.message || bruto || '');
  if (/could not find the function|does not exist|PGRST202/i.test(m)) {
    return 'aguardando_migracao: a migration 20261202190000 ainda não está neste banco. Nada foi mudado.';
  }
  if (/not cancelled; nothing was changed/i.test(m)) {
    return 'O post tem publicação que não está cancelada. Nada foi mudado. Cancele as publicações na Agenda antes de arquivar.';
  }
  if (/refresh before|post changed|publication changed/i.test(m)) {
    return 'O post ou a publicação mudou na Agenda enquanto isso. Leia de novo e repita com a versão atual. Nada foi mudado.';
  }
  if (/not made by the reversible archive action/i.test(m)) {
    return 'Este post não foi arquivado por aceleriq_arquivar_post. Arquivamento feito de outro jeito não é desfeito por agente: restaure pela Agenda.';
  }
  if (/no longer matches its archive evidence/i.test(m)) {
    return 'O post arquivado não bate mais com o que foi guardado no arquivamento (publicações, arquivo, tarefa ou aprovação). Restaure pela Agenda.';
  }
  if (/newer revision of this post exists/i.test(m)) {
    return 'Já existe uma revisão mais nova deste post. O anterior não volta: use a revisão atual.';
  }
  if (/already linked to another active content/i.test(m)) {
    return 'A arte deste post já está em outro conteúdo ativo da Agenda. Restaurar criaria dois posts com a mesma arte.';
  }
  if (/another active editorial content|would change the linked task/i.test(m)) {
    return 'Restaurar mexeria na tarefa ligada ao post (ela já tem outro conteúdo ou mudaria de etapa). Nada foi mudado: restaure pela Agenda.';
  }
  if (/approval snapshot changed/i.test(m)) {
    return 'O conteúdo mudou depois de aprovado (a impressão digital da aprovação não bate). Reabrir esconderia essa mudança: peça a revisão na Agenda.';
  }
  if (/approved immutable media|current approval/i.test(m)) {
    return 'O post não está pronto com mídia aprovada e travada. Sem aprovação atual, a publicação cancelada não reabre por agente.';
  }
  if (/plan text differs from the approved content/i.test(m)) {
    return 'A legenda do plano cancelado é diferente da legenda aprovada do post. Reabra pela Agenda, onde a pessoa confere o texto.';
  }
  if (/inactive, changed or unlinked|project is inactive/i.test(m)) {
    return 'A conta não está ativa ou não está ligada ao projeto do post, ou o projeto está inativo.';
  }
  if (/did not end as an undated plan/i.test(m)) {
    return 'O banco não devolveu um plano sem data e sem selo (falta a regra de 11/11 neste banco). Nada foi mudado.';
  }
  if (/already archived/i.test(m)) return 'O post já está arquivado.';
  if (/is not archived/i.test(m)) return 'O post não está arquivado.';
  if (/only draft, production or ready/i.test(m)) return 'Só post em rascunho, produção ou pronto é arquivado por aqui.';
  if (/only a cancelled publication/i.test(m)) return 'Só publicação cancelada reabre por aqui.';
  if (/archived editorial posts are immutable/i.test(m)) {
    return 'A guarda do banco não reconheceu a restauração: post arquivado segue imutável. Nada foi mudado.';
  }
  if (/access denied|unauthenticated/i.test(m)) {
    return 'A pessoa conectada não é admin nem gestor deste cliente na Agenda.';
  }
  return m ? `A Agenda recusou: ${m.slice(0, 240)}` : 'A Agenda não respondeu. Tente de novo.';
}

// ------------------------------------------------------------------ dependências (o teste troca)

type Resultado = { data: unknown; error: { message: string } | null };
// deno-lint-ignore no-explicit-any
type Consulta = any;

export interface DependenciasDasAcoes {
  /** Chave de serviço: só leitura. */
  banco: { from(tabela: string): Consulta };
  /** Escrita como a pessoa conectada (auth.uid() = ela). */
  rpc: (nome: RpcDaAcaoEditorial, args: Record<string, unknown>, ctx: AuthContext) => Promise<unknown>;
  umaVez: typeof umaVez;
}

function dependenciasPadrao(): DependenciasDasAcoes {
  return { banco: db(), rpc: rpcComoPessoa, umaVez };
}

function lido<T>(r: Resultado, oque: string): T {
  if (r.error) throw new Error(`Não foi possível ler ${oque} agora. Tente de novo.`);
  return r.data as T;
}

/**
 * Só a pessoa real, pela conexão OAuth dela. Chave de API fica de fora mesmo
 * quando o dono é admin ou gestor: aqui ninguém age com sessão emprestada.
 */
export function exigirPessoaOAuth(ctx: AuthContext): void {
  if (ctx.dataScope?.source !== 'oauth' || !ctx.userAccessToken) {
    throw new Error('mesa:exige_oauth Esta ação exige a conexão OAuth da própria pessoa (admin ou gestor do cliente). Chave de API não arquiva, não restaura e não reabre.');
  }
}

function exigirCliente(ctx: AuthContext, clientId: string): void {
  if (!dataScopeAllowsClient(ctx.dataScope, clientId)) {
    throw new DataScopeError('resource is outside this MCP principal data scope');
  }
}

async function chamar(
  deps: DependenciasDasAcoes,
  nome: RpcDaAcaoEditorial,
  args: Record<string, unknown>,
  ctx: AuthContext,
): Promise<Record<string, unknown>> {
  try {
    return ((await deps.rpc(nome, args, ctx)) ?? {}) as Record<string, unknown>;
  } catch (e) {
    // Falha de infraestrutura (OAuth, configuração) sobe intacta para o agente ver o código.
    if (e instanceof Error && /^mesa:(dono_da_chave|exige_oauth|configuracao)\s/.test(e.message)) throw e;
    throw new Error(`mesa:rpc_recusada ${traduzirErroDaAcao(e)}`);
  }
}

type PostLido = {
  id: string;
  client_id: string;
  version: number;
  production_status: string;
  archived_at: string | null;
  primary_file_id: string | null;
  title: string | null;
};

async function lerPost(banco: DependenciasDasAcoes['banco'], postId: string): Promise<PostLido | null> {
  return lido<PostLido | null>(
    await banco.from('editorial_posts')
      .select('id, client_id, version, production_status, archived_at, primary_file_id, title')
      .eq('id', postId)
      .maybeSingle(),
    'o post da Agenda',
  );
}

async function lerEventos(banco: DependenciasDasAcoes['banco'], postId: string): Promise<EventoDoPost[]> {
  return lido<EventoDoPost[] | null>(
    await banco.from('editorial_events')
      .select('id, event_type, from_status, to_status, metadata')
      .eq('post_id', postId),
    'o histórico do post',
  ) ?? [];
}

const SEM_EFEITOS = 'Nada foi agendado, publicado, avisado ou apagado; tarefa, arquivo e legenda não mudaram.';

// ------------------------------------------------------------------ A) arquivar

export async function arquivarPost(
  input: PedidoDoPost,
  ctx: AuthContext,
  deps: DependenciasDasAcoes = dependenciasPadrao(),
): Promise<Record<string, unknown>> {
  exigirPessoaOAuth(ctx);
  const post = await lerPost(deps.banco, input.post_id);
  if (!post) throw new Error('Post não encontrado na Agenda.');
  // Fronteira do cliente antes de qualquer outra resposta ou escrita.
  exigirCliente(ctx, post.client_id);

  const mutationId = await uuidEstavel(sementeDaMutacao('arquivar', post.id, input.expected_version, input.idempotency_key));

  if (post.archived_at || post.production_status === 'archived') {
    // O mesmo pedido já arquivou: devolve o estado, sem chamar o banco.
    const eventos = await lerEventos(deps.banco, post.id);
    const meu = eventos.find((e) => e.event_type === 'post_archived' && e.metadata?.mutation_id === mutationId) || null;
    if (!meu) throw new Error('O post já está arquivado. Nada foi mudado.');
    return {
      ok: true,
      ja_estava: true,
      post: { id: post.id, version: post.version, production_status: post.production_status, archived_at: post.archived_at },
      client_id: post.client_id,
      archive_event_id: meu.id,
    };
  }
  if (post.version !== input.expected_version) {
    throw new Error(`O post mudou (versão atual ${post.version}, pedida ${input.expected_version}). Leia de novo e repita com a versão atual. Nada foi mudado.`);
  }
  if (!(ESTADOS_ARQUIVAVEIS as readonly string[]).includes(post.production_status)) {
    throw new Error(`Post em "${post.production_status}" não é arquivado por aqui: só rascunho, produção ou pronto. Nada foi mudado.`);
  }

  const pubs = lido<PublicacaoDoPost[] | null>(
    await deps.banco.from('editorial_publications')
      .select('id, status, version, platform, external_account_id')
      .eq('post_id', post.id),
    'as publicações do post',
  ) ?? [];
  const vivas = publicacoesVivas(pubs);
  if (vivas.length) {
    const lista = vivas.map((p) => `${p.platform || 'conta'} ${p.status} (${p.id})`).join(', ');
    throw new Error(`O post tem publicação que não está cancelada: ${lista}. Nada foi mudado. Esta ferramenta não cancela publicação: cancele na Agenda e repita.`);
  }

  return await deps.umaVez(NOME_ARQUIVAR, ctx, input.idempotency_key, async () => {
    if (ctx.resultRefHolder) ctx.resultRefHolder.value = `editorial_posts:${post.id}`;
    const r = await chamar(deps, 'arquivar_post_editorial_reversivel', {
      p_post_id: post.id,
      p_expected_version: input.expected_version,
      p_motivo: input.motivo,
      p_mutation_id: mutationId,
    }, ctx);
    return {
      ref: `editorial_posts:${post.id}`,
      resultado: {
        ja_estava: r.recovered === true,
        post: {
          id: post.id,
          version: r.version ?? null,
          production_status: r.production_status ?? 'archived',
          archived_at: r.archived_at ?? null,
        },
        estado_anterior: { production_status: post.production_status, version: post.version },
        publicacoes_canceladas_preservadas: pubs.length,
        archive_event_id: r.archive_event_id ?? null,
        client_id: post.client_id,
        observacao: `O post saiu da Agenda e da Simulação. ${SEM_EFEITOS}`,
        proximo_passo: `Para desfazer, chame ${NOME_RESTAURAR} com post_id ${post.id} e expected_version ${r.version ?? 'a versão atual'} (motivo, confirmar=true e uma idempotency_key nova).`,
      },
    };
  }, { post_id: input.post_id });
}

// ------------------------------------------------------------------ A) restaurar

export async function restaurarPostArquivado(
  input: PedidoDoPost,
  ctx: AuthContext,
  deps: DependenciasDasAcoes = dependenciasPadrao(),
): Promise<Record<string, unknown>> {
  exigirPessoaOAuth(ctx);
  const post = await lerPost(deps.banco, input.post_id);
  if (!post) throw new Error('Post não encontrado na Agenda.');
  exigirCliente(ctx, post.client_id);

  const mutationId = await uuidEstavel(sementeDaMutacao('restaurar', post.id, input.expected_version, input.idempotency_key));
  const eventos = await lerEventos(deps.banco, post.id);

  if (!post.archived_at && post.production_status !== 'archived') {
    const meu = eventos.find((e) => e.event_type === 'post_restored' && e.metadata?.mutation_id === mutationId) || null;
    if (!meu) throw new Error('O post não está arquivado. Nada foi mudado.');
    return {
      ok: true,
      ja_estava: true,
      post: { id: post.id, version: post.version, production_status: post.production_status, archived_at: null },
      client_id: post.client_id,
      restore_event_id: meu.id,
    };
  }
  if (post.version !== input.expected_version) {
    throw new Error(`O post mudou (versão atual ${post.version}, pedida ${input.expected_version}). Leia de novo e repita com a versão atual. Nada foi mudado.`);
  }
  const evidencia = evidenciaDoArquivamento(eventos, post.version);
  if (!evidencia) {
    throw new Error(`Este post não foi arquivado por ${NOME_ARQUIVAR}. Arquivamento feito de outro jeito não é desfeito por agente: restaure pela Agenda. Nada foi mudado.`);
  }

  return await deps.umaVez(NOME_RESTAURAR, ctx, input.idempotency_key, async () => {
    if (ctx.resultRefHolder) ctx.resultRefHolder.value = `editorial_posts:${post.id}`;
    const r = await chamar(deps, 'restaurar_post_editorial_arquivado', {
      p_post_id: post.id,
      p_expected_version: input.expected_version,
      p_motivo: input.motivo,
      p_mutation_id: mutationId,
    }, ctx);
    return {
      ref: `editorial_posts:${post.id}`,
      resultado: {
        ja_estava: r.recovered === true,
        post: {
          id: post.id,
          version: r.version ?? null,
          production_status: r.production_status ?? evidencia.from_status,
          archived_at: null,
        },
        archive_event_id: r.archive_event_id ?? evidencia.id,
        restore_event_id: r.restore_event_id ?? null,
        client_id: post.client_id,
        observacao: `O post voltou ao estado de produção que tinha antes de arquivar. As publicações canceladas continuam canceladas. ${SEM_EFEITOS}`,
      },
    };
  }, { post_id: input.post_id });
}

// ------------------------------------------------------------------ B) reabrir cancelada, sem data

type PublicacaoLida = {
  id: string;
  post_id: string;
  client_id: string;
  status: string;
  version: number;
  platform: string;
  external_account_id: string | null;
  scheduled_at: string | null;
};

export async function reabrirPublicacaoCancelada(
  input: PedidoDeReabrir,
  ctx: AuthContext,
  deps: DependenciasDasAcoes = dependenciasPadrao(),
): Promise<Record<string, unknown>> {
  exigirPessoaOAuth(ctx);
  const pub = lido<PublicacaoLida | null>(
    await deps.banco.from('editorial_publications')
      .select('id, post_id, client_id, status, version, platform, external_account_id, scheduled_at')
      .eq('id', input.publication_id)
      .maybeSingle(),
    'a publicação',
  );
  if (!pub) throw new Error('Publicação não encontrada.');
  exigirCliente(ctx, pub.client_id);

  if (pub.status !== 'cancelled') {
    throw new Error(`A publicação está "${pub.status}": só cancelada reabre por aqui. Nada foi mudado.`);
  }
  if (pub.version !== input.expected_version) {
    throw new Error(`A publicação mudou (versão atual ${pub.version}, pedida ${input.expected_version}). Leia de novo e repita com a versão atual. Nada foi mudado.`);
  }

  const post = await lerPost(deps.banco, pub.post_id);
  if (!post || post.client_id !== pub.client_id) throw new Error('Post da publicação não encontrado na Agenda.');
  if (post.archived_at) {
    throw new Error(`Post arquivado: a publicação não reabre nele. Se foi arquivado por ${NOME_ARQUIVAR}, restaure antes com ${NOME_RESTAURAR}.`);
  }
  if (post.version !== input.expected_post_version) {
    throw new Error(`O post mudou (versão atual ${post.version}, pedida ${input.expected_post_version}). Leia de novo e repita com a versão atual. Nada foi mudado.`);
  }

  const [internoRes, arquivoRes] = await Promise.all([
    deps.banco.from('editorial_post_internal')
      .select('post_id, approval_fingerprint')
      .eq('post_id', post.id)
      .maybeSingle(),
    post.primary_file_id
      ? deps.banco.from('files')
        .select('id, parent_file_id, archived_at, status, agency_approval_status, locked_at, visibility, approval_status, client_decided_at')
        .eq('id', post.primary_file_id)
        .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);
  const interno = lido<{ approval_fingerprint: string | null } | null>(internoRes, 'o estado interno do post');
  const arquivo = lido<ArquivoDaAprovacao | null>(arquivoRes, 'o arquivo principal do post');
  // Aprovação real e atual: a mesma régua de aceleriq_criar_publicacao_de_aprovado. O banco confere de novo,
  // na mesma transação, a impressão digital e a mídia travada.
  if (post.production_status !== 'ready' || !aprovadoPeloCliente(arquivo) || !interno?.approval_fingerprint) {
    throw new Error('Post sem aprovação atual do cliente: o arquivo principal precisa estar aprovado pelo cliente e o post pronto na Agenda. Esta ferramenta não aprova. Nada foi mudado.');
  }

  return await deps.umaVez(NOME_REABRIR, ctx, input.idempotency_key, async () => {
    if (ctx.resultRefHolder) ctx.resultRefHolder.value = `editorial_publications:${pub.id}`;
    const r = await chamar(deps, 'reabrir_publicacao_cancelada_sem_data', {
      p_publication_id: pub.id,
      p_expected_version: input.expected_version,
      p_expected_post_version: input.expected_post_version,
    }, ctx);
    return {
      ref: `editorial_publications:${pub.id}`,
      resultado: {
        publicacao: {
          id: pub.id,
          status: r.status ?? 'planned',
          version: r.version ?? null,
          scheduled_at: null,
          external_account_id: pub.external_account_id,
          platform: pub.platform,
        },
        post_id: post.id,
        post_version: r.post_version ?? null,
        client_id: pub.client_id,
        selo_de_aprovacao: false,
        observacao: `A publicação voltou a planejada, sem data. O motivo do cancelamento continua no histórico. ${SEM_EFEITOS}`,
        proximo_passo: 'A data vem de uma pessoa na Agenda: abrir o post, escolher o dia e salvar. aceleriq_reagendar_publicacao não agenda plano reaberto (o selo de aprovação fica desligado de propósito, para nada voltar ao ar sozinho).',
      },
    };
  }, { publication_id: input.publication_id });
}

// ------------------------------------------------------------------ catálogo

const PROPRIEDADES_COMUNS = {
  motivo: { type: 'string', minLength: 10, maxLength: 500, description: 'Por que a ação está sendo feita (10 a 500 caracteres). Fica no histórico.' },
  idempotency_key: { type: 'string', description: 'Chave estável de 8 a 120 caracteres. Repetir não refaz a ação.' },
} as const;

function entrada<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input ?? {});
  if (!parsed.success) throw new Error(`Invalid input: ${parsed.error.issues.map((i) => i.message).join('; ')}`);
  return parsed.data;
}

const arquivar: ToolDefinition = {
  name: NOME_ARQUIVAR,
  title: 'Arquivar post da Agenda',
  description:
    'Arquiva um post editorial (some da Agenda e da Simulação) pela máquina de estados da casa, só quando ele não tem publicação ou todas estão canceladas. Post com publicação planejada, agendada, publicada ou com falha é recusado sem mudança: esta ferramenta não cancela publicação. Guarda no histórico o estado anterior real para poder desfazer com aceleriq_restaurar_post_arquivado. Não agenda, não publica, não avisa, não apaga e não muda tarefa, arquivo ou legenda. Exige conexão OAuth da própria pessoa (admin ou gestor do cliente; chave de API não age), confirmar=true, motivo, expected_version do post, idempotency_key, editorial:write e o cliente no escopo.',
  scopes: ['editorial:write'],
  annotations: ESCRITA,
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['post_id', 'expected_version', 'motivo', 'confirmar', 'idempotency_key'],
    properties: {
      post_id: { type: 'string', format: 'uuid', description: 'id do post da Agenda (editorial_posts.id).' },
      expected_version: { type: 'integer', minimum: 1, description: 'Versão do post lida agora. Se mudou, a ação é recusada.' },
      motivo: PROPRIEDADES_COMUNS.motivo,
      confirmar: { type: 'boolean', const: true, description: 'Tem que ser true: o post some da Agenda que o cliente vê.' },
      idempotency_key: PROPRIEDADES_COMUNS.idempotency_key,
    },
  },
  handler: async (input, ctx) => await arquivarPost(entrada(arquivarPostSchema, input), ctx),
};

const restaurar: ToolDefinition = {
  name: NOME_RESTAURAR,
  title: 'Restaurar post arquivado',
  description:
    'Desfaz o arquivamento feito por aceleriq_arquivar_post e devolve o post ao estado de produção que ele tinha (rascunho, produção ou pronto). Só restaura arquivamento reversível: post arquivado pela Agenda ou por outro caminho é recusado. Recusa também se algo mudou desde o arquivamento, se já existe revisão mais nova, se a arte foi para outro conteúdo ou se a tarefa ligada mudaria. As publicações canceladas continuam canceladas. Não agenda, não publica, não avisa, não apaga e não muda tarefa, arquivo ou legenda. Exige conexão OAuth da própria pessoa (admin ou gestor do cliente; chave de API não age), confirmar=true, motivo, expected_version do post arquivado, idempotency_key, editorial:write e o cliente no escopo.',
  scopes: ['editorial:write'],
  annotations: ESCRITA,
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['post_id', 'expected_version', 'motivo', 'confirmar', 'idempotency_key'],
    properties: {
      post_id: { type: 'string', format: 'uuid', description: 'id do post arquivado (editorial_posts.id).' },
      expected_version: { type: 'integer', minimum: 1, description: 'Versão do post arquivado (a que aceleriq_arquivar_post devolveu).' },
      motivo: PROPRIEDADES_COMUNS.motivo,
      confirmar: { type: 'boolean', const: true, description: 'Tem que ser true: o post volta a aparecer na Agenda que o cliente vê.' },
      idempotency_key: PROPRIEDADES_COMUNS.idempotency_key,
    },
  },
  handler: async (input, ctx) => await restaurarPostArquivado(entrada(restaurarPostSchema, input), ctx),
};

const reabrir: ToolDefinition = {
  name: NOME_REABRIR,
  title: 'Reabrir publicação cancelada, sem data',
  description:
    'Reabre uma publicação cancelada de conteúdo que continua aprovado e travado: ela volta a planejada, sem data e com o selo de aprovação desligado, pela transição oficial. O histórico e o motivo do cancelamento ficam. O banco recusa se o conteúdo mudou depois de aprovado (impressão digital diferente), se a mídia do plano não é a aprovada, se a legenda do plano difere da do post, ou se a conta saiu do projeto. Não agenda e não publica: a data vem de uma pessoa na Agenda, e aceleriq_reagendar_publicacao não agenda plano reaberto. Não avisa, não apaga e não muda tarefa, arquivo ou legenda. Exige conexão OAuth da própria pessoa (admin ou gestor do cliente; chave de API não age), confirmar=true, motivo, expected_version da publicação, expected_post_version, idempotency_key, editorial:write e o cliente no escopo.',
  scopes: ['editorial:write'],
  annotations: ESCRITA,
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['publication_id', 'expected_version', 'expected_post_version', 'motivo', 'confirmar', 'idempotency_key'],
    properties: {
      publication_id: { type: 'string', format: 'uuid', description: 'id da publicação cancelada (editorial_publications.id).' },
      expected_version: { type: 'integer', minimum: 1, description: 'Versão da publicação lida agora.' },
      expected_post_version: { type: 'integer', minimum: 1, description: 'Versão do post lida agora.' },
      motivo: PROPRIEDADES_COMUNS.motivo,
      confirmar: { type: 'boolean', const: true, description: 'Tem que ser true: o plano volta a aparecer na Agenda que o cliente vê.' },
      idempotency_key: PROPRIEDADES_COMUNS.idempotency_key,
    },
  },
  handler: async (input, ctx) => await reabrirPublicacaoCancelada(entrada(reabrirPublicacaoSchema, input), ctx),
};

export const FERRAMENTAS_DAS_ACOES_EDITORIAIS: readonly ToolDefinition[] = [arquivar, restaurar, reabrir];
