/**
 * Métricas do portal (16/12/2026): ausência nunca vira 0.
 * Regras puras, sem React e sem rede. Zero real é preservado.
 */
import { numeroOuNulo, SEM_DADO } from "@/lib/semDado";

/** Série só quando todos os pontos existem; um ponto ausente faria uma queda falsa → null. */
export function serieCompleta(valores: unknown[]): number[] | null {
  const nums = valores.map(numeroOuNulo);
  return nums.every((n): n is number => n !== null) ? nums : null;
}

/** Maior valor real (mínimo 1 para escala de barra); sem nenhum valor real → null. */
export function maiorOuNulo(valores: unknown[]): number | null {
  const nums = valores.map(numeroOuNulo).filter((n): n is number => n !== null);
  return nums.length ? Math.max(...nums, 1) : null;
}

/** Formata ou "sem dado". */
export function formatarOuSemDado(v: unknown, formatar: (n: number) => string): string {
  const n = numeroOuNulo(v);
  return n === null ? SEM_DADO : formatar(n);
}

type LinhaDeAnuncio = { campaign_id: string; spend?: unknown; reach?: unknown };
export type ConhecidoDaCampanha = { investidoConhecido: boolean; alcanceConhecido: boolean };

/**
 * Campanhas ao vivo: o resumo compartilhado (adsLanguage) conta ausência como 0.
 * Aqui só se diz o que é conhecido. Investido: todo dia precisa de gasto real.
 * Alcance (maior dia, piso honesto): basta um dia com alcance real.
 * Carteira: conhecida só se todas as campanhas forem.
 */
export function conhecidoDosAnuncios(rows: LinhaDeAnuncio[]): ConhecidoDaCampanha & { porCampanha: Map<string, ConhecidoDaCampanha> } {
  const porCampanha = new Map<string, ConhecidoDaCampanha>();
  for (const row of rows) {
    const atual = porCampanha.get(row.campaign_id) ?? { investidoConhecido: true, alcanceConhecido: false };
    if (numeroOuNulo(row.spend) === null) atual.investidoConhecido = false;
    if (numeroOuNulo(row.reach) !== null) atual.alcanceConhecido = true;
    porCampanha.set(row.campaign_id, atual);
  }
  const todas = [...porCampanha.values()];
  return {
    porCampanha,
    investidoConhecido: todas.length > 0 && todas.every((c) => c.investidoConhecido),
    alcanceConhecido: todas.length > 0 && todas.every((c) => c.alcanceConhecido),
  };
}

/** Consultas em lote: se qualquer uma falhou, lança (ausência não vira lista vazia nem 0). */
export function exigirConsultasSemErro(resultados: Array<{ error?: unknown }>): void {
  const falha = resultados.find((r) => r?.error);
  if (falha) throw new Error("Consulta do retrato falhou: dados indisponíveis.");
}

/** Gasto de campanhas: "sem dado" se houve erro ou se nenhuma linha tem gasto real. Lista vazia é vazio válido. */
export function gastoSemDado(erro: unknown, gastos: unknown[]): boolean {
  if (erro) return true;
  return gastos.length > 0 && gastos.every((g) => numeroOuNulo(g) === null);
}

/** Custo por resultado só com gasto completo e resultados > 0; senão null. */
export function custoPorResultadoOuNulo(gastos: unknown[], resultados: unknown): number | null {
  const total = somaCompletaOuNulo(gastos);
  const r = numeroOuNulo(resultados);
  return total === null || r === null || r <= 0 ? null : total / r;
}

/** Colunas da série: união das chaves de todas as linhas; entra se houver ao menos um valor real (0 incluso). */
export function colunasDaSerie(rows: Array<Record<string, unknown>>): string[] {
  const chaves: string[] = [];
  for (const row of rows) for (const k of Object.keys(row || {})) if (k !== "label" && !chaves.includes(k)) chaves.push(k);
  return chaves.filter((k) => rows.some((row) => numeroOuNulo(row?.[k]) !== null));
}

/** Estatística de uma coluna só com valores reais; pico pode ser 0 real. Sem valor real → nulls. */
export function estatisticaDaColuna(valores: unknown[]) {
  const reais = valores.map(numeroOuNulo).filter((n): n is number => n !== null);
  if (!reais.length) return { total: null, media: null, pico: null, minimo: null, tendencia: null };
  const total = reais.reduce((a, b) => a + b, 0);
  const primeiro = reais[0];
  const ultimo = reais[reais.length - 1];
  return {
    total,
    media: total / reais.length,
    pico: Math.max(...reais),
    minimo: Math.min(...reais),
    tendencia: primeiro > 0 ? ((ultimo - primeiro) / primeiro) * 100 : null,
  };
}

/** Texto da dica do gráfico: null/ausente vira "sem dado", 0 fica 0. */
export function valorDaDica(v: unknown): string {
  return formatarOuSemDado(v, (n) => n.toLocaleString("pt-BR"));
}

/** Soma de uma coluna; se algum valor da coluna faltar, o total é desconhecido → null. */
export function somaCompletaOuNulo(valores: unknown[]): number | null {
  const s = serieCompleta(valores);
  return s && s.length ? s.reduce((a, b) => a + b, 0) : null;
}
