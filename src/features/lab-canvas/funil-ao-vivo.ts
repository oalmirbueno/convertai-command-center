import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { normalizarPainel, type Fluxo } from "@/lib/centralDeAutomacoes";

/**
 * Funil AO VIVO no canvas (INF-28, etapa 1). SÓ LEITURA, com o JWT de quem está logado (RLS de sempre):
 * nenhum insert, update, delete nem rpc que grave. Atualiza sozinho a cada 60 s (e quando a aba volta
 * ao foco; com a aba escondida o react-query não consulta).
 *
 * Fontes (todas já em produção, migration 20261208222631 `funil_conexoes`):
 * - Produto do mapa: lab_grupo_sementes (produto_id ↔ projeto_id). Sem semente = sem produto.
 * - CRM da casa (commercial_*): rpc funil_metricas(produto_slug), só admin/manager (senão 42501).
 * - Rafael (operador "mercurio"): commercial_lead_messages e commercial_handoffs dos leads do produto.
 * - n8n: automacao_fluxo_produtos (fluxos ligados ao produto) + rpc automacoes_painel() (estado de cada fluxo).
 * Sem dado = estado vazio explícito. Nunca número inventado.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export const VIVO_FUNIL = { refetchInterval: 60_000, staleTime: 30_000, refetchOnWindowFocus: true } as const;
export const LIMITE_DE_LEADS = 200;

// ------------------------------------------------------------------ mapeamento etapa do funil ↔ etapa do CRM

export type PapelDoFunil = "entrada" | "principal" | "resultado" | "upsell" | "downsell";
export const PAPEIS: PapelDoFunil[] = ["entrada", "principal", "resultado", "upsell", "downsell"];
export const ROTULO_DO_PAPEL: Record<PapelDoFunil, string> = { entrada: "Entrada", principal: "Principal", resultado: "Resultado", upsell: "Upsell", downsell: "Downsell" };

/** Entrada = novo/contato; principal = diagnóstico/proposta/negociação; resultado = ganho/perdido; upsell e downsell = clientes ganhos. */
export const ETAPAS_DO_PAPEL: Record<PapelDoFunil, string[]> = {
  entrada: ["novo", "contato"],
  principal: ["diagnostico", "proposta", "negociacao"],
  resultado: ["ganho", "perdido"],
  upsell: ["ganho"],
  downsell: ["ganho"],
};
export const ROTULO_DA_ETAPA_CRM: Record<string, string> = { novo: "Novo", contato: "Em contato", diagnostico: "Diagnóstico", proposta: "Proposta", negociacao: "Negociação", ganho: "Ganho", perdido: "Perdido" };
export const ORDEM_DO_CRM = ["novo", "contato", "diagnostico", "proposta", "negociacao", "ganho"];

// ------------------------------------------------------------------ normalização (puro)

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : 0);
const numOuNulo = (v: unknown): number | null => (v === null || v === undefined ? null : typeof v === "number" && Number.isFinite(v) ? v : null);
const txt = (v: unknown): string => (typeof v === "string" ? v : "");
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

export interface Conversao { de: string; para: string; alcancaramDe: number; alcancaramPara: number; taxa: number | null }
export interface FluxoDaMetrica { fluxoId: string; nome: string; grupo: string; ativo: boolean; ultimaExecucao: string | null; erros24h: number; total24h: number }
export interface MetricasDoFunil {
  produtoSlug: string;
  geradoEm: string | null;
  leadsTotal: number;
  porEtapa: Record<string, number>;
  porPapel: { entrada: number; principal: number; ganho: number; perdido: number; upsell: number; downsell: number };
  alcancaram: Record<string, number>;
  conversoes: Conversao[];
  valor: { leads: number; mensal: number; avulso: number };
  qualificados: { total: number; porDiagnostico: number; porInteressado: number; regra: string };
  fluxos: FluxoDaMetrica[];
}

