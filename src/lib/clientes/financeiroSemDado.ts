import { numeroOuNulo } from "@/lib/semDado";

/**
 * Portal do cliente (16/12/2026): números do financeiro e do painel sem inventar zero.
 *
 * Regra única: com dado válido, o resultado é exatamente o cálculo que a tela já fazia; com dado ausente,
 * ilegível ou com a consulta falhando, o resultado é `null` e a tela mostra "sem dado" (ou esconde o
 * indicador numérico). Zero real (valor 0 gravado) continua 0. Nada aqui grava ou muda status.
 */

type Linha = { status?: unknown; amount?: unknown; paid_amount?: unknown } | null | undefined;

/** Soma em que qualquer parcela desconhecida torna o total desconhecido. Lista vazia é zero real. */
export function somaCompletaOuNula(valores: unknown[]): number | null {
  let total = 0;
  for (const v of valores) {
    const n = numeroOuNulo(v);
    if (n === null) return null;
    total += n;
  }
  return total;
}

/**
 * Quanto já entrou de uma cobrança ou parcela. Mesmo cálculo do antigo `receivedOf`:
 * parcial → min(pago, total); pago → valor pago quando menor que o total, senão o total; demais → 0.
 * Sem o valor da cobrança (ou sem o valor pago de uma parcial), devolve null.
 */
export function recebidoOuNulo(linha: Linha): number | null {
  const status = linha?.status;
  if (status !== "paid" && status !== "partial") return 0;
  const total = numeroOuNulo(linha?.amount);
  const pago = numeroOuNulo(linha?.paid_amount);
  if (status === "partial") return total === null || pago === null ? null : Math.min(pago, total);
  if (total === null) return null;
  return pago !== null && pago > 0 && pago < total ? pago : total;
}

/** Valor mostrado na linha de pagamento/parcela: pendente mostra o valor cheio; os demais, o recebido. */
export function valorDaLinhaOuNulo(linha: Linha): number | null {
  return linha?.status === "pending" ? numeroOuNulo(linha?.amount) : recebidoOuNulo(linha);
}

/** Quanto falta da próxima cobrança (parcial desconta o que já entrou; nunca negativo). */
export function faltaDaCobrancaOuNula(linha: Linha): number | null {
  const total = numeroOuNulo(linha?.amount);
  if (linha?.status !== "partial") return total;
  const recebido = recebidoOuNulo(linha);
  return total === null || recebido === null ? null : Math.max(total - recebido, 0);
}

/** Série do minigráfico: só existe se todos os valores existem (barra de zero inventado engana). */
export function serieCompletaOuNula(valores: unknown[]): number[] | null {
  const serie = valores.map(numeroOuNulo);
  return serie.some((n) => n === null) ? null : (serie as number[]);
}

/** Quanto já foi pago das parcelas de um projeto avulso (pago soma o valor; parcial, o valor pago). */
export function pagoDasParcelasOuNulo(parcelas: Linha[] | null | undefined): number | null {
  const valores: unknown[] = [];
  for (const p of parcelas || []) {
    if (p?.status === "paid") valores.push(p.amount);
    else if (p?.status === "partial") valores.push(p.paid_amount);
  }
  return somaCompletaOuNula(valores);
}

export type ResumoDoProjetoAvulso = {
  total: number | null;
  pago: number | null;
  /** Percentual pago (inteiro). Total zero → 0, como antes. */
  pct: number | null;
  restante: number | null;
};

export function resumoDoProjetoAvulso(totalBruto: unknown, parcelas: Linha[] | null | undefined): ResumoDoProjetoAvulso {
  const total = numeroOuNulo(totalBruto);
  const pago = pagoDasParcelasOuNulo(parcelas);
  if (total === null || pago === null) return { total, pago, pct: null, restante: null };
  return { total, pago, pct: total > 0 ? Math.round((pago / total) * 100) : 0, restante: total - pago };
}

/** Situação do saldo de uma carteira de Ads. Sem saldo lido → null (não é "Sem saldo"). */
export function situacaoDoSaldo(saldoBruto: unknown):
  | { saldo: number; cor: string; texto: string; tom: "success" | "warning" | "danger" }
  | null {
  const saldo = numeroOuNulo(saldoBruto);
  if (saldo === null) return null;
  const cor = saldo > 500 ? "text-success" : saldo > 100 ? "text-warning" : "text-destructive";
  const texto = saldo > 500 ? "Saldo OK" : saldo > 100 ? "Saldo baixo" : saldo === 0 ? "Sem saldo" : "Saldo crítico";
  const tom = saldo > 500 ? "success" : saldo > 100 ? "warning" : "danger";
  return { saldo, cor, texto, tom };
}

/** Progresso de um projeto (0 a 100) ou null quando não foi informado. */
export function progressoOuNulo(projeto: { progress?: unknown } | null | undefined): number | null {
  return numeroOuNulo(projeto?.progress);
}

/** Média arredondada do progresso dos projetos que têm progresso; nenhum informado → null. */
export function mediaDeProgressoOuNula(projetos: Array<{ progress?: unknown }> | null | undefined): number | null {
  const valores = (projetos || []).map(progressoOuNulo).filter((n): n is number => n !== null);
  return valores.length ? Math.round(valores.reduce((s, n) => s + n, 0) / valores.length) : null;
}
