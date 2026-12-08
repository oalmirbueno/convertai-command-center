/**
 * MCP 2.57.0 (08/12/2026, INF-24 v4): o canvas do Laboratório (mapa do funil) pelo MCP.
 *
 * - aceleriq_lab_canvas_mapas: lista os mapas (projetos lab-canvas-v1) e lê um mapa inteiro.
 * - aceleriq_lab_canvas_numeros: os números do funil em tempo real, das mesmas fontes da tela
 *   (Ads, vendas-webhook, Agenda, grupos). O que não tem fonte volta como "conectar", nunca inventado.
 * - aceleriq_lab_canvas_editar: cria/atualiza/remove etapas e conexões. Grava pela própria função
 *   `laboratorio` (projeto_salvar com versao_esperada), com a sessão da pessoa e idempotency_key.
 * - aceleriq_lab_canvas_gerar_copy: copy da etapa pelo preencher-ia (o mesmo da tela), na carteira de IA
 *   do dono do mapa. Sem confirmar_custo só estima (sem IA). aplicar=true grava a copy no nó.
 *
 * Nada aqui publica anúncio, mexe em verba, manda WhatsApp ou e-mail. Sem tabela nova.
 */

import { z } from 'https://esm.sh/zod@3.23.8';
import type { ToolDefinition } from '../../_shared/mcp-tools.ts';
import type { AuthContext } from '../../_shared/mcp-auth.ts';
import { db, isUuid } from './aceleriq-read-services.ts';
import { chamarMesa, umaVez } from './mcp-mesas-acoes.ts';
import { conferirClienteDoPainel, exigirCasaInteira } from './painel-leituras.ts';
import { ErroDaFerramenta } from './robustez.ts';
import {
  aplicarOperacoes,
  canvasComMapa,
  contextoDoFunil,
  FORMATO_DO_MAPA,
  mapaDoCanvas,
  nivelNoCaminho,
  PECAS_DE_COPY,
  resumoDoNivel,
  ROTULO_DA_PECA,
  somarVendas,
  TIPOS_DE_ETAPA,
  TONS,
  type Mapa,
  type Operacao,
} from './lab-canvas-regras.ts';

type Objeto = Record<string, unknown>;
const obj = (v: unknown): Objeto => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Objeto) : {});
const lista = (v: unknown): Objeto[] => (Array.isArray(v) ? (v as Objeto[]) : []);

const READ = { readOnlyHint: true, idempotentHint: true, destructiveHint: false, openWorldHint: false };
const WRITE = { readOnlyHint: false, idempotentHint: false, destructiveHint: false, openWorldHint: false };
const UUID = z.string().uuid();
const CHAVE = z.string().min(8).max(128).regex(/^[A-Za-z0-9._:-]+$/, 'idempotency_key: 8 a 128 caracteres [A-Za-z0-9._:-]');
const J_UUID = (d: string) => ({ type: 'string', format: 'uuid', description: d });
const J_CHAVE = { type: 'string', minLength: 8, maxLength: 128, description: 'Chave única da ação. Repetir a mesma chave não refaz nada (24 h, por credencial).' };
const J_CAMINHO = { type: 'array', items: { type: 'string' }, maxItems: 4, description: 'Ids das etapas até o canvas interno (ex.: ["anuncio"] = dentro de Anúncios). Vazio = canvas principal.' };
const CONTA_META_DA_ACELERIQ = '1871637719955892';

function validar<T>(schema: z.ZodType<T>, input: unknown): T {
  const r = schema.safeParse(input ?? {});
  if (!r.success) throw new Error(`Invalid input: ${r.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`);
  return r.data;
}

const desde = (dias: number) => new Date(Date.now() - dias * 86400000).toISOString();