/** O que a funil_metricas devolve → o que a tela usa. null = resposta que não é a esperada (nada de número inventado). */
export function normalizarMetricas(v: unknown): MetricasDoFunil | null {
  const o = obj(v);
  if (typeof o.leads_total !== "number" || !txt(o.produto_slug)) return null;
  const etapas = obj(o.leads_por_etapa_crm);
  const mapa = obj(o.mapa_etapas_funil);
  const alc = obj(o.alcancaram_etapa_crm);
  const val = obj(o.valor_em_negociacao);
  const q = obj(o.qualificados);
  const res = obj(mapa.resultado);
  const porEtapa: Record<string, number> = {};
  for (const k of ["novo", "contato", "diagnostico", "proposta", "negociacao", "ganho", "perdido"]) porEtapa[k] = num(etapas[k]);
  const alcancaram: Record<string, number> = {};
  for (const k of ORDEM_DO_CRM) alcancaram[k] = num(alc[k]);
  return {
    produtoSlug: txt(o.produto_slug),
    geradoEm: txt(o.gerado_em) || null,
    leadsTotal: num(o.leads_total),
    porEtapa,
    porPapel: {
      entrada: num(obj(mapa.entrada).leads),
      principal: num(obj(mapa.principal).leads),
      ganho: num(res.ganho),
      perdido: num(res.perdido),
      upsell: num(obj(mapa.upsell).leads),
      downsell: num(obj(mapa.downsell).leads),
    },
    alcancaram,
    conversoes: arr(o.conversao_proxima_etapa).map((c) => {
      const k = obj(c);
      return { de: txt(k.de), para: txt(k.para), alcancaramDe: num(k.alcancaram_de), alcancaramPara: num(k.alcancaram_para), taxa: numOuNulo(k.taxa) };
    }).filter((c) => c.de && c.para),
    valor: { leads: num(val.leads), mensal: num(val.mensal), avulso: num(val.avulso) },
    qualificados: { total: num(q.total), porDiagnostico: num(q.por_diagnostico), porInteressado: num(q.por_interessado_acq07), regra: txt(q.regra) },
    fluxos: arr(o.fluxos_n8n).map((f) => {
      const k = obj(f);
      return { fluxoId: txt(k.fluxo_id), nome: txt(k.nome), grupo: txt(k.grupo), ativo: k.ativo === true, ultimaExecucao: txt(k.ultima_execucao) || null, erros24h: num(k.erros_24h), total24h: num(k.total_24h) };
    }).filter((f) => f.fluxoId),
  };
}

export interface ConversaoDoPapel { saida: Conversao | null; dentro: Conversao[] }

const achar = (m: MetricasDoFunil, de: string, para: string): Conversao => m.conversoes.find((c) => c.de === de && c.para === para) || { de, para, alcancaramDe: m.alcancaram[de] || 0, alcancaramPara: m.alcancaram[para] || 0, taxa: null };

/**
 * Conversão para a PRÓXIMA etapa do funil: a da última etapa do CRM do nó para a primeira do nó seguinte
 * (entrada: contato → diagnóstico; principal: negociação → ganho). "Dentro" = os passos do próprio nó.
 */
export function conversaoDoPapel(m: MetricasDoFunil, papel: PapelDoFunil): ConversaoDoPapel {
  if (papel === "entrada") return { saida: achar(m, "contato", "diagnostico"), dentro: [achar(m, "novo", "contato")] };
  if (papel === "principal") return { saida: achar(m, "negociacao", "ganho"), dentro: [achar(m, "diagnostico", "proposta"), achar(m, "proposta", "negociacao")] };
  return { saida: null, dentro: [] };
}

export const leadsDoPapel = (m: MetricasDoFunil, papel: PapelDoFunil): number =>
  papel === "resultado" ? m.porPapel.ganho + m.porPapel.perdido : m.porPapel[papel];

// ------------------------------------------------------------------ formatação (puro)

export const pct = (taxa: number | null): string => {
  if (taxa === null || taxa === undefined) return "sem base";
  const v = Math.round(taxa * 1000) / 10;
  return `${String(v).replace(".", ",")}%`;
};
export const reais = (v: number): string => `R$ ${Math.round(v).toLocaleString("pt-BR")}`;

