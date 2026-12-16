/**
 * Tela do cliente (16/12/2026): falha ou ausência de dado aparece como "sem dado";
 * zero real continua zero. Nunca usar `Number(x) || 0` para exibição.
 */
export const SEM_DADO = "sem dado";

/** Número quando existe de fato; null para null/undefined/""/NaN/Infinity. 0 é preservado. */
export function numeroOuNulo(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "string" && v.trim() === "") return null;
  if (typeof v === "boolean") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

/** Formata ou devolve "sem dado". `falhou` força "sem dado" (erro na consulta). */
export function exibirValor(v: unknown, formatar: (n: number) => string = String, falhou = false): string {
  if (falhou) return SEM_DADO;
  const n = numeroOuNulo(v);
  return n === null ? SEM_DADO : formatar(n);
}

/** Soma só valores reais; lista vazia de dados válidos → null (não 0). */
export function somaOuNulo(valores: unknown[]): number | null {
  const ok = valores.map(numeroOuNulo).filter((n): n is number => n !== null);
  return ok.length ? ok.reduce((a, b) => a + b, 0) : null;
}