/** Lê o projeto com o mapa, conferindo o acesso da credencial. */
async function lerProjeto(projetoId: string, ctx: AuthContext): Promise<{ p: Objeto; mapa: Mapa }> {
  if (!isUuid(projetoId)) throw new ErroDaFerramenta('entrada_invalida', 'projeto_id precisa ser um UUID.');
  const { data, error } = await db().from('lab_projetos').select('id, nome, client_id, canvas, versao, status, updated_at').eq('id', projetoId).maybeSingle();
  if (error) throw new ErroDaFerramenta('leitura', `lab_projetos: ${error.message}`);
  const p = data as Objeto | null;
  if (!p) throw new ErroDaFerramenta('nao_encontrado', 'Projeto do Laboratório não encontrado.');
  if (p.client_id) await conferirClienteDoPainel(p.client_id, ctx);
  else exigirCasaInteira(ctx);
  const mapa = mapaDoCanvas(p.canvas);
  if (!mapa) throw new ErroDaFerramenta('nao_e_mapa', 'Este projeto não é um mapa do funil (lab-canvas-v1).', 'Liste os mapas com aceleriq_lab_canvas_mapas; projetos antigos do Laboratório seguem em aceleriq_laboratorio.');
  return { p, mapa };
}

/** Cliente da carteira de IA: o dono do mapa, ou o cliente Aceleriq quando o produto é da casa. */
async function clienteDaIA(mapa: Mapa): Promise<string | null> {
  const dono = obj(mapa.dono);
  if (dono.tipo === 'cliente' && isUuid(dono.clienteId)) return String(dono.clienteId);
  if (dono.tipo !== 'aceleriq') return null;
  // Cliente = perfil com papel client (mesma regra de aceleriq_list_clients); a tela escolhe o de nome Aceleriq.
  const { data } = await db().from('profiles').select('id').or('company_name.ilike.%aceleriq%,full_name.ilike.%aceleriq%').limit(10);
  const ids = lista(data).map((c) => String(c.id));
  if (!ids.length) return null;
  const { data: papeis } = await db().from('user_roles').select('user_id').eq('role', 'client').in('user_id', ids).limit(1);
  const c = lista(papeis)[0];
  return c ? String(c.user_id) : null;
}

// ─── leitura: mapas ─────────────────────────────────────────────

/** MCP 2.57.1 (INF-26): grupo de cada projeto (lab_grupo_itens → lab_grupos). Sem tabela ou sem linha: sem grupo (null). */
export async function gruposDosProjetos(banco: { from: (t: string) => any } = db()): Promise<Map<string, string>> {
  const fora = new Map<string, string>();
  try {
    const [g, i] = await Promise.all([banco.from('lab_grupos').select('id, nome').limit(200), banco.from('lab_grupo_itens').select('item, grupo_id').limit(5000)]);
    if (g.error || i.error) return fora;
    const nome = new Map(lista(g.data).map((x) => [String(x.id), String(x.nome)]));
    for (const x of lista(i.data)) { const n = nome.get(String(x.grupo_id)); if (n) fora.set(String(x.item), n); }
  } catch { /* sem grupos: a lista segue igual */ }
  return fora;
}

const ENTRADA_MAPAS = z.object({ projeto_id: UUID.optional(), client_id: UUID.optional(), detalhe: z.enum(['enxuto', 'completo']).optional(), incluir_arquivados: z.boolean().optional() }).strict();

async function mapas(i: z.infer<typeof ENTRADA_MAPAS>, ctx: AuthContext) {
  if (i.projeto_id) {
    const { p, mapa } = await lerProjeto(i.projeto_id, ctx);
    const completo = i.detalhe === 'completo';
    return {
      projeto: { id: p.id, nome: p.nome, client_id: p.client_id, versao: p.versao, status: p.status, updated_at: p.updated_at },
      mapa: { nome: mapa.nome, modelo: mapa.modelo ?? null, dono: mapa.dono, oferta: mapa.oferta, ...(completo ? { respostas: mapa.respostas ?? null } : {}) },
      canvas: resumoDoNivel(mapa.raiz, true, completo ? 0 : 2),
      tipos_de_etapa: TIPOS_DE_ETAPA,
      tons_de_seta: TONS,
      proximo_passo: 'Para mudar: aceleriq_lab_canvas_editar com projeto_id, versao_esperada (acima) e as operações. Para números: aceleriq_lab_canvas_numeros.',
    };
  }
  if (i.client_id) await conferirClienteDoPainel(i.client_id, ctx);
  else exigirCasaInteira(ctx);
  let q = db().from('lab_projetos').select('id, nome, client_id, versao, status, updated_at, canvas').order('updated_at', { ascending: false }).limit(200);
  if (i.client_id) q = q.eq('client_id', i.client_id);
  // INF-26: arquivados ficam de fora por padrão (a tela faz o mesmo); incluir_arquivados: true traz todos.
  if (i.incluir_arquivados !== true) q = q.eq('status', 'ativo');
  const { data, error } = await q;
  if (error) throw new ErroDaFerramenta('leitura', `lab_projetos: ${error.message}`);
  const grupoDe = await gruposDosProjetos();
  const itens = lista(data).flatMap((p) => {
    const m = mapaDoCanvas(p.canvas);
    if (!m) return [];
    return [{ id: p.id, nome: p.nome, client_id: p.client_id, versao: p.versao, status: p.status, updated_at: p.updated_at, grupo: grupoDe.get(String(p.id)) ?? null, modelo: m.modelo ?? null, dono: obj(m.dono).tipo ?? null, etapas: m.raiz.etapas.length, conexoes: m.raiz.setas.length }];
  });
  return { formato: FORMATO_DO_MAPA, total: itens.length, mapas: itens.slice(0, 50) };
}

