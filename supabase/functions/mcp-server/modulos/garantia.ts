/**
 * MCP 2.56 (INF-22, 07/12/2026): Compromisso de Entrega — registros imutáveis, OK do cliente por
 * campanha/conjunto/anúncio, a trava de aprovação (NASCE DESLIGADA) e o motor de crédito em SOMBRA.
 *
 *   aceleriq_garantia_registrar_evento  grava um fato com data e hora (início, relatório de segunda,
 *                                       criativo entregue, anúncio ACTIVE). Só acrescenta; repetir a
 *                                       mesma chave devolve o mesmo evento.
 *   aceleriq_garantia_anular_evento     corrige sem apagar: uma linha nova anula a antiga, com motivo.
 *   aceleriq_garantia_eventos           lê os fatos válidos de um cliente.
 *   aceleriq_ads_registrar_ok           grava o OK do cliente (campanha, conjunto ou anúncio) com canal
 *                                       e prova; o OK da campanha ou do conjunto cobre as variações.
 *   aceleriq_ads_revogar_ok             o cliente retira o OK (a partir de quando).
 *   aceleriq_ads_trava_verificar        ANTES de deixar algo ACTIVE fora do painel (Composio, à mão):
 *                                       pergunta à trava e registra a decisão.
 *   aceleriq_garantia_sombra            o crédito que TERIA saído no mês (não cobrado, não vai à fatura).
 *
 * Nada aqui mexe na Meta, em billing ou em financial_*; ligar a trava é só pelo painel, com OK do Almir.
 * As regras ficam no banco (migrations 20261207110000..110200); aqui só valida a entrada, confere o
 * escopo de dados da credencial e chama as funções.
 */

import { z } from 'https://esm.sh/zod@3.23.8';
import type { ToolDefinition } from '../../_shared/mcp-tools.ts';
import type { AuthContext } from '../../_shared/mcp-auth.ts';
import { db } from './aceleriq-read-services.ts';
import { dataScopeAllowsClient } from '../../_shared/mcp-security.ts';
import { principalDaChamada } from './autoria.ts';

const ESCRITA = { readOnlyHint: false, idempotentHint: true, destructiveHint: false, openWorldHint: false };
const LEITURA = { readOnlyHint: true, idempotentHint: true, destructiveHint: false, openWorldHint: false };

export const TIPOS_DE_EVENTO_DO_MCP = ['operacao_iniciada', 'relatorio_segunda_publicado', 'criativo_entregue', 'anuncio_ativo'] as const;
export const ESCOPOS_DO_OK = ['campanha', 'conjunto', 'anuncio'] as const;
export const CANAIS_DO_OK = ['portal', 'whatsapp', 'email', 'presencial', 'outro'] as const;
export const ACOES_DA_TRAVA = ['ativar', 'reativar', 'criar_ativo'] as const;

const UUID = z.string().uuid();
const CHAVE = z.string().trim().min(8).max(200);
const ID_META = z.string().trim().regex(/^[0-9]{3,30}$/, 'id da Meta só com números');
const QUANDO = z.string().trim().datetime({ offset: true });
const MES = z.string().trim().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'mês no formato AAAA-MM');

/** Banco mínimo usado aqui (o cliente do Supabase com service_role, ou um falso nos testes). */
export type BancoDaGarantia = {
  rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }>;
  // deno-lint-ignore no-explicit-any
  from: (tabela: string) => any;
};
type Ctx = Pick<AuthContext, 'keyId' | 'origin' | 'dataScope'>;

function exigirEscopo(ctx: Ctx, clientId: string) {
  if (ctx.dataScope && !dataScopeAllowsClient(ctx.dataScope, clientId)) throw new Error('client_id outside this MCP principal data scope');
}

/** O erro do banco em português, sem detalhe interno. */
function erroDoBanco(fn: string, e: { code?: string; message?: string }): Error {
  if (e.code === 'PGRST202' || e.code === '42883') return new Error(`${fn}: a garantia ainda não está no banco (migrations INF-22 pendentes).`);
  if (e.code === '23505') return new Error(`${fn}: esta chave já foi usada para outro cliente ou outro fato. Use uma chave nova.`);
  if (e.code === '23514' || e.code === '22023' || e.code === '23503') return new Error(`${fn}: recusado pelo banco (${e.message ?? 'regra da garantia'}).`);
  if (e.code === '42501') return new Error(`${fn}: sem permissão.`);
  return new Error(`${fn}: ${e.message ?? 'erro do banco'}`);
}