/** Início do dia em São Paulo (UTC-3 fixo, sem horário de verão desde 2019), em ISO UTC. */
export function inicioDoDiaSP(agora: Date = new Date()): string {
  const deslocado = new Date(agora.getTime() - 3 * 3600_000);
  const dia = Date.UTC(deslocado.getUTCFullYear(), deslocado.getUTCMonth(), deslocado.getUTCDate());
  return new Date(dia + 3 * 3600_000).toISOString();
}

export const horaDaLeitura = (ms: number) => new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(new Date(ms));

export function haQuanto(iso: string | null, agora: Date = new Date()): string {
  if (!iso) return "nunca rodou";
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return "sem data";
  const min = Math.max(0, Math.round((agora.getTime() - t) / 60000));
  if (min < 1) return "agora";
  if (min < 60) return `há ${min} min`;
  if (min < 48 * 60) return `há ${Math.round(min / 60)} h`;
  const d = new Date(t - 3 * 3600_000);
  return `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

// ------------------------------------------------------------------ Rafael (operador mercurio)

export interface RafaelDoDia {
  /** Leads com mensagem do Rafael hoje (distintos). */
  conversasHoje: number;
  mensagensEnviadasHoje: number;
  respostasHoje: number;
  /** Mensagens do Rafael hoje em todos os produtos (contexto), ou null se não deu para ler. */
  enviadasHojeEmTodos: number | null;
  ultimaMensagem: string | null;
  handoffs: { total: number; hoje: number; abertos: number };
}

interface LinhaDeMensagem { lead_id?: string; direcao?: string; operador_slug?: string | null; enviada_em?: string | null }
interface LinhaDeRepasse { repassado_em?: string | null; situacao?: string | null }

/** Conta as linhas lidas (puro, testável). */
export function resumoDoRafael(mensagens: unknown, repasses: unknown, inicioDeHoje: string, enviadasEmTodos: number | null, ultima: string | null): RafaelDoDia {
  const hoje = (arr(mensagens) as LinhaDeMensagem[]).filter((m) => m && m.enviada_em && m.enviada_em >= inicioDeHoje);
  const enviadas = hoje.filter((m) => m.operador_slug === "mercurio" && m.direcao === "saida");
  const recebidas = hoje.filter((m) => m.direcao === "entrada");
  const rs = (arr(repasses) as LinhaDeRepasse[]).filter(Boolean);
  return {
    conversasHoje: new Set(enviadas.map((m) => m.lead_id)).size,
    mensagensEnviadasHoje: enviadas.length,
    respostasHoje: recebidas.length,
    enviadasHojeEmTodos: enviadasEmTodos,
    ultimaMensagem: ultima,
    handoffs: {
      total: rs.length,
      hoje: rs.filter((r) => r.repassado_em && r.repassado_em >= inicioDeHoje).length,
      abertos: rs.filter((r) => r.situacao === "nova" || r.situacao === "aberta").length,
    },
  };
}

// ------------------------------------------------------------------ erros

export class SemPermissao extends Error { constructor() { super("Sem permissão para ler isto."); this.name = "SemPermissao"; } }
const negado = (e: { code?: string; status?: number; message?: string } | null | undefined) =>
  !!e && (e.code === "42501" || e.status === 401 || e.status === 403 || /permission denied|row-level security|forbidden|not authorized/i.test(String(e.message || "")));
function lancar(e: { code?: string; status?: number; message?: string }): never {
  if (negado(e)) throw new SemPermissao();
  throw new Error("Não consegui ler agora.");
}

// ------------------------------------------------------------------ leituras (somente SELECT / rpc de leitura)

export async function lerProdutoDoMapa(projetoId: string): Promise<string | null> {
  const { data, error } = await db.from("lab_grupo_sementes").select("produto_id").eq("projeto_id", projetoId).limit(1);
  if (error) lancar(error);
  const linha = arr(data)[0];
  const id = txt(obj(linha).produto_id);
  return id || null;
}

export async function lerMetricas(slug: string): Promise<MetricasDoFunil> {
  const { data, error } = await db.rpc("funil_metricas", { p_produto_slug: slug });
  if (error) lancar(error);
  const m = normalizarMetricas(data);
  if (!m) throw new Error("A resposta do CRM veio em formato inesperado.");
  return m;
}

export async function lerRafael(slug: string, agora: Date = new Date()): Promise<RafaelDoDia> {
  const inicio = inicioDoDiaSP(agora);
  const [mensagens, todos, ultima, repasses] = await Promise.all([
    db.from("commercial_lead_messages").select("lead_id, direcao, operador_slug, enviada_em, commercial_leads!inner(produto_slug)").eq("commercial_leads.produto_slug", slug).gte("enviada_em", inicio).limit(2000),
    db.from("commercial_lead_messages").select("id", { count: "exact", head: true }).eq("operador_slug", "mercurio").eq("direcao", "saida").gte("enviada_em", inicio),
    db.from("commercial_lead_messages").select("enviada_em, commercial_leads!inner(produto_slug)").eq("commercial_leads.produto_slug", slug).order("enviada_em", { ascending: false }).limit(1),
    db.from("commercial_handoffs").select("repassado_em, situacao, commercial_leads!inner(produto_slug)").eq("operador_slug", "mercurio").eq("commercial_leads.produto_slug", slug).limit(1000),
  ]);
  for (const r of [mensagens, ultima, repasses]) if (r.error) lancar(r.error);
  return resumoDoRafael(mensagens.data, repasses.data, inicio, todos.error ? null : typeof todos.count === "number" ? todos.count : null, txt(obj(arr(ultima.data)[0]).enviada_em) || null);
}

export interface FluxoDoFunil {
  fluxoId: string;
  nome: string;
  ativo: boolean;
  ultimaExecucao: string | null;
  erros24h: number;
  total24h: number;
  /** false = o fluxo está ligado ao produto, mas o coletor do painel não trouxe o estado dele. */
  lido: boolean;
}

/** Junta os fluxos ligados ao produto (automacao_fluxo_produtos) com o estado do painel (automacoes_painel). */
export function juntarFluxos(ligados: string[], painelFluxos: Fluxo[], daMetrica: FluxoDaMetrica[]): FluxoDoFunil[] {
  const porId = new Map(painelFluxos.map((f) => [f.id, f]));
  const metrica = new Map(daMetrica.map((f) => [f.fluxoId, f]));
  return ligados.map((id) => {
    const f = porId.get(id);
    const m = metrica.get(id);
    if (f) return { fluxoId: id, nome: f.nome, ativo: f.ativo, ultimaExecucao: f.ultima ? f.ultima.inicio : null, erros24h: f.erros24h, total24h: f.total24h, lido: true };
    if (m) return { fluxoId: id, nome: m.nome, ativo: m.ativo, ultimaExecucao: m.ultimaExecucao, erros24h: m.erros24h, total24h: m.total24h, lido: true };
    return { fluxoId: id, nome: id, ativo: false, ultimaExecucao: null, erros24h: 0, total24h: 0, lido: false };
  }).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR", { numeric: true }));
}

export async function lerFluxos(slug: string): Promise<FluxoDoFunil[]> {
  const lig = await db.from("automacao_fluxo_produtos").select("fluxo_id").eq("produto_slug", slug).limit(200);
  if (lig.error) lancar(lig.error);
  const ids = arr(lig.data).map((l) => txt(obj(l).fluxo_id)).filter(Boolean);
  if (!ids.length) return [];
  const painel = await db.rpc("automacoes_painel");
  if (painel.error) lancar(painel.error);
  return juntarFluxos(ids, normalizarPainel(painel.data).fluxos, []);
}

export interface LeadDaLista { id: string; nome: string; empresa: string; etapa: string; mensal: number; avulso: number; origem: string; atualizadoEm: string | null }

export function normalizarLeads(v: unknown): LeadDaLista[] {
  return arr(v).map((l) => {
    const k = obj(l);
    return { id: txt(k.id), nome: txt(k.name) || "(sem nome)", empresa: txt(k.company), etapa: txt(k.stage), mensal: num(k.monthly_value), avulso: num(k.one_off_value), origem: txt(k.origin), atualizadoEm: txt(k.updated_at) || null };
  }).filter((l) => l.id);
}

export async function lerLeads(slug: string, papel: PapelDoFunil): Promise<{ leads: LeadDaLista[]; total: number }> {
  const { data, error, count } = await db
    .from("commercial_leads")
    .select("id, name, company, stage, monthly_value, one_off_value, origin, updated_at", { count: "exact" })
    .eq("produto_slug", slug)
    .is("archived_at", null)
    .in("stage", ETAPAS_DO_PAPEL[papel])
    .order("updated_at", { ascending: false })
    .limit(LIMITE_DE_LEADS);
  if (error) lancar(error);
  const leads = normalizarLeads(data);
  return { leads, total: typeof count === "number" ? count : leads.length };
}

// ------------------------------------------------------------------ hooks

export type LeituraDoFunil<T> = { estado: "carregando" } | { estado: "negado" } | { estado: "erro" } | { estado: "ok"; dados: T; atualizadoEm: number };

function leitura<T>(q: { data: T | undefined; error: unknown; isPending: boolean; dataUpdatedAt: number }): LeituraDoFunil<T> {
  if (q.error instanceof SemPermissao) return { estado: "negado" };
  if (q.data !== undefined) return { estado: "ok", dados: q.data, atualizadoEm: q.dataUpdatedAt };
  if (q.error) return { estado: "erro" };
  return { estado: "carregando" };
}

export interface FunilAoVivo {
  produto: LeituraDoFunil<string | null>;
  metricas: LeituraDoFunil<MetricasDoFunil> | null;
  rafael: LeituraDoFunil<RafaelDoDia> | null;
  fluxos: LeituraDoFunil<FluxoDoFunil[]> | null;
  /** Última leitura bem-sucedida (ms), para o "atualizado às". */
  atualizadoEm: number | null;
}

export function useFunilAoVivo(projetoId: string | null, ativo: boolean): FunilAoVivo {
  const semente = useQuery({
    queryKey: ["lab-canvas", "funil-ao-vivo", "produto", projetoId],
    queryFn: () => lerProdutoDoMapa(projetoId as string),
    enabled: ativo && !!projetoId,
    staleTime: 300_000,
    refetchOnWindowFocus: false,
    retry: false,
  });
  const slug = semente.data || null;
  const metricas = useQuery({
    queryKey: ["lab-canvas", "funil-ao-vivo", "metricas", slug],
    queryFn: () => lerMetricas(slug as string),
    enabled: ativo && !!slug,
    ...VIVO_FUNIL,
    retry: false,
  });
  const temLeads = !!metricas.data && metricas.data.leadsTotal > 0;
  const rafael = useQuery({
    queryKey: ["lab-canvas", "funil-ao-vivo", "rafael", slug],
    queryFn: () => lerRafael(slug as string),
    enabled: ativo && !!slug && temLeads,
    ...VIVO_FUNIL,
    retry: false,
  });
  const fluxos = useQuery({
    queryKey: ["lab-canvas", "funil-ao-vivo", "fluxos", slug],
    queryFn: () => lerFluxos(slug as string),
    enabled: ativo && !!slug,
    ...VIVO_FUNIL,
    retry: false,
  });
  const quando = [metricas.dataUpdatedAt, rafael.dataUpdatedAt, fluxos.dataUpdatedAt].filter((t) => t > 0);
  return {
    produto: leitura<string | null>(semente as never),
    metricas: slug ? leitura(metricas) : null,
    rafael: slug && temLeads ? leitura(rafael) : null,
    fluxos: slug ? leitura(fluxos) : null,
    atualizadoEm: quando.length ? Math.max(...quando) : null,
  };
}

export function useLeadsDoNo(slug: string | null, papel: PapelDoFunil | null) {
  return useQuery({
    queryKey: ["lab-canvas", "funil-ao-vivo", "leads", slug, papel],
    queryFn: () => lerLeads(slug as string, papel as PapelDoFunil),
    enabled: !!slug && !!papel,
    ...VIVO_FUNIL,
    retry: false,
  });
}