const mapasTool: ToolDefinition = {
  name: 'aceleriq_lab_canvas_mapas',
  title: 'Laboratório (canvas): mapas do funil',
  description: 'Mapas do funil do Laboratório em canvas (/laboratorio, formato lab-canvas-v1). Sem projeto_id: lista os mapas ativos (incluir_arquivados: true soma os arquivados; nome, grupo, dono, modelo, etapas, conexões, versão). Com projeto_id: o mapa inteiro, com etapas (tipo, título, preço, link, copy aplicada), conexões (rótulo, valor, tom), grupos e canvas internos (Anúncios: campanha, conjunto, público, criativo). Leitura pura.',
  scopes: ['aceleriq:read'],
  annotations: READ,
  inputSchema: {
    type: 'object',
    properties: { projeto_id: J_UUID('Um mapa (id do projeto).'), client_id: J_UUID('Só os mapas do cliente.'), detalhe: { type: 'string', enum: ['enxuto', 'completo'] }, incluir_arquivados: { type: 'boolean', description: 'Na lista, traz também os mapas arquivados (padrão: só os ativos).' } },
    additionalProperties: false,
  },
  handler: async (input, ctx) => await mapas(validar(ENTRADA_MAPAS, input), ctx),
} as ToolDefinition;

// ─── leitura: números ao vivo ───────────────────────────────────

const ENTRADA_NUMEROS = z.object({ projeto_id: UUID, dias: z.number().int().min(1).max(90).optional() }).strict();