async function chamar(banco: BancoDaGarantia, fn: string, args: Record<string, unknown>): Promise<unknown> {
  const { data, error } = await banco.rpc(fn, args);
  if (error) throw erroDoBanco(fn, error);
  return data;
}

// ─── Eventos ──────────────────────────────────────────────────────

const decisao = z.object({ o_que: z.string().trim().min(2).max(600), porque: z.string().trim().min(2).max(600) }).strict();
/** O relatório de segunda (ritual do portal): conversas, custo por conversa e o que cortou ou reforçou, com o porquê. */
export const conteudoDoRelatorio = z.object({
  conversas: z.number().int().min(0).max(10_000_000),
  custo_por_conversa: z.number().min(0).max(1_000_000).nullable(),
  decisoes: z.array(decisao).min(1).max(20),
}).strict();

export const registrarEventoSchema = z.object({
  client_id: UUID,
  tipo: z.enum(TIPOS_DE_EVENTO_DO_MCP),
  ocorreu_em: QUANDO.optional(),
  chave: CHAVE,
  referencia_tabela: z.string().trim().min(1).max(80).optional(),
  referencia_id: z.string().trim().min(1).max(200).optional(),
  campanha_id: ID_META.optional(),
  conjunto_id: ID_META.optional(),
  anuncio_id: ID_META.optional(),
  relatorio: conteudoDoRelatorio.optional(),
  detalhe: z.record(z.unknown()).optional(),
  /** Fato antigo registrado agora (vira origem backfill e exige motivo). */
  backfill: z.boolean().optional(),
  motivo: z.string().trim().min(5).max(1000).optional(),
}).strict().superRefine((v, c) => {
  if (v.tipo === 'relatorio_segunda_publicado' && !v.referencia_id) c.addIssue({ code: 'custom', path: ['referencia_id'], message: 'relatório pede referencia_id (o ritual publicado no portal)' });
  if (v.tipo === 'anuncio_ativo' && !(v.campanha_id || v.conjunto_id || v.anuncio_id)) c.addIssue({ code: 'custom', path: ['anuncio_id'], message: 'anúncio no ar pede campanha_id, conjunto_id ou anuncio_id' });
  if (v.tipo !== 'relatorio_segunda_publicado' && v.relatorio) c.addIssue({ code: 'custom', path: ['relatorio'], message: 'relatorio só no relatorio_segunda_publicado' });
  if (v.backfill && !v.motivo) c.addIssue({ code: 'custom', path: ['motivo'], message: 'backfill pede motivo' });
});

export async function registrarEventoDaGarantia(input: z.infer<typeof registrarEventoSchema>, ctx: Ctx, banco: BancoDaGarantia = db() as unknown as BancoDaGarantia, agora = () => new Date()) {
  exigirEscopo(ctx, input.client_id);
  const payload: Record<string, unknown> = { ...(input.detalhe ?? {}), ...(input.relatorio ?? {}), principal: principalDaChamada(ctx) };
  const ocorreu = input.ocorreu_em ?? agora().toISOString();
  const id = await chamar(banco, 'garantia_registrar_evento', {
    p_client_id: input.client_id, p_tipo: input.tipo, p_ocorreu_em: ocorreu, p_origem: input.backfill ? 'backfill' : 'mcp',
    p_idempotency_key: `mcp:${input.chave}`,
    p_referencia_tabela: input.referencia_tabela ?? null, p_referencia_id: input.referencia_id ?? null,
    p_meta_campaign_id: input.campanha_id ?? null, p_meta_adset_id: input.conjunto_id ?? null, p_meta_ad_id: input.anuncio_id ?? null,
    p_payload: payload, p_motivo: input.motivo ?? null,
  });
  return { ok: true, evento_id: id, ocorreu_em: ocorreu, prova: `garantia_evento:${id}`, aviso: 'Fato gravado para sempre: para corrigir, use aceleriq_garantia_anular_evento.' };
}

