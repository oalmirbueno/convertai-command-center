import { describe, expect, it } from "vitest";
import { COLUNAS, montarDadosDoCFO } from "../../supabase/functions/agente-cfo/modulos/cfo-dados";
import { retratoDoCFO } from "../../supabase/functions/agente-cfo/modulos/cfo-calculos";

const HOJE = "2026-12-14";

function retrato(cobrancas: Record<string, unknown>[], parcelas: Record<string, unknown>[] = []) {
  return retratoDoCFO(
    montarDadosDoCFO({
      hoje: HOJE,
      cobrancas,
      pagamentos: [{ id: "pp1", client_id: "c1", project: { name: "Site" }, installments: parcelas }],
      despesas: [],
      clientes: [{ id: "c1", company_name: "Cliente Um", plan_value: 1000, plan_status: "active", client_type: "recurring" }],
      config: { opening_balance: 0 },
      caixinhas: null,
    }),
  );
}

describe("CFO: colunas explícitas e perdão", () => {
  it("lê colunas explícitas, sem '*', com perdao_id em billing e nas parcelas", () => {
    expect(COLUNAS.cobrancas).not.toContain("*");
    expect(COLUNAS.pagamentos).not.toContain("*");
    expect(COLUNAS.cobrancas.split(",").map((c) => c.trim())).toContain("perdao_id");
    expect(COLUNAS.pagamentos).toMatch(/payment_installments\([^)]*\bperdao_id\b[^)]*\)/);
    for (const c of ["id", "amount", "paid_amount", "status", "due_date", "paid_date", "description"]) {
      expect(COLUNAS.pagamentos).toMatch(new RegExp(`payment_installments\\([^)]*\\b${c}\\b`));
    }
  });

  it("leva o perdao_id da cobrança até o motor", () => {
    const d = montarDadosDoCFO({
      hoje: HOJE,
      cobrancas: [{ id: "b1", status: "pending", amount: 10, perdao_id: "p1" }, { id: "b2", status: "pending", amount: 5 }],
      pagamentos: [],
      despesas: [],
      clientes: [],
      config: null,
      caixinhas: null,
    });
    expect(d.cobrancas.map((b) => b.perdao_id)).toEqual(["p1", null]);
  });

  it("perdão na parcial preserva o recibo no caixa e tira só o saldo do atrasado", () => {
    const r = retrato(
      [
        // Original parcial: 400 recebidos antes do perdão.
        { id: "b1", client_id: "c1", type: "renewal", amount: 1000, paid_amount: 400, status: "partial", due_date: "2026-11-10", paid_date: "2026-11-12", perdao_id: "p1" },
        // Linha nova do saldo, perdoada.
        { id: "b2", client_id: "c1", type: "renewal", amount: 600, paid_amount: 0, status: "pending", due_date: "2026-11-10", perdao_id: "p1" },
      ],
      [{ id: "i1", amount: 500, paid_amount: 200, status: "partial", due_date: "2026-11-01", paid_date: "2026-11-02", perdao_id: "p2" }],
    );
    expect(r.caixa.recebidoTotal).toBe(600);
    expect(r.atrasados.receber).toEqual([]);
    expect(r.atrasados.totalReceber).toBe(0);
  });

  it("não esconde dívida histórica sem perdão (cobrança e parcela parcial)", () => {
    const r = retrato(
      [
        { id: "b3", client_id: "c1", type: "renewal", amount: 300, paid_amount: 0, status: "pending", due_date: "2026-10-01", perdao_id: null },
        { id: "b4", client_id: "c1", type: "renewal", amount: 900, paid_amount: 0, status: "pending", due_date: "2026-09-01", perdao_id: "p9" },
      ],
      [{ id: "i2", amount: 500, paid_amount: 200, status: "partial", due_date: "2026-11-01", paid_date: "2026-11-02", perdao_id: null }],
    );
    expect(r.atrasados.receber.map((x) => [x.id, x.valor]).sort()).toEqual([["b3", 300], ["i2", 300]]);
    expect(r.atrasados.totalReceber).toBe(600);
    expect(r.caixa.recebidoTotal).toBe(200);
  });
});

it.each([["active", true], ["inactive", false], ["standby", false], ["active", false]] as const)(
  "CFO preserva saldo e filtra sugestões de cobrança em %s, pausa %s", (plan_status, cobranca_pausada) => {
    const r = retratoDoCFO(montarDadosDoCFO({
      hoje: HOJE, pagamentos: [], despesas: [], config: null, caixinhas: null,
      clientes: [{ id: "c", plan_status, cobranca_pausada }],
      cobrancas: [{ id: "b", client_id: "c", type: "renewal", status: "pending", amount: 50, due_date: "2026-12-01" }],
    }));
    expect(r.atrasados.totalReceber).toBe(50);
    expect(r.acoesDoMes.some(a => a.chave === "cobrar")).toBe(plan_status === "active" && !cobranca_pausada);
  },
);