async function numeros(i: z.infer<typeof ENTRADA_NUMEROS>, ctx: AuthContext) {
  const { p, mapa } = await lerProjeto(i.projeto_id, ctx);
  const dias = i.dias ?? 30;
  const dono = obj(mapa.dono);
  const clienteId = dono.tipo === 'cliente' && isUuid(dono.clienteId) ? String(dono.clienteId) : (p.client_id as string | null) || null;
  const ehAceleriq = dono.tipo === 'aceleriq';
  if (!clienteId && !ehAceleriq) {
    return { projeto_id: p.id, dono: 'livre', aviso: 'Mapa sem dono (livre): não há fonte para ler. Defina o dono do produto no mapa.', ads: { estado: 'conectar' }, vendas: { estado: 'conectar' }, agenda: { estado: 'conectar' }, whatsapp: { estado: 'conectar' } };
  }
  const b = db();
  const lerAds = async () => {
    let alvo: { col: string; v: string } | null = clienteId ? { col: 'client_id', v: clienteId } : null;
    if (!alvo && ehAceleriq) {
      const { data } = await b.from('external_accounts').select('id').eq('external_id', CONTA_META_DA_ACELERIQ).limit(1);
      const c = lista(data)[0];
      if (c) alvo = { col: 'external_account_id', v: String(c.id) };
    }
    if (!alvo) return { estado: 'conectar', onde: '/mesa-ads' };
    const [ativas, diario] = await Promise.all([
      b.from('ads_campaigns').select('id', { count: 'exact', head: true }).eq(alvo.col, alvo.v).eq('effective_status', 'ACTIVE'),
      b.from('ads_campaign_daily').select('day, spend, clicks, impressions').eq(alvo.col, alvo.v).gte('day', desde(dias).slice(0, 10)).limit(5000),
    ]);
    const linhas = diario.error ? [] : lista(diario.data);
    if (!linhas.length && !ativas.count) return { estado: 'sem_eventos', campanhas_ativas: 0 };
    const soma = (k: string) => Math.round(linhas.reduce((a, l) => a + (Number(l[k]) || 0), 0) * 100) / 100;
    const ate = linhas.reduce((a, l) => (String(l.day) > a ? String(l.day) : a), '');
    return { estado: 'ao_vivo', campanhas_ativas: ativas.count || 0, gasto: soma('spend'), cliques: soma('clicks'), impressoes: soma('impressions'), ate: ate || null };
  };
  const lerVendas = async () => {
    const filtro = <Q extends { eq: (c: string, v: unknown) => Q; or: (s: string) => Q; is: (c: string, v: null) => Q }>(q: Q): Q =>
      ehAceleriq ? (clienteId ? q.or(`client_id.is.null,client_id.eq.${clienteId}`) : q.is('client_id', null)) : q.eq('client_id', clienteId);
    const [integ, ev] = await Promise.all([
      filtro(b.from('vendas_integracoes').select('gateway, ativo')).eq('ativo', true),
      filtro(b.from('vendas_eventos').select('tipo, valor, gateway, recebido_em')).gte('recebido_em', desde(dias)).limit(5000),
    ]);
    const gateways = integ.error ? [] : Array.from(new Set(lista(integ.data).map((g) => String(g.gateway))));
    const eventos = ev.error ? [] : lista(ev.data);
    if (!gateways.length && !eventos.length) return { estado: 'conectar', onde: '/membros/administrar' };
    return { estado: eventos.length ? 'ao_vivo' : 'sem_eventos', gateways, ...somarVendas(eventos) };
  };
  const lerAgenda = async () => {
    if (!clienteId) return { estado: 'conectar', onde: '/calendario' };
    const [ag, pub] = await Promise.all([
      b.from('editorial_publications').select('id', { count: 'exact', head: true }).eq('client_id', clienteId).eq('status', 'scheduled').gte('scheduled_at', new Date().toISOString()),
      b.from('editorial_publications').select('id', { count: 'exact', head: true }).eq('client_id', clienteId).eq('status', 'published').gte('published_at', desde(dias)),
    ]);
    const agendadas = ag.count || 0, publicadas = pub.count || 0;
    return { estado: agendadas || publicadas ? 'ao_vivo' : 'sem_eventos', agendadas, publicadas };
  };
  const lerWhats = async () => {
    if (!clienteId) return { estado: 'conectar', onde: '/grupos' };
    const { count, error } = await b.from('cliente_grupo_whatsapp').select('client_id', { count: 'exact', head: true }).eq('client_id', clienteId);
    return error || !count ? { estado: 'conectar', onde: '/grupos', conversas: 'conectar' } : { estado: 'ao_vivo', grupos: count, conversas: 'conectar' };
  };
  const pedaco = async (fn: () => Promise<Objeto>) => { try { return await fn(); } catch (e) { return { estado: 'erro', erro: String((e as Error)?.message || e).slice(0, 200) }; } };
  const [ads, vendas, agenda, whatsapp] = await Promise.all([pedaco(lerAds), pedaco(lerVendas), pedaco(lerAgenda), pedaco(lerWhats)]);
  return {
    projeto_id: p.id,
    dono: ehAceleriq ? 'aceleriq' : 'cliente',
    client_id: clienteId,
    janela_dias: dias,
    lido_em: new Date().toISOString(),
    ads, vendas, agenda, whatsapp,
    regra: 'estado "conectar" = não há fonte ligada no painel; nenhum número é estimado. Conversas de WhatsApp não têm fonte legível pelo painel.',
  };
}