export const anularEventoSchema = z.object({ evento_id: UUID, motivo: z.string().trim().min(5).max(1000), chave: CHAVE }).strict();

export async function anularEventoDaGarantia(input: z.infer<typeof anularEventoSchema>, ctx: Ctx, banco: BancoDaGarantia = db() as unknown as BancoDaGarantia) {
  const { data: ev, error } = await banco.from('garantia_eventos').select('id, client_id').eq('id', input.evento_id).maybeSingle();
  if (error) throw erroDoBanco('garantia_eventos', error);
  if (!ev) throw new Error(`evento ${input.evento_id} não existe.`);
  exigirEscopo(ctx, (ev as { client_id: string }).client_id);
  const id = await chamar(banco, 'garantia_anular_evento', { p_evento_id: input.evento_id, p_motivo: input.motivo, p_idempotency_key: `mcp:${input.chave}` });
  return { ok: true, anulacao_id: id, evento_anulado: input.evento_id, aviso: 'O evento original continua guardado; só deixa de contar.' };
}

export const lerEventosSchema = z.object({
  client_id: UUID,
  desde: QUANDO.optional(),
  ate: QUANDO.optional(),
  tipo: z.enum(['pagamento_confirmado', ...TIPOS_DE_EVENTO_DO_MCP]).optional(),
  limite: z.number().int().min(1).max(500).default(100),
}).strict();

export async function lerEventosDaGarantia(input: z.infer<typeof lerEventosSchema>, ctx: Ctx, banco: BancoDaGarantia = db() as unknown as BancoDaGarantia) {
  exigirEscopo(ctx, input.client_id);
  let q = banco.from('garantia_eventos_validos')
    .select('id, tipo, ocorreu_em, registrado_em, origem, referencia_tabela, referencia_id, meta_campaign_id, meta_adset_id, meta_ad_id, payload')
    .eq('client_id', input.client_id);
  if (input.tipo) q = q.eq('tipo', input.tipo);
  if (input.desde) q = q.gte('ocorreu_em', input.desde);
  if (input.ate) q = q.lte('ocorreu_em', input.ate);
  const { data, error } = await q.order('ocorreu_em', { ascending: false }).limit(input.limite);
  if (error) throw erroDoBanco('garantia_eventos_validos', error);
  const eventos = (data ?? []) as unknown[];
  return { ok: true, client_id: input.client_id, total: eventos.length, eventos };
}

// ─── OK do cliente ────────────────────────────────────────────────

export const registrarOkSchema = z.object({
  client_id: UUID,
  escopo: z.enum(ESCOPOS_DO_OK),
  campanha_id: ID_META.optional(),
  conjunto_id: ID_META.optional(),
  anuncio_id: ID_META.optional(),
  aprovado_em: QUANDO,
  canal: z.enum(CANAIS_DO_OK),
  prova: z.string().trim().min(3).max(2000).optional(),
  chave: CHAVE,
}).strict().superRefine((v, c) => {
  const alvo = { campanha: v.campanha_id, conjunto: v.conjunto_id, anuncio: v.anuncio_id }[v.escopo];
  if (!alvo) c.addIssue({ code: 'custom', path: [`${v.escopo}_id`], message: `OK de ${v.escopo} pede ${v.escopo === 'anuncio' ? 'anuncio' : v.escopo}_id` });
  if (v.canal !== 'portal' && !v.prova) c.addIssue({ code: 'custom', path: ['prova'], message: 'OK fora do portal pede prova (link, print ou id da mensagem)' });
});

export async function registrarOkDoCliente(input: z.infer<typeof registrarOkSchema>, ctx: Ctx, banco: BancoDaGarantia = db() as unknown as BancoDaGarantia) {
  exigirEscopo(ctx, input.client_id);
  const id = await chamar(banco, 'ads_registrar_aprovacao', {
    p_client_id: input.client_id, p_escopo: input.escopo, p_aprovado_em: input.aprovado_em, p_canal: input.canal,
    p_idempotency_key: `mcp:${input.chave}`,
    p_meta_campaign_id: input.campanha_id ?? null, p_meta_adset_id: input.conjunto_id ?? null, p_meta_ad_id: input.anuncio_id ?? null,
    p_prova: input.prova ?? null, p_aprovado_por_cliente: null,
  });
  return {
    ok: true, aprovacao_id: id, prova: `ads_ok:${id}`,
    cobre: input.escopo === 'anuncio' ? 'só este anúncio' : `tudo dentro d${input.escopo === 'campanha' ? 'a campanha' : 'o conjunto'} (variações); reativar o que já teve OK não pede OK novo`,
  };
}

