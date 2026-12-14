import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Tela dos ciclos (14/12/2026): o admin vê grupos, faixas, previsão e perdoa com confirmação explícita; o
 * portal mostra a mesma separação sem dado interno (sem botão, autor ou motivo; perdoado = "Dispensado").
 * Dados fictícios.
 */

const estado = vi.hoisted(() => ({ perdoar: vi.fn(), success: vi.fn(), error: vi.fn() }));

vi.mock("sonner", () => ({ toast: { success: estado.success, error: estado.error, warning: vi.fn(), info: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn(), from: vi.fn() } }));
vi.mock("@/lib/financeiro/perdaoDoTitulo", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/financeiro/perdaoDoTitulo")>();
  return { ...real, perdoarTitulo: estado.perdoar };
});

import CiclosDoCliente from "@/components/financeiro/CiclosDoCliente";
import type { ClienteBruto, CobrancaBruta, PlanoDePagamentoBruto } from "@/lib/financeiro/ciclosDoCliente";

const HOJE = "2026-12-14";
const cliente: ClienteBruto = { id: "c1", plan_status: "active", plan_value: 1000, plan_name: "Pro", plan_renewal_date: "2026-12-10", client_type: "hybrid" };
const cobrancas: CobrancaBruta[] = [
  { id: "r_nov", client_id: "c1", type: "renewal", status: "pending", amount: 1000, due_date: "2026-11-10", description: "Renovação · Pro nov" },
  { id: "r_dec", client_id: "c1", type: "renewal", status: "pending", amount: 1000, due_date: "2026-12-10", description: "Renovação · Pro dez" },
  { id: "x1_dec", client_id: "c1", type: "extra", status: "pending", amount: 200, due_date: "2026-12-20", extra_id: "X1", competencia: "2026-12-01", description: "Suporte · 12/2026" },
  { id: "velha", client_id: "c1", type: "one_off", status: "forgiven", perdao_id: "pd9", amount: 300, due_date: "2026-09-01", description: "Avulso antigo" },
];
const planos: PlanoDePagamentoBruto[] = [
  { id: "P1", client_id: "c1", project_id: "pr1", project: { name: "Site", project_type: "site", brand: "aceleriq" }, installments: [
    { id: "i1", installment_number: 1, amount: 400, paid_amount: 100, status: "partial", due_date: "2026-11-25", description: "Parcela 1/2" },
  ] },
];

beforeEach(() => {
  estado.perdoar.mockReset();
  estado.success.mockReset();
  estado.error.mockReset();
});
afterEach(() => cleanup());