const numerosTool: ToolDefinition = {
  name: 'aceleriq_lab_canvas_numeros',
  title: 'Laboratório (canvas): números do funil ao vivo',
  description: 'Números reais do funil de um mapa, das mesmas fontes da tela: Ads (campanhas ativas, gasto, cliques, impressões), vendas pelo webhook (Kiwify, Hotmart, Stripe, Mercado Pago, Asaas: compras, receita, carrinhos, Pix, boletos, reembolsos; sem dado do comprador), Agenda (agendadas e publicadas) e grupos de WhatsApp. O que não tem fonte volta "conectar" com a tela onde ligar. Leitura pura.',
  scopes: ['aceleriq:read'],
  annotations: READ,
  inputSchema: {
    type: 'object',
    properties: { projeto_id: J_UUID('O mapa.'), dias: { type: 'integer', minimum: 1, maximum: 90, description: 'Janela (padrão 30).' } },
    required: ['projeto_id'],
    additionalProperties: false,
  },
  handler: async (input, ctx) => await numeros(validar(ENTRADA_NUMEROS, input), ctx),
} as ToolDefinition;

// ─── escrita: editar o mapa ─────────────────────────────────────

const OPERACAO = z.object({
  op: z.enum(['adicionar_etapa', 'atualizar_etapa', 'remover_etapa', 'ligar', 'atualizar_seta', 'desligar', 'aplicar_copy']),
  caminho: z.array(z.string().max(80)).max(4).optional(),
  id: z.string().max(120).optional(),
  tipo: z.string().max(40).optional(),
  titulo: z.string().max(120).optional(),
  legenda: z.string().max(160).optional(),
  preco: z.string().max(40).optional(),
  url: z.string().max(500).optional(),
  ligar_de: z.string().max(120).optional(),
  campos: z.record(z.unknown()).optional(),
  de: z.string().max(120).optional(),
  para: z.string().max(120).optional(),
  rotulo: z.string().max(40).optional(),
  valor: z.string().max(40).optional(),
  tom: z.enum(TONS).optional(),
  copy: z.record(z.unknown()).optional(),
}).strict();

const ENTRADA_EDITAR = z.object({ projeto_id: UUID, versao_esperada: z.number().int().min(0), operacoes: z.array(OPERACAO).min(1).max(40), idempotency_key: CHAVE }).strict();

/** Grava o mapa pela função do Laboratório (confere acesso e versão como a tela). */
async function salvarMapa(p: Objeto, mapa: Mapa, versaoEsperada: number, ctx: AuthContext) {
  const r = await chamarMesa('laboratorio', 'projeto_salvar', { projeto_id: p.id, versao_esperada: versaoEsperada, canvas: canvasComMapa(p.canvas, mapa) }, ctx);
  return obj(r.projeto);
}