export const revogarOkSchema = z.object({
  aprovacao_id: UUID,
  revogado_em: QUANDO,
  canal: z.enum(CANAIS_DO_OK),
  prova: z.string().trim().min(3).max(2000).optional(),
  chave: CHAVE,
}).strict().superRefine((v, c) => {
  if (v.canal !== 'portal' && !v.prova) c.addIssue({ code: 'custom', path: ['prova'], message: 'revogação fora do portal pede prova' });
});

export async function revogarOkDoCliente(input: z.infer<typeof revogarOkSchema>, ctx: Ctx, banco: BancoDaGarantia = db() as unknown as BancoDaGarantia) {
  const { data: ok, error } = await banco.from('ads_aprovacoes').select('id, client_id').eq('id', input.aprovacao_id).maybeSingle();
  if (error) throw erroDoBanco('ads_aprovacoes', error);
  if (!ok) throw new Error(`aprovação ${input.aprovacao_id} não existe.`);
  exigirEscopo(ctx, (ok as { client_id: string }).client_id);
  const id = await chamar(banco, 'ads_revogar_aprovacao', {
    p_aprovacao_id: input.aprovacao_id, p_revogado_em: input.revogado_em, p_canal: input.canal, p_prova: input.prova ?? null, p_idempotency_key: `mcp:${input.chave}`,
  });
  return { ok: true, revogacao_id: id, aprovacao_revogada: input.aprovacao_id };
}

// ─── Trava ────────────────────────────────────────────────────────

export const travaVerificarSchema = z.object({
  client_id: UUID,
  acao: z.enum(ACOES_DA_TRAVA),
  nivel: z.enum(ESCOPOS_DO_OK),
  campanha_id: ID_META.optional(),
  conjunto_id: ID_META.optional(),
  anuncio_id: ID_META.optional(),
  chave: CHAVE,
}).strict().superRefine((v, c) => {
  if (!(v.campanha_id || v.conjunto_id || v.anuncio_id)) c.addIssue({ code: 'custom', path: ['campanha_id'], message: 'mande pelo menos um id (e, de preferência, a campanha e o conjunto do anúncio)' });
});

export async function verificarTravaPeloMcp(input: z.infer<typeof travaVerificarSchema>, ctx: Ctx, banco: BancoDaGarantia = db() as unknown as BancoDaGarantia) {
  exigirEscopo(ctx, input.client_id);
  const r = (await chamar(banco, 'ads_trava_verificar', {
    p_client_id: input.client_id, p_acao: input.acao, p_origem: 'mcp', p_nivel: input.nivel,
    p_meta_campaign_id: input.campanha_id ?? null, p_meta_adset_id: input.conjunto_id ?? null, p_meta_ad_id: input.anuncio_id ?? null,
    p_idempotency_key: `mcp:${input.chave}`,
  })) as Record<string, unknown>;
  const permitido = r.permitido !== false;
  return {
    ...r,
    ok: true,
    o_que_fazer: permitido
      ? (r.teria_bloqueado ? 'Pode ativar (a trava está desligada), mas falta o OK do cliente: isto conta na sombra. Peça e registre o OK com aceleriq_ads_registrar_ok.' : 'Pode ativar: há OK do cliente que cobre.')
      : 'NÃO ative: a trava está ligada e não há OK do cliente que cubra. Peça o OK e registre com aceleriq_ads_registrar_ok.',
    depois_de_ativar: permitido ? 'Registre o ACTIVE com aceleriq_ads_registrar_acao (acao ativar) ou aceleriq_garantia_registrar_evento (anuncio_ativo).' : null,
  };
}

// ─── Sombra ───────────────────────────────────────────────────────

export const sombraSchema = z.object({ mes: MES, client_id: UUID.optional() }).strict();