describe("Ciclos no admin", () => {
  it("mostra grupos, total para ficar em dia (sem previsão) e a previsão separada", () => {
    render(<CiclosDoCliente modo="admin" cliente={cliente} cobrancas={cobrancas} planos={planos} hoje={HOJE} podePerdoar />);
    for (const grupo of ["mensalidade", "adicional", "avulso"]) {
      expect(document.querySelector(`[data-grupo="${grupo}"]`)).not.toBeNull();
    }
    expect(document.querySelector('[data-servico="plano"]')?.textContent).toMatch(/Pro/);
    expect(document.querySelector('[data-servico="extra:X1"]')?.textContent).toMatch(/Suporte/);
    expect(document.querySelector('[data-servico="projeto:pr1"]')?.textContent).toMatch(/Site/);
    // 1000 (nov) + 1000 (dez, venceu dia 10) + 300 (parcela parcial líquida)
    expect(document.querySelector('[data-total="Para ficar em dia"]')?.textContent).toMatch(/2\.300,00/);
    expect(document.querySelector('[data-total="Este mês"]')?.textContent).toMatch(/200,00/);
    const previsao = document.querySelector('[data-faixa="previsao"]') as HTMLElement;
    expect(within(previsao).getByText("Pro")).toBeInTheDocument();
    expect(within(previsao).getAllByText("Previsto").length).toBeGreaterThan(0);
    // Perdoada fica no histórico como Perdoado (admin), fora dos vencidos.
    const vencidos = document.querySelector('[data-faixa="vencido"]') as HTMLElement;
    expect(within(vencidos).queryByText("Avulso antigo")).toBeNull();
  });

  it("perdão exige marcar o título, digitar PERDOAR e envia o saldo líquido confirmado", async () => {
    estado.perdoar.mockResolvedValue({ id: "pd1", repetido: false, saldoPerdoado: 300 });
    const onPerdoado = vi.fn();
    render(<CiclosDoCliente modo="admin" cliente={cliente} cobrancas={cobrancas} planos={planos} hoje={HOJE} podePerdoar onPerdoado={onPerdoado} />);
    const vencidos = document.querySelector('[data-faixa="vencido"]') as HTMLElement;
    fireEvent.click(within(vencidos).getByRole("button", { name: /Perdoar saldo de Site · Parcela 1\/2/ }));
    const dialogo = await screen.findByRole("dialog");
    expect(within(dialogo).getByText(/Saldo a perdoar: R\$\s?300,00/)).toBeInTheDocument();
    const confirmar = within(dialogo).getByRole("button", { name: /Perdoar R\$/ });
    expect(confirmar).toBeDisabled();
    fireEvent.change(within(dialogo).getByLabelText(/Digite PERDOAR/), { target: { value: "PERDOAR" } });
    expect(confirmar).toBeDisabled();
    fireEvent.click(within(dialogo).getByRole("checkbox"));
    expect(confirmar).not.toBeDisabled();
    fireEvent.click(confirmar);
    await waitFor(() => expect(estado.perdoar).toHaveBeenCalledTimes(1));
    const pedido = estado.perdoar.mock.calls[0][0];
    expect(pedido).toMatchObject({ origem: "parcela", tituloId: "i1", saldoConfirmado: 300, confirmacao: "PERDOAR" });
    expect(typeof pedido.chave).toBe("string");
    await waitFor(() => expect(onPerdoado).toHaveBeenCalled());
    expect(String(estado.success.mock.calls[0][0])).toMatch(/Nada foi marcado como pago/);
  });

  it("sem permissão (visualizando como cliente) não há botão de perdão", () => {
    render(<CiclosDoCliente modo="admin" cliente={cliente} cobrancas={cobrancas} planos={planos} hoje={HOJE} podePerdoar={false} />);
    expect(screen.queryByRole("button", { name: /Perdoar saldo/ })).toBeNull();
  });
});

describe("Ciclos no portal do cliente", () => {
  it("mesma separação, sem perdão, sem dado interno e com Dispensado", () => {
    render(
      <CiclosDoCliente
        modo="cliente"
        cliente={cliente}
        cobrancas={cobrancas}
        planos={planos}
        hoje={HOJE}
        podePerdoar
        perdoes={[{ id: "pd9", client_id: "c1", origem: "cobranca", titulo_id: "velha", descricao: "Avulso antigo", competencia: "2026-09-01", vencimento: "2026-09-01", valor_do_titulo: 300, recebido_antes: 0, saldo_perdoado: 300, motivo: "Motivo interno secreto", perdoado_por: "adm", perdoado_em: "2026-12-01T12:00:00Z", desfeito_em: null }]}
        nomesDosAutores={{ adm: "Pessoa Admin" }}
      />,
    );
    expect(document.querySelector('[data-ciclos-do-cliente="cliente"]')).not.toBeNull();
    expect(document.querySelector('[data-grupo="mensalidade"]')).not.toBeNull();
    expect(screen.queryByRole("button", { name: /Perdoar/ })).toBeNull();
    expect(screen.queryByText(/Motivo interno secreto/)).toBeNull();
    expect(screen.queryByText(/Pessoa Admin/)).toBeNull();
    expect(screen.queryByText("Perdoado")).toBeNull();
    expect(screen.queryByText("Perdões registrados")).toBeNull();
    expect(screen.getAllByText("Dispensado").length).toBeGreaterThan(0);
  });
});
