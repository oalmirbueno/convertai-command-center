import { describe, expect, it } from "vitest";
import { SEM_DADO, exibirValor, numeroOuNulo, somaOuNulo } from "@/lib/semDado";
import {
  faltaDaCobrancaOuNula,
  mediaDeProgressoOuNula,
  pagoDasParcelasOuNulo,
  progressoOuNulo,
  recebidoOuNulo,
  resumoDoProjetoAvulso,
  serieCompletaOuNula,
  situacaoDoSaldo,
  somaCompletaOuNula,
  valorDaLinhaOuNulo,
} from "@/lib/clientes/financeiroSemDado";

/**
 * Portal do cliente (16/12/2026): falha ou ausência aparece como "sem dado"; zero real continua zero; com dado
 * válido, o cálculo é exatamente o de antes. As funções "antigas" abaixo são cópias literais do código que saiu
 * das telas e servem de oráculo de regressão.
 */

const receivedOfAntigo = (row: any) => {
  const total = Number(row?.amount) || 0;
  const paid = Number(row?.paid_amount) || 0;
  if (row?.status === "partial") return Math.min(paid, total);
  if (row?.status === "paid") return paid > 0 && paid < total ? paid : total;
  return 0;
};
const valorDaLinhaAntigo = (b: any) => (b.status === "pending" ? Number(b.amount) : receivedOfAntigo(b));
const faltaAntiga = (p: any) => (p.status === "partial" ? Math.max(Number(p.amount) - receivedOfAntigo(p), 0) : Number(p.amount));
const pagoAntigo = (installments: any[]) =>
  installments.reduce((s: number, i: any) => s + (i.status === "paid" ? Number(i.amount) : i.status === "partial" ? Number(i.paid_amount || 0) : 0), 0);

const STATUS = ["pending", "paid", "partial", "overdue", "cancelled"];
const VALORES = [0, 1, 99.9, 500, 1197, 2297.5];
const PAGOS = [null, 0, 50, 500, 1197, 3000];

describe("semDado.ts (base)", () => {
  it("preserva zero real e trata ausência/ilegível como null", () => {
    expect(numeroOuNulo(0)).toBe(0);
    expect(numeroOuNulo("0")).toBe(0);
    expect(numeroOuNulo("12.5")).toBe(12.5);
    for (const v of [null, undefined, "", "  ", NaN, Infinity, "abc", true, false]) expect(numeroOuNulo(v)).toBeNull();
    expect(exibirValor(0)).toBe("0");
    expect(exibirValor(null)).toBe(SEM_DADO);
    expect(exibirValor(10, String, true)).toBe(SEM_DADO);
    expect(somaOuNulo([])).toBeNull();
    expect(somaOuNulo([0])).toBe(0);
  });
});

describe("regressão: dado válido dá o mesmo número de antes", () => {
  it("valor da linha de pagamento/parcela e recebido", () => {
    for (const status of STATUS)
      for (const amount of VALORES)
        for (const paid_amount of PAGOS) {
          const linha = { status, amount, paid_amount };
          // Parcial sem valor pago é ausência (antes virava R$ 0,00); fora isso, idêntico.
          if (status === "partial" && paid_amount === null) continue;
          expect(recebidoOuNulo(linha)).toBe(receivedOfAntigo(linha));
          expect(valorDaLinhaOuNulo(linha)).toBe(valorDaLinhaAntigo(linha));
          expect(faltaDaCobrancaOuNula(linha)).toBe(faltaAntiga(linha));
        }
  });

  it("pago, percentual e restante do projeto avulso", () => {
    const parcelas = [
      { status: "paid", amount: 500 },
      { status: "partial", amount: 500, paid_amount: 120 },
      { status: "pending", amount: 500 },
      { status: "overdue", amount: 500, paid_amount: null },
    ];
    for (const total of [0, 1000, 1500, 2297.5]) {
      const r = resumoDoProjetoAvulso(total, parcelas);
      const pago = pagoAntigo(parcelas);
      expect(r).toEqual({ total, pago, pct: total > 0 ? Math.round((pago / total) * 100) : 0, restante: total - pago });
    }
    expect(resumoDoProjetoAvulso(1000, [])).toEqual({ total: 1000, pago: 0, pct: 0, restante: 1000 });
  });

  it("situação do saldo segue as mesmas faixas (500 / 100 / 0)", () => {
    expect(situacaoDoSaldo(501)).toMatchObject({ saldo: 501, texto: "Saldo OK", tom: "success", cor: "text-success" });
    expect(situacaoDoSaldo(500)).toMatchObject({ texto: "Saldo baixo", tom: "warning" });
    expect(situacaoDoSaldo(101)).toMatchObject({ texto: "Saldo baixo", tom: "warning" });
    expect(situacaoDoSaldo(100)).toMatchObject({ texto: "Saldo crítico", tom: "danger" });
    expect(situacaoDoSaldo(-5)).toMatchObject({ texto: "Saldo crítico", tom: "danger" });
    expect(situacaoDoSaldo("750.00")).toMatchObject({ saldo: 750, texto: "Saldo OK" });
  });

  it("média de progresso igual à antiga quando todos têm progresso", () => {
    const projetos = [{ progress: 10 }, { progress: 0 }, { progress: 55 }];
    expect(mediaDeProgressoOuNula(projetos)).toBe(Math.round((10 + 0 + 55) / 3));
  });

  it("série e soma completas iguais às antigas", () => {
    expect(serieCompletaOuNula([100, 0, "250"])).toEqual([100, 0, 250]);
    expect(somaCompletaOuNula([100, 0, "250.5"])).toBe(350.5);
    expect(somaCompletaOuNula([])).toBe(0);
  });
});