type LinhaDaSombra = { client_id?: string; item: string; situacao: string; credito_teria_pct: number | string; detalhe: unknown };

export async function lerSombraDaGarantia(input: z.infer<typeof sombraSchema>, ctx: Ctx, banco: BancoDaGarantia = db() as unknown as BancoDaGarantia) {
  const mes = `${input.mes}-01`;
  let linhas: LinhaDaSombra[];
  if (input.client_id) {
    exigirEscopo(ctx, input.client_id);
    linhas = ((await chamar(banco, 'garantia_sombra_cliente', { p_client_id: input.client_id, p_mes: mes })) as LinhaDaSombra[] ?? [])
      .map((l) => ({ ...l, client_id: input.client_id }));
  } else {
    linhas = ((await chamar(banco, 'garantia_sombra_mes', { p_mes: mes })) as LinhaDaSombra[] ?? [])
      .filter((l) => !ctx.dataScope || (l.client_id && dataScopeAllowsClient(ctx.dataScope, l.client_id)));
  }
  const porCliente = new Map<string, { client_id: string; credito_teria_pct: number; itens: Array<{ item: string; situacao: string; credito_teria_pct: number; detalhe: unknown }> }>();
  for (const l of linhas) {
    const id = String(l.client_id);
    const c = porCliente.get(id) ?? { client_id: id, credito_teria_pct: 0, itens: [] };
    const pct = Number(l.credito_teria_pct) || 0;
    if (l.item === 'total') c.credito_teria_pct = pct;
    else c.itens.push({ item: l.item, situacao: l.situacao, credito_teria_pct: pct, detalhe: l.detalhe });
    porCliente.set(id, c);
  }
  const clientes = [...porCliente.values()].sort((a, b) => b.credito_teria_pct - a.credito_teria_pct);
  return {
    ok: true, mes: input.mes, modo: 'sombra', cobrado: false,
    aviso: 'Crédito que TERIA saído pela v4. Não é cobrado, não vai à fatura e não mexe em billing.',
    clientes_com_credito: clientes.filter((c) => c.credito_teria_pct > 0).length,
    clientes,
  };
}

// ─── Ferramentas ──────────────────────────────────────────────────

const erroDeEntrada = (e: z.ZodError) => new Error(`Invalid input: ${e.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`);
function comSchema<S extends z.ZodTypeAny>(schema: S, fn: (v: z.infer<S>, ctx: AuthContext) => Promise<unknown>) {
  return async (input: unknown, ctx: AuthContext) => {
    const parsed = schema.safeParse(input ?? {});
    if (!parsed.success) throw erroDeEntrada(parsed.error);
    return await fn(parsed.data, ctx);
  };
}

const ID = { type: 'string', pattern: '^[0-9]{3,30}$' };
const ISO = { type: 'string', format: 'date-time' };

const registrarEventoTool: ToolDefinition = {
  name: 'aceleriq_garantia_registrar_evento',
  title: 'Garantia: registrar fato com data e hora',
  description:
    'Compromisso de Entrega (INF-22). Grava um fato imutável com data e hora: operacao_iniciada (abertura da operação), relatorio_segunda_publicado (o ritual de segunda publicado no portal: referencia_id do ritual e relatorio {conversas, custo_por_conversa, decisoes:[{o_que, porque}]}; vale até segunda 18h, São Paulo), criativo_entregue (criativo novo entregue no painel), anuncio_ativo (algo ficou ACTIVE na Meta: campanha_id, conjunto_id e anuncio_id). ocorreu_em: quando aconteceu (padrão: agora; nunca no futuro). chave: a mesma chave devolve o mesmo evento (retry não duplica). backfill=true + motivo para fato antigo. Não apaga nem edita: para corrigir, aceleriq_garantia_anular_evento. Não cobra nada.',
  scopes: ['aceleriq:write'],
  annotations: ESCRITA,
  inputSchema: {
    type: 'object',
    properties: {
      client_id: { type: 'string', format: 'uuid' },
      tipo: { type: 'string', enum: [...TIPOS_DE_EVENTO_DO_MCP] },
      ocorreu_em: { ...ISO, description: 'Quando o fato aconteceu (ISO com fuso).' },
      chave: { type: 'string', minLength: 8, description: 'Chave de idempotência do fato (ex.: "ritual:<id>").' },
      referencia_tabela: { type: 'string' },
      referencia_id: { type: 'string' },
      campanha_id: ID, conjunto_id: ID, anuncio_id: ID,
      relatorio: {
        type: 'object',
        properties: {
          conversas: { type: 'integer', minimum: 0 },
          custo_por_conversa: { type: ['number', 'null'], minimum: 0 },
          decisoes: { type: 'array', minItems: 1, items: { type: 'object', properties: { o_que: { type: 'string' }, porque: { type: 'string' } }, required: ['o_que', 'porque'], additionalProperties: false } },
        },
        required: ['conversas', 'custo_por_conversa', 'decisoes'],
        additionalProperties: false,
      },
      detalhe: { type: 'object', description: 'Dados extras do fato (sem segredo).' },
      backfill: { type: 'boolean' },
      motivo: { type: 'string' },
    },
    required: ['client_id', 'tipo', 'chave'],
    additionalProperties: false,
  },
  handler: comSchema(registrarEventoSchema, (v, ctx) => registrarEventoDaGarantia(v, ctx)),
};