const editarTool: ToolDefinition = {
  name: 'aceleriq_lab_canvas_editar',
  title: 'Laboratório (canvas): editar etapas e conexões',
  description: 'Muda um mapa do funil, como na tela: adicionar_etapa (tipo de tipos_de_etapa, titulo, legenda, preco, url, ligar_de), atualizar_etapa (id + campos: titulo, legenda, preco, url, canal, ferramenta, motor, texto, cor #RRGGBB, icone, tamanho compacto|grande), remover_etapa (leva junto as conexões e o canvas interno), ligar (de, para, rotulo, valor, tom neutro|verde|vermelho|tracejado; recusa ligar na mesma etapa e conexão repetida), atualizar_seta, desligar (id ou de+para) e aplicar_copy (id + copy). `caminho` aponta o canvas interno (ex.: ["anuncio"]). Tudo ou nada: uma operação inválida não grava nenhuma. Grava pela função do Laboratório com versao_esperada (pegue em aceleriq_lab_canvas_mapas; se mudou, releia). Não publica nem envia nada. Exige OAuth (sessão da pessoa); idempotency_key evita repetir.',
  scopes: ['aceleriq:write'],
  annotations: WRITE,
  inputSchema: {
    type: 'object',
    properties: {
      projeto_id: J_UUID('O mapa.'),
      versao_esperada: { type: 'integer', minimum: 0, description: 'projeto.versao lida agora.' },
      operacoes: {
        type: 'array', minItems: 1, maxItems: 40,
        items: {
          type: 'object',
          properties: {
            op: { type: 'string', enum: ['adicionar_etapa', 'atualizar_etapa', 'remover_etapa', 'ligar', 'atualizar_seta', 'desligar', 'aplicar_copy'] },
            caminho: J_CAMINHO,
            id: { type: 'string' }, tipo: { type: 'string', enum: [...TIPOS_DE_ETAPA] }, titulo: { type: 'string' }, legenda: { type: 'string' }, preco: { type: 'string' }, url: { type: 'string' },
            ligar_de: { type: 'string', description: 'adicionar_etapa: liga desta etapa para a nova.' },
            campos: { type: 'object', description: 'atualizar_etapa: campos a mudar (null limpa).' },
            de: { type: 'string' }, para: { type: 'string' }, rotulo: { type: 'string', maxLength: 40 }, valor: { type: 'string', maxLength: 40 }, tom: { type: 'string', enum: [...TONS] },
            copy: { type: 'object', description: 'aplicar_copy: headline, bullets[], cta, anuncio, email, whatsapp.' },
          },
          required: ['op'],
          additionalProperties: false,
        },
      },
      idempotency_key: J_CHAVE,
    },
    required: ['projeto_id', 'versao_esperada', 'operacoes', 'idempotency_key'],
    additionalProperties: false,
  },
  handler: async (input, ctx) => {
    const i = validar(ENTRADA_EDITAR, input);
    const { p, mapa } = await lerProjeto(i.projeto_id, ctx);
    if (Number(p.versao) !== i.versao_esperada) {
      throw new ErroDaFerramenta('versao_mudou', `O mapa está na versão ${p.versao}, não ${i.versao_esperada}.`, 'Releia com aceleriq_lab_canvas_mapas e refaça as operações sobre a versão atual.');
    }
    const r = aplicarOperacoes(mapa, i.operacoes as unknown as Operacao[]);
    if (r.erros.length) throw new ErroDaFerramenta('operacao_invalida', r.erros.join(' '), 'Nada foi gravado. Corrija e mande de novo.');
    return await umaVez('aceleriq_lab_canvas_editar', ctx, i.idempotency_key, async () => {
      const salvo = await salvarMapa(p, r.mapa, i.versao_esperada, ctx);
      return { ref: `lab_projeto:${p.id}`, resultado: { projeto_id: p.id, versao: salvo.versao ?? null, feitos: r.feitos, aviso: 'Mapa salvo. A tela aberta recarrega pela versão nova.' } };
    });
  },
} as ToolDefinition;

// ─── escrita: gerar copy ────────────────────────────────────────

const ENTRADA_COPY = z.object({
  projeto_id: UUID,
  etapa_id: z.string().max(120),
  caminho: z.array(z.string().max(80)).max(4).optional(),
  pecas: z.array(z.enum(PECAS_DE_COPY)).min(1).max(6),
  pedido: z.string().max(600).optional(),
  confirmar_custo: z.boolean().optional(),
  aplicar: z.boolean().optional(),
  idempotency_key: CHAVE.optional(),
}).strict();

