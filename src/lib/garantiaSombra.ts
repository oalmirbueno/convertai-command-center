/**
 * INF-22 (07/12/2026): a tela da garantia em SOMBRA. Lê garantia_sombra_mes (o banco calcula tudo) e
 * só organiza para mostrar: um cliente por linha, os quatro compromissos e o crédito que TERIA saído
 * pela v4. Nada aqui cobra, grava ou liga a trava.
 */

export type ItemDaGarantia = "inicio_operacao" | "relatorio_segunda" | "criativo_novo" | "aprovacao_anuncio";
export type SituacaoDaGarantia = "cumprido" | "falhou" | "em_andamento" | "sem_dado" | "nao_se_aplica";

export type LinhaDaSombra = {
  client_id: string;
  item: ItemDaGarantia | "total";
  situacao: string;
  credito_teria_pct: number | string | null;
  detalhe: Record<string, unknown> | null;
};

export type ItemDoCliente = { item: ItemDaGarantia; situacao: SituacaoDaGarantia; pct: number; falhas: string[] };
export type ClienteNaSombra = { client_id: string; total_pct: number; itens: Record<ItemDaGarantia, ItemDoCliente | null>; falhou: number };

export const ITENS_DA_GARANTIA: readonly ItemDaGarantia[] = ["inicio_operacao", "relatorio_segunda", "criativo_novo", "aprovacao_anuncio"];

export const ROTULO_DO_ITEM: Record<ItemDaGarantia, string> = {
  inicio_operacao: "Início em 3 dias úteis",
  relatorio_segunda: "Relatório de segunda",
  criativo_novo: "Criativo a cada 15 dias",
  aprovacao_anuncio: "OK antes do anúncio",
};

export const ROTULO_DA_SITUACAO: Record<SituacaoDaGarantia, string> = {
  cumprido: "Cumprido",
  falhou: "Falhou",
  em_andamento: "No prazo",
  sem_dado: "Sem registro",
  nao_se_aplica: "Não se aplica",
};

export const TOM_DA_SITUACAO: Record<SituacaoDaGarantia, string> = {
  cumprido: "bg-success-soft text-success",
  falhou: "bg-danger-soft text-destructive",
  em_andamento: "bg-muted text-foreground",
  sem_dado: "bg-warning-soft text-warning",
  nao_se_aplica: "bg-muted text-muted-foreground",
};

const SITUACOES = new Set<string>(["cumprido", "falhou", "em_andamento", "sem_dado", "nao_se_aplica"]);
const situacao = (s: string): SituacaoDaGarantia => (SITUACOES.has(s) ? (s as SituacaoDaGarantia) : "sem_dado");
const pct = (v: unknown) => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** Data curta em São Paulo (dd/mm). */
export function diaSP(iso: unknown): string {
  const d = typeof iso === "string" ? new Date(iso.length === 10 ? `${iso}T12:00:00-03:00` : iso) : null;
  return d && Number.isFinite(d.getTime()) ? d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" }) : "?";
}

/** O que falhou, em frases curtas, a partir do detalhe que o banco devolve. */
export function falhasDoItem(item: ItemDaGarantia, detalhe: Record<string, unknown> | null, sit: SituacaoDaGarantia): string[] {
  const d = detalhe ?? {};
  if (item === "inicio_operacao") {
    if (d.falta === "pagamento_confirmado") return ["Sem 1º pagamento registrado."];
    if (sit !== "falhou") return [];
    return [d.operacao_iniciada_em ? `Abriu em ${diaSP(d.operacao_iniciada_em)}; o prazo era ${diaSP(d.prazo_ate)}.` : `Não abriu até ${diaSP(d.prazo_ate)}.`];
  }
  if (item === "aprovacao_anuncio") {
    const sem = pct(d.ativos_sem_ok), teria = pct(d.trava_teria_bloqueado);
    const f: string[] = [];
    if (sem > 0) f.push(`${sem} ${sem === 1 ? "ativação" : "ativações"} sem OK do cliente.`);
    if (teria > 0) f.push(`A trava teria barrado ${teria} ${teria === 1 ? "vez" : "vezes"}.`);
    return f;
  }
  const lista = Array.isArray(d.falhas) ? (d.falhas as Array<Record<string, unknown>>) : [];
  if (item === "relatorio_segunda") {
    return lista.map((x) => `Segunda ${diaSP(x.segunda)}: ${x.falha === "sem_conteudo_minimo" ? "publicado sem conversas, custo ou o que cortou/reforçou" : "não publicado até 18h"}.`);
  }
  return lista.map((x) => `Prazo de ${diaSP(x.prazo)} sem criativo novo.`);
}

/** Um cliente por linha, quem teria mais crédito primeiro. */
export function agruparSombra(linhas: readonly LinhaDaSombra[]): ClienteNaSombra[] {
  const porCliente = new Map<string, ClienteNaSombra>();
  for (const l of linhas) {
    if (!l || !l.client_id) continue;
    const c = porCliente.get(l.client_id) ?? {
      client_id: l.client_id, total_pct: 0, falhou: 0,
      itens: { inicio_operacao: null, relatorio_segunda: null, criativo_novo: null, aprovacao_anuncio: null },
    };
    if (l.item === "total") c.total_pct = pct(l.credito_teria_pct);
    else if ((ITENS_DA_GARANTIA as readonly string[]).includes(l.item)) {
      const s = situacao(l.situacao);
      c.itens[l.item] = { item: l.item, situacao: s, pct: pct(l.credito_teria_pct), falhas: falhasDoItem(l.item, l.detalhe, s) };
      if (s === "falhou") c.falhou += 1;
    }
    porCliente.set(l.client_id, c);
  }
  return [...porCliente.values()].sort((a, b) => b.total_pct - a.total_pct || b.falhou - a.falhou);
}

export function resumoDaSombra(clientes: readonly ClienteNaSombra[]) {
  const comCredito = clientes.filter((c) => c.total_pct > 0);
  const porItem = Object.fromEntries(ITENS_DA_GARANTIA.map((i) => [i, clientes.filter((c) => c.itens[i]?.situacao === "falhou").length])) as Record<ItemDaGarantia, number>;
  return {
    medidos: clientes.length,
    comCredito: comCredito.length,
    mediaPct: comCredito.length ? Math.round(comCredito.reduce((s, c) => s + c.total_pct, 0) / comCredito.length) : 0,
    porItem,
  };
}

/** Mês corrente em São Paulo, no formato AAAA-MM. */
export function mesAtualSP(agora = new Date()): string {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit" }).formatToParts(agora);
  return `${p.find((x) => x.type === "year")?.value}-${p.find((x) => x.type === "month")?.value}`;
}

export function nomeDoMes(mes: string): string {
  const [a, m] = mes.split("-").map(Number);
  if (!a || !m) return mes;
  return new Date(Date.UTC(a, m - 1, 15)).toLocaleDateString("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" });
}

/** Erro do PostgREST quando a função ainda não está no banco (migrations INF-22 pendentes). */
export const garantiaAusente = (e: { code?: string } | null | undefined) => !!e && (e.code === "PGRST202" || e.code === "42883" || e.code === "42P01" || e.code === "PGRST205");