const anularEventoTool: ToolDefinition = {
  name: 'aceleriq_garantia_anular_evento',
  title: 'Garantia: anular fato (sem apagar)',
  description: 'Corrige um fato da garantia sem apagar: grava uma anulação com motivo; o original fica guardado e deixa de contar na sombra. Depois, se for o caso, registre o fato certo com aceleriq_garantia_registrar_evento.',
  scopes: ['aceleriq:write'],
  annotations: ESCRITA,
  inputSchema: {
    type: 'object',
    properties: { evento_id: { type: 'string', format: 'uuid' }, motivo: { type: 'string', minLength: 5 }, chave: { type: 'string', minLength: 8 } },
    required: ['evento_id', 'motivo', 'chave'],
    additionalProperties: false,
  },
  handler: comSchema(anularEventoSchema, (v, ctx) => anularEventoDaGarantia(v, ctx)),
};

const lerEventosTool: ToolDefinition = {
  name: 'aceleriq_garantia_eventos',
  title: 'Garantia: fatos do cliente',
  description: 'Lê os fatos válidos da garantia de um cliente (sem os anulados), do mais novo para o mais antigo: pagamento, abertura, relatórios de segunda, criativos e anúncios ACTIVE. Filtros: tipo, desde, ate (ISO), limite (até 500). Só leitura.',
  scopes: ['aceleriq:read'],
  annotations: LEITURA,
  inputSchema: {
    type: 'object',
    properties: {
      client_id: { type: 'string', format: 'uuid' },
      tipo: { type: 'string', enum: ['pagamento_confirmado', ...TIPOS_DE_EVENTO_DO_MCP] },
      desde: ISO, ate: ISO,
      limite: { type: 'integer', minimum: 1, maximum: 500 },
    },
    required: ['client_id'],
    additionalProperties: false,
  },
  handler: comSchema(lerEventosSchema, (v, ctx) => lerEventosDaGarantia(v, ctx)),
};

const registrarOkTool: ToolDefinition = {
  name: 'aceleriq_ads_registrar_ok',
  title: 'Anúncios: registrar OK do cliente',
  description: 'Grava o OK do cliente para ativar anúncios: escopo campanha (campanha_id), conjunto (conjunto_id) ou anuncio (anuncio_id). O OK da campanha ou do conjunto cobre as variações dentro dele; reativar o que já teve OK não pede OK novo. aprovado_em: quando o cliente deu o OK. canal: portal, whatsapp, email, presencial ou outro; fora do portal, prova é obrigatória (link, print, id da mensagem). Só acrescenta; para retirar, aceleriq_ads_revogar_ok. Não mexe na Meta.',
  scopes: ['aceleriq:write'],
  annotations: ESCRITA,
  inputSchema: {
    type: 'object',
    properties: {
      client_id: { type: 'string', format: 'uuid' },
      escopo: { type: 'string', enum: [...ESCOPOS_DO_OK] },
      campanha_id: ID, conjunto_id: ID, anuncio_id: ID,
      aprovado_em: ISO,
      canal: { type: 'string', enum: [...CANAIS_DO_OK] },
      prova: { type: 'string' },
      chave: { type: 'string', minLength: 8 },
    },
    required: ['client_id', 'escopo', 'aprovado_em', 'canal', 'chave'],
    additionalProperties: false,
  },
  handler: comSchema(registrarOkSchema, (v, ctx) => registrarOkDoCliente(v, ctx)),
};