const copyTool: ToolDefinition = {
  name: 'aceleriq_lab_canvas_gerar_copy',
  title: 'Laboratório (canvas): gerar copy da etapa com IA',
  description: 'Copy de uma etapa do mapa (headline, bullets, cta, anuncio, email, whatsapp) pelo mesmo preencher-ia da tela, com o contexto do funil (oferta, preço, etapa e para onde vai) e a regra de não inventar números, preços nem depoimentos. Cobra na carteira de IA do dono do mapa (cliente, ou o cliente Aceleriq). Sem confirmar_custo=true só ESTIMA (sem IA, sem custo). Com confirmar_custo=true gera; aplicar=true grava a copy no nó (precisa de idempotency_key). Não publica nem envia nada. Exige OAuth.',
  scopes: ['aceleriq:write'],
  longRunning: true,
  annotations: WRITE,
  inputSchema: {
    type: 'object',
    properties: {
      projeto_id: J_UUID('O mapa.'),
      etapa_id: { type: 'string', description: 'Id da etapa (aceleriq_lab_canvas_mapas).' },
      caminho: J_CAMINHO,
      pecas: { type: 'array', items: { type: 'string', enum: [...PECAS_DE_COPY] }, minItems: 1, maxItems: 6 },
      pedido: { type: 'string', maxLength: 600, description: 'Pedido extra (tom, público, ângulo).' },
      confirmar_custo: { type: 'boolean', description: 'true gera (custo da IA). Sem isso só estima.' },
      aplicar: { type: 'boolean', description: 'true grava a copy no nó.' },
      idempotency_key: J_CHAVE,
    },
    required: ['projeto_id', 'etapa_id', 'pecas'],
    additionalProperties: false,
  },
  handler: async (input, ctx) => {
    const i = validar(ENTRADA_COPY, input);
    if (i.aplicar && !i.idempotency_key) throw new Error('Invalid input: aplicar=true precisa de idempotency_key.');
    const { p, mapa } = await lerProjeto(i.projeto_id, ctx);
    const nivel = nivelNoCaminho(mapa.raiz, i.caminho ?? []);
    const etapa = nivel && nivel.etapas.find((e) => e.id === i.etapa_id);
    if (!nivel || !etapa) throw new ErroDaFerramenta('nao_encontrado', `Etapa "${i.etapa_id}" não existe neste canvas.`);
    const clientId = await clienteDaIA(mapa);
    if (!clientId) throw new ErroDaFerramenta('sem_carteira', 'Mapa sem dono: a copy precisa da carteira de IA de um cliente.', 'Defina o dono do produto no mapa (cliente ou Aceleriq).');
    const vizinhos = nivel.setas.filter((s) => s.de === etapa.id).map((s) => nivel.etapas.find((e) => e.id === s.para)?.titulo).filter((x): x is string => !!x);
    const corpo = {
      papel: 'documento',
      client_id: clientId,
      modelo_id: null,
      campos: i.pecas.map((k) => ({ chave: k, ...ROTULO_DA_PECA[k] })),
      fontes: [],
      contexto: contextoDoFunil(mapa, etapa, vizinhos),
      instrucao: `Escreva a copy desta etapa do funil em português do Brasil. Use só o que está no contexto; não invente números, preços, prazos nem depoimentos.${i.pedido ? ` Pedido da pessoa: ${i.pedido}` : ''}`,
      substituir: true,
    };
    if (!i.confirmar_custo) {
      const est = await chamarMesa('preencher-ia', 'estimar', corpo, ctx);
      return { so_estimativa: true, client_id: clientId, estimativa: est, proximo_passo: 'Para gerar, chame de novo com confirmar_custo=true (e aplicar=true + idempotency_key para gravar no nó).' };
    }
    const gerar = async () => {
      const r = await chamarMesa('preencher-ia', 'preencher', corpo, ctx);
      const v = obj(r.valores);
      const copy: Objeto = { origem: 'mcp' };
      for (const k of i.pecas) {
        const x = v[k];
        if (k === 'bullets') copy.bullets = Array.isArray(x) ? x.map(String).filter(Boolean).slice(0, 6) : typeof x === 'string' ? x.split(/\n+/).map((s) => s.replace(/^[-•*]\s*/, '').trim()).filter(Boolean).slice(0, 6) : undefined;
        else if (typeof x === 'string' && x) copy[k] = x;
      }
      return { r, copy };
    };
    if (!i.aplicar) {
      const { r, copy } = await gerar();
      return { gerada: true, aplicada: false, client_id: clientId, copy, custo_usd: r.custo_usd ?? null, modelo: r.modelo_id ?? null, avisos: r.avisos ?? [] };
    }
    return await umaVez('aceleriq_lab_canvas_gerar_copy', ctx, i.idempotency_key as string, async () => {
      const { r, copy } = await gerar();
      const ap = aplicarOperacoes(mapa, [{ op: 'aplicar_copy', caminho: i.caminho, id: etapa.id, copy } as Operacao]);
      if (ap.erros.length) return { ref: null, resultado: { gerada: true, aplicada: false, motivo: ap.erros.join(' '), copy, custo_usd: r.custo_usd ?? null } };
      const salvo = await salvarMapa(p, ap.mapa, Number(p.versao), ctx);
      return { ref: `lab_projeto:${p.id}`, resultado: { gerada: true, aplicada: true, versao: salvo.versao ?? null, client_id: clientId, copy, custo_usd: r.custo_usd ?? null, modelo: r.modelo_id ?? null, avisos: r.avisos ?? [] } };
    });
  },
} as ToolDefinition;

export const FERRAMENTAS_DO_LAB_CANVAS: readonly ToolDefinition[] = [mapasTool, numerosTool, editarTool, copyTool];
