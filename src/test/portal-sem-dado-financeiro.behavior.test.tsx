import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/**
 * Financeiro do portal (16/12/2026): falha de leitura ou valor ausente aparece como "sem dado"; saldo 0 real
 * continua "R$ 0,00 · Sem saldo"; indicadores numéricos (barra, minigráfico, %) somem quando falta o dado.
 * Nada é gravado só por abrir a tela.
 */

type Resposta = { data?: unknown; error?: unknown };

const estado = vi.hoisted(() => ({
  respostas: {} as Record<string, Resposta>,
  escritas: [] as string[],
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "cliente" }, profile: { role: "client" }, loading: false }) }));
vi.mock("@/hooks/useClientIdentity", () => ({
  useClientIdentity: () => ({ clientId: "client", profile: { company_name: "Cliente sintético", services_config: { traffic: true } }, isImpersonating: false }),
}));
vi.mock("@/lib/notifyHelpers", () => ({ notifyAdmin: vi.fn(), notifyUser: vi.fn() }));
vi.mock("@/components/financeiro/ConsultaCompetencias", () => ({ default: () => null }));
vi.mock("@/integrations/supabase/client", () => {
  const consulta = (tabela: string) => {
    let op = "select";
    const responder = () => {
      const chave = `${tabela}.${op}`;
      if (op !== "select") estado.escritas.push(chave);
      const r = estado.respostas[chave] || {};
      return Promise.resolve({ data: r.error ? null : r.data ?? [], error: r.error ?? null });
    };
    const q: Record<string, unknown> = {
      select: () => q,
      eq: () => q,
      order: () => q,
      update: () => { op = "update"; return q; },
      then: (ok: (r: unknown) => unknown, erro?: (e: unknown) => unknown) => responder().then(ok, erro),
    };
    return q;
  };
  return { supabase: { from: (t: string) => consulta(t) } };
});

import ClientFinanceiro from "@/pages/ClientFinanceiro";

function abrir() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, refetchInterval: false } } });
  render(<QueryClientProvider client={qc}><MemoryRouter><ClientFinanceiro /></MemoryRouter></QueryClientProvider>);
}

const textoDaTela = () => document.body.textContent || "";

beforeEach(() => {
  estado.respostas = {};
  estado.escritas = [];
});
afterEach(() => {
  cleanup();
  // Node 26 expõe um localStorage global vazio que encobre o do jsdom; a limpeza não pode derrubar o teste.
  window.localStorage?.clear?.();
});

describe("Carteiras de Ads", () => {
  it("saldo ausente: 'sem dado', sem barra e sem 'Sem saldo'", async () => {
    estado.respostas["ads_wallet.select"] = { data: [{ id: "w1", platform: "meta", balance: null }] };
    abrir();
    await screen.findByText("Meta Ads");
    expect(textoDaTela()).toContain("sem dado");
    expect(textoDaTela()).not.toContain("Sem saldo");
    expect(textoDaTela()).not.toMatch(/R\$\s0,00/);
    expect(screen.queryByRole("progressbar", { name: /Saldo de/ })).toBeNull();
  });

  it("saldo zero real: continua R$ 0,00 e 'Sem saldo'", async () => {
    estado.respostas["ads_wallet.select"] = { data: [{ id: "w1", platform: "meta", balance: 0 }] };
    abrir();
    expect(await screen.findByText("Sem saldo")).toBeInTheDocument();
    expect(textoDaTela()).toMatch(/R\$\s0,00/);
    expect(screen.getByRole("progressbar", { name: /Saldo de/ })).toBeInTheDocument();
  });

  it("saldo válido: mesma faixa de antes", async () => {
    estado.respostas["ads_wallet.select"] = { data: [{ id: "w1", platform: "google", balance: 750 }] };
    abrir();
    expect(await screen.findByText("Saldo OK")).toBeInTheDocument();
    expect(textoDaTela()).toMatch(/R\$\s750,00/);
  });

  it("leitura das carteiras falhou: seção mostra 'sem dado' em vez de sumir", async () => {
    estado.respostas["ads_wallet.select"] = { error: { message: "rede" } };
    abrir();
    expect(await screen.findByText("Saldo de anúncios")).toBeInTheDocument();
    expect(document.querySelector('[data-sem-dado="carteiras"]')?.textContent).toBe("sem dado");
  });
});