describe("zero real continua zero", () => {
  it("saldo 0 é 'Sem saldo', não 'sem dado'", () => {
    expect(situacaoDoSaldo(0)).toMatchObject({ saldo: 0, texto: "Sem saldo", tom: "danger" });
  });
  it("cobrança de R$ 0 e progresso 0%", () => {
    expect(valorDaLinhaOuNulo({ status: "pending", amount: 0 })).toBe(0);
    expect(progressoOuNulo({ progress: 0 })).toBe(0);
    expect(mediaDeProgressoOuNula([{ progress: 0 }])).toBe(0);
    expect(pagoDasParcelasOuNulo([{ status: "paid", amount: 0 }])).toBe(0);
  });
});

describe("ausência vira null (sem dado)", () => {
  it("saldo da carteira ausente não é 'Sem saldo'", () => {
    for (const v of [null, undefined, "", "abc"]) expect(situacaoDoSaldo(v)).toBeNull();
  });
  it("cobrança sem valor", () => {
    expect(valorDaLinhaOuNulo({ status: "pending", amount: null })).toBeNull();
    expect(recebidoOuNulo({ status: "paid", amount: null })).toBeNull();
    expect(recebidoOuNulo({ status: "partial", amount: 500, paid_amount: null })).toBeNull();
    expect(faltaDaCobrancaOuNula({ status: "partial", amount: null, paid_amount: 100 })).toBeNull();
    expect(faltaDaCobrancaOuNula({ status: "pending", amount: undefined })).toBeNull();
  });
  it("status sem recebimento continua 0 mesmo sem valor (não é dado ausente)", () => {
    expect(recebidoOuNulo({ status: "overdue", amount: null })).toBe(0);
  });
  it("projeto avulso: total ou parcela paga sem valor", () => {
    expect(resumoDoProjetoAvulso(null, [{ status: "paid", amount: 100 }])).toEqual({ total: null, pago: 100, pct: null, restante: null });
    expect(resumoDoProjetoAvulso(1000, [{ status: "paid", amount: null }])).toEqual({ total: 1000, pago: null, pct: null, restante: null });
    expect(resumoDoProjetoAvulso(1000, [{ status: "partial", amount: 500, paid_amount: undefined }]).pago).toBeNull();
    // Parcela pendente sem valor não afeta o que já foi pago.
    expect(resumoDoProjetoAvulso(1000, [{ status: "pending", amount: null }, { status: "paid", amount: 400 }]).pago).toBe(400);
  });
  it("série com ponto ausente some inteira", () => {
    expect(serieCompletaOuNula([100, null, 200])).toBeNull();
    expect(serieCompletaOuNula([100, undefined])).toBeNull();
  });
  it("soma com parcela desconhecida é desconhecida", () => {
    expect(somaCompletaOuNula([100, null])).toBeNull();
  });
  it("progresso ausente não entra como 0% na média", () => {
    expect(progressoOuNulo({})).toBeNull();
    expect(progressoOuNulo({ progress: null })).toBeNull();
    expect(mediaDeProgressoOuNula([{ progress: 80 }, { progress: null }])).toBe(80);
    expect(mediaDeProgressoOuNula([{ progress: null }])).toBeNull();
    expect(mediaDeProgressoOuNula([])).toBeNull();
  });
});