const revogarOkTool: ToolDefinition = {
  name: 'aceleriq_ads_revogar_ok',
  title: 'Anúncios: revogar OK do cliente',
  description: 'O cliente retirou o OK: grava a revogação (a partir de revogado_em) sem apagar o OK original. Fora do portal, prova é obrigatória. Não pausa nada na Meta.',
  scopes: ['aceleriq:write'],
  annotations: ESCRITA,
  inputSchema: {
    type: 'object',
    properties: {
      aprovacao_id: { type: 'string', format: 'uuid' }, revogado_em: ISO,
      canal: { type: 'string', enum: [...CANAIS_DO_OK] }, prova: { type: 'string' }, chave: { type: 'string', minLength: 8 },
    },
    required: ['aprovacao_id', 'revogado_em', 'canal', 'chave'],
    additionalProperties: false,
  },
  handler: comSchema(revogarOkSchema, (v, ctx) => revogarOkDoCliente(v, ctx)),
};

const travaVerificarTool: ToolDefinition = {
  name: 'aceleriq_ads_trava_verificar',
  title: 'Anúncios: perguntar à trava antes de ativar',
  description: 'Chame ANTES de deixar algo ACTIVE na Meta fora do painel (Composio ou à mão): acao ativar, reativar ou criar_ativo; nivel campanha, conjunto ou anuncio; mande campanha_id e conjunto_id junto do anuncio_id (o OK da campanha ou do conjunto cobre o anúncio). Devolve permitido, teria_bloqueado, trava_ligada e motivo, e grava a decisão. A trava nasce DESLIGADA: hoje sempre permite e só marca o que teria bloqueado (conta na sombra). permitido=false: não ative. Não mexe na Meta.',
  scopes: ['aceleriq:write'],
  annotations: { ...ESCRITA, idempotentHint: true },
  inputSchema: {
    type: 'object',
    properties: {
      client_id: { type: 'string', format: 'uuid' },
      acao: { type: 'string', enum: [...ACOES_DA_TRAVA] },
      nivel: { type: 'string', enum: [...ESCOPOS_DO_OK] },
      campanha_id: ID, conjunto_id: ID, anuncio_id: ID,
      chave: { type: 'string', minLength: 8, description: 'Uma chave por tentativa (repetir a mesma devolve a mesma decisão).' },
    },
    required: ['client_id', 'acao', 'nivel', 'chave'],
    additionalProperties: false,
  },
  handler: comSchema(travaVerificarSchema, (v, ctx) => verificarTravaPeloMcp(v, ctx)),
};

const sombraTool: ToolDefinition = {
  name: 'aceleriq_garantia_sombra',
  title: 'Garantia: crédito em sombra do mês',
  description: 'O motor de crédito em SOMBRA da v4: por cliente e item (início em 3 dias úteis, relatório de segunda, criativo a cada 15 dias, OK antes do anúncio no ar), cumprido, falhou, em_andamento, sem_dado ou nao_se_aplica, e o crédito que TERIA saído (10% por item, teto 40%, +50% sem OK). mes: AAAA-MM; client_id opcional (sem ele, todos os clientes do seu escopo). Não é cobrado e não vai à fatura. Só leitura.',
  scopes: ['aceleriq:read'],
  annotations: LEITURA,
  inputSchema: {
    type: 'object',
    properties: { mes: { type: 'string', pattern: '^\\d{4}-(0[1-9]|1[0-2])$' }, client_id: { type: 'string', format: 'uuid' } },
    required: ['mes'],
    additionalProperties: false,
  },
  handler: comSchema(sombraSchema, (v, ctx) => lerSombraDaGarantia(v, ctx)),
};

export const FERRAMENTAS_DA_GARANTIA: readonly ToolDefinition[] = [
  registrarEventoTool, anularEventoTool, lerEventosTool, registrarOkTool, revogarOkTool, travaVerificarTool, sombraTool,
];
