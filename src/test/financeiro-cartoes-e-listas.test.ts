import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Visão geral do Financeiro (14/12/2026): cartões e listas leem a mesma régua.
 * - Parcela: saldo líquido (pending/partial, menos o recebido; perdoada fora) no cartão e na lista.
 * - Marca: projects.brand explícito precede o tipo no filtro, nos cartões e nos rótulos.
 * - Virada do mês: vencidos de meses anteriores têm lista própria e somam no "Atrasado".
 * - Previsão (plano sem cobrança) fora de "A receber"; "Próximo mês" = lançado + previsto deduplicado.
 */

const tela = readFileSync(resolve(__dirname, "../pages/AdminFinanceiro.tsx"), "utf8");
const trecho = (de: string, ate: string) => {
  const i = tela.indexOf(de);
  expect(i, `trecho "${de}"`).toBeGreaterThan(-1);
  return tela.slice(i, tela.indexOf(ate, i));
};

describe("Financeiro: cartões e listas na mesma régua", () => {
  it("parcela em aberto usa o saldo líquido no cartão e na lista", () => {
    expect(trecho("const somaSaldoParcelas", ";")).toContain("saldoLiquidoDaParcela(i)");
    expect(trecho("const indivPendingAll", ";")).toContain("somaSaldoParcelas");
    expect(trecho("const indivOverdue", ";")).toContain("somaSaldoParcelas");
    expect(trecho("const itensDasParcelas", "const indivPendingItems")).toContain("saldoLiquidoDaParcela(i) > 0");
    expect(tela).not.toMatch(/i\.status === "pending" && isThisMonth\(i\.due_date\)\)\s*\.reduce\(\(s: number, i: any\) => s \+ Number\(i\.amount\)/);
  });

  it("marca explícita precede o tipo (filtro e rótulo)", () => {
    expect(tela).toContain("projetoNaMarca(pp.project, brandFilter)");
    expect(tela).not.toContain("matchesBrandFilter(pp.project?.project_type");
    expect(tela).not.toContain("getProjectBrand(pp.project?.project_type)");
    expect(tela).toContain("marcaDoProjeto(pp.project)");
  });

  it("vencidos de meses anteriores não somem na virada e entram no Atrasado", () => {
    expect(tela).toContain("const vencidosAntesItems");
    expect(tela).toContain("data-vencidos-antes");
    expect(trecho("const overdueTotal", ";")).toContain("ateOMesEscolhido");
    expect(trecho("const indivOverdue", ";")).toContain("ateOMesEscolhido");
  });

  it("previsão fica fora de A receber e é deduplicada pela regra única", () => {
    expect(trecho("const pendingTotal", ";")).not.toContain("extraPending");
    expect(trecho("const allPending: any[]", ";")).not.toContain("extraItems");
    expect(tela).toContain("previsoesDoCiclo({ cliente: c, extras: extrasDosClientes, titulos: titulosDasCobrancas, hoje: hojeKey })");
    expect(tela).toContain("data-previsto-sem-cobranca");
  });

  it("próximo mês soma o lançado e a previsão, não o plan_value de todos", () => {
    expect(trecho("const nextMonthRecurring", ";")).toContain("nextMonthLancado + nextMonthPrevisto");
    expect(tela).not.toContain("const nextMonthRecurring = expectedMonthlyRevenue");
  });

  it("perdoado tem selo próprio e não é pago", () => {
    expect(tela).toContain('if (status === "forgiven") return <StatusPill tone="neutral">Perdoado</StatusPill>;');
  });
});

it("retomar o serviço não cria pagamentos, títulos ou avisos", () => {
  const ficha = readFileSync(resolve(__dirname, "../components/admin/EditClientDrawer.tsx"), "utf8");
  const retorno = ficha.split("const retornarCliente =")[1].split("const travarCliente =")[0];
  expect(retorno).toContain('plan_status: "active"');
  expect(retorno).not.toMatch(/insert\(|paid_amount|notifyUser|from\("billing"\)/);
});

it("fluxo de caixa e CRM filtram a parcela pelo mesmo saldo líquido", () => {
  const fluxo = readFileSync(resolve(__dirname, "../components/finance/CashFlow.tsx"), "utf8");
  const crm = readFileSync(resolve(__dirname, "../pages/Clients.tsx"), "utf8");
  expect(fluxo).toContain("pendReceita += saldoLiquidoDaParcela(i)");
  expect(fluxo).toContain("saldoLiquidoDaParcela(i) > 0");
  expect(crm).toContain("installmentRemaining = saldoLiquidoDaParcela");
});