describe("Cobranças", () => {
  it("leitura falhou: Plano e Pagamentos dizem 'sem dado', não 'nenhum'", async () => {
    estado.respostas["billing.select"] = { error: { message: "rede" } };
    abrir();
    expect(await screen.findByText("Não consegui carregar parte do seu financeiro.")).toBeInTheDocument();
    expect(screen.queryByText("Nenhum plano encontrado")).toBeNull();
    expect(screen.queryByText("Nenhum pagamento registrado.")).toBeNull();
    expect(document.querySelector('[data-sem-dado="pagamentos"]')?.textContent).toBe("sem dado");
  });

  it("vazio de verdade continua 'Nenhum'", async () => {
    abrir();
    expect(await screen.findByText("Nenhum pagamento registrado.")).toBeInTheDocument();
    expect(screen.getByText("Nenhum plano encontrado")).toBeInTheDocument();
  });

  it("valor ausente na cobrança e no plano: 'sem dado', nunca R$ NaN", async () => {
    estado.respostas["billing.select"] = {
      data: [
        { id: "b1", type: "plan_renewal", description: "Plano", amount: null, status: "pending", due_date: "2027-01-10" },
        { id: "b2", type: "extra_service", description: "Extra", amount: 300, status: "paid", paid_amount: null, due_date: "2026-11-10" },
        { id: "b3", type: "extra_service", description: "Parcial", amount: 400, status: "partial", paid_amount: null, due_date: "2026-10-10" },
      ],
    };
    abrir();
    await screen.findByText("Pagamentos");
    expect(textoDaTela()).not.toContain("NaN");
    expect(textoDaTela()).toContain("sem dado");
    // Paga sem paid_amount continua mostrando o valor cheio (dado válido, cálculo de antes).
    expect(textoDaTela()).toMatch(/R\$\s300,00/);
    // O minigráfico some: uma das últimas cobranças não tem valor.
    expect(document.querySelector('[data-ds-chart="bars"]')).toBeNull();
  });

  it("todas as cobranças com valor: minigráfico continua", async () => {
    estado.respostas["billing.select"] = {
      data: [
        { id: "b1", type: "extra_service", amount: 100, status: "pending", due_date: "2027-01-10" },
        { id: "b2", type: "extra_service", amount: 0, status: "paid", due_date: "2026-12-10" },
        { id: "b3", type: "extra_service", amount: 300, status: "paid", due_date: "2026-11-10" },
      ],
    };
    abrir();
    await screen.findByText("Pagamentos");
    expect(document.querySelector("[data-proxima-cobranca]")?.textContent).toMatch(/R\$\s100/);
    expect(document.querySelector('[data-ds-chart="bars"]')).not.toBeNull();
    expect(textoDaTela()).not.toContain("sem dado");
  });
});

describe("Projetos avulsos", () => {
  it("total ausente: valor, % e barra somem; nada de 'R$ NaN' ou '0% pago'", async () => {
    estado.respostas["project_payments.select"] = {
      data: [{ id: "pp1", total_value: null, project: { name: "Site", project_type: "site" }, installments: [{ id: "i1", installment_number: 1, status: "paid", amount: 500, due_date: "2026-10-10" }] }],
    };
    abrir();
    await screen.findByText("Projetos avulsos");
    expect(textoDaTela()).not.toContain("NaN");
    expect(textoDaTela()).not.toContain("% pago");
    expect(textoDaTela()).toContain("sem dado");
  });

  it("dado válido: mesmo pago, restante e percentual de antes", async () => {
    estado.respostas["project_payments.select"] = {
      data: [{
        id: "pp1", total_value: 1000, project: { name: "Site", project_type: "site" },
        installments: [
          { id: "i1", installment_number: 0, status: "paid", amount: 500, due_date: "2026-10-10" },
          { id: "i2", installment_number: 1, status: "partial", amount: 500, paid_amount: 100, due_date: "2026-11-10" },
        ],
      }],
    };
    abrir();
    await screen.findByText("Projetos avulsos");
    expect(textoDaTela()).toMatch(/R\$\s600,00 pago/);
    expect(textoDaTela()).toMatch(/R\$\s400,00 restante/);
    expect(textoDaTela()).toContain("60% pago");
  });
});

describe("Recargas", () => {
  it("recargas não carregaram: não afirma 'Nenhuma recarga pendente'", async () => {
    estado.respostas["recharge_requests.select"] = { error: { message: "rede" } };
    estado.respostas["ads_wallet.select"] = { data: [{ id: "w1", platform: "meta", balance: 900 }] };
    abrir();
    await screen.findByText("Saldo de anúncios");
    expect(screen.queryByText("Nenhuma recarga pendente")).toBeNull();
  });

  it("abrir a tela não grava nada", async () => {
    estado.respostas["ads_wallet.select"] = { data: [{ id: "w1", platform: "meta", balance: null }] };
    abrir();
    await screen.findByText("Saldo de anúncios");
    expect(estado.escritas).toEqual([]);
  });
});
