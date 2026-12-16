import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";

/**
 * Portal do cliente (16/12/2026), telas além do Financeiro: Relatórios (minigráfico e números), Início
 * (contagens, média de progresso, atraso) e a aba Pagamentos do projeto. Falha ou ausência → "sem dado";
 * zero real continua zero; com dado válido, os mesmos números de antes.
 */

const estado = vi.hoisted(() => ({
  relatorios: [] as unknown[],
  painel: {} as Record<string, unknown>,
  semDado: { pendentes: false, entregues: false, etapas: false, publicacoes: false } as Record<string, boolean> | undefined,
  plano: { data: undefined as unknown, isLoading: false, isError: false },
  parcelas: { data: undefined as unknown, isLoading: false, isError: false },
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "c1" }, profile: { id: "c1", role: "client" }, loading: false }) }));
vi.mock("@/hooks/useClientIdentity", () => ({ useClientIdentity: () => ({ clientId: "c1", isImpersonating: false, profile: {} }) }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/lib/notifyHelpers", () => ({ notifyAdmin: vi.fn() }));
vi.mock("@/components/reports/ClientLiveCampaigns", () => ({ default: () => null }));
vi.mock("@/components/dia-prioritario/CartaoDoDiaPrioritario", () => ({ default: () => null }));
vi.mock("@/components/shared/ProjectJournal", () => ({ default: () => null }));
vi.mock("@/integrations/supabase/client", () => {
  const q: Record<string, unknown> = {
    select: () => q,
    eq: () => q,
    order: () => q,
    maybeSingle: () => Promise.resolve({ data: null, error: null }),
    then: (ok: (r: unknown) => unknown) => Promise.resolve({ data: estado.relatorios, error: null }).then(ok),
  };
  return { supabase: { from: () => q, functions: { invoke: () => Promise.resolve({ data: null, error: null }) } } };
});
vi.mock("@/hooks/usePayments", () => ({
  useProjectPayments: () => estado.plano,
  usePaymentInstallments: () => estado.parcelas,
}));
vi.mock("@/components/client/dashboardHelpers", async () => {
  const real = await vi.importActual<Record<string, unknown>>("@/components/client/dashboardHelpers");
  return {
    ...real,
    useClientDashboardData: () => ({
      loadingProjects: false,
      loadingDetails: false,
      errorProjects: false,
      refetchProjects: vi.fn(),
      errorAprovacoes: false,
      refetchAprovacoes: vi.fn(),
      semDado: estado.semDado,
      data: estado.painel,
    }),
  };
});

import ClientReports from "@/pages/ClientReports";
import ClientJourneyDashboard from "@/components/client/ClientJourneyDashboard";
import TabPayments from "@/components/client/tabs/TabPayments";

function montar(elemento: ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>{elemento}</MemoryRouter>
    </QueryClientProvider>,
  );
}
const textoDaTela = () => document.body.textContent || "";

const painelBase = () => ({
  projects: [],
  activeProjects: [],
  doneProjects: [],
  milestones: [],
  completedMilestonesCount: 0,
  totalMilestones: 0,
  pendingFiles: [],
  deliveredFiles: [],
  approvedFiles: 0,
  totalFiles: 0,
  contentPublications: [],
  latestReport: null,
  clientProfile: { plan_status: "active", services_config: { pulse_history: [{ date: new Date().toISOString(), score: 5 }] } },
  clientPendingBilling: [],
});

beforeEach(() => {
  Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: 1280 });
  estado.relatorios = [];
  estado.painel = painelBase();
  estado.semDado = { pendentes: false, entregues: false, etapas: false, publicacoes: false };
  estado.plano = { data: undefined, isLoading: false, isError: false };
  estado.parcelas = { data: undefined, isLoading: false, isError: false };
});
afterEach(() => {
  cleanup();
  window.localStorage?.clear?.();
});

describe("Relatórios: minigráfico e números", () => {
  const relatorio = (chart_data: unknown, metrics: Record<string, unknown> = {}) => ({
    id: "r1", title: "Relatório de novembro", status: "published", period_start: "2026-11-01", period_end: "2026-11-30",
    created_at: "2026-12-01T12:00:00Z", metrics, chart_data, images: [],
  });

  it("ponto ausente na série: o minigráfico some (não desenha queda a zero)", async () => {
    estado.relatorios = [relatorio([{ label: "s1", alcance: 100 }, { label: "s2", alcance: null }, { label: "s3", alcance: 300 }])];
    montar(<ClientReports />);
    await screen.findByText("Relatório de novembro");
    expect(document.querySelector('[data-ds-chart="sparkline"]')).toBeNull();
  });

  it("série completa (com zero real): o minigráfico continua", async () => {
    estado.relatorios = [relatorio([{ label: "s1", alcance: 100 }, { label: "s2", alcance: 0 }, { label: "s3", alcance: "300" }])];
    montar(<ClientReports />);
    await screen.findByText("Relatório de novembro");
    expect(document.querySelector('[data-ds-chart="sparkline"]')).not.toBeNull();
  });

  it("métrica gravada vazia aparece 'sem dado'; válidas no formato de antes", async () => {
    estado.relatorios = [relatorio([], { reach: 12500, ctr: null, ad_spend: 1500 })];
    montar(<ClientReports />);
    await screen.findByText("Relatório de novembro");
    expect(textoDaTela()).toContain("12.5K");
    expect(textoDaTela()).toContain("R$1.500");
    expect(textoDaTela()).toContain("sem dado");
    expect(textoDaTela()).not.toMatch(/null|NaN/);
  });
});

describe("Início do portal", () => {
  it("aprovações não lidas: 'sem dado', nunca '0' nem 'Tudo em dia'", async () => {
    estado.semDado = { pendentes: true, entregues: true, etapas: false, publicacoes: false };
    montar(<ClientJourneyDashboard clientId="c1" clientName="Marina" onSelectProject={() => {}} />);
    await screen.findByText("Aprovações pendentes");
    expect(screen.queryByText("Tudo em dia: nada esperando você")).toBeNull();
    expect(screen.queryByText("Nenhuma entrega liberada ainda.")).toBeNull();
    expect(textoDaTela()).toContain("sem dado");
  });

  it("nada pendente de verdade continua 'Tudo em dia' (zero real)", async () => {
    montar(<ClientJourneyDashboard clientId="c1" clientName="Marina" onSelectProject={() => {}} />);
    expect(await screen.findByText("Tudo em dia: nada esperando você")).toBeInTheDocument();
    expect(screen.getByText("Nenhuma entrega liberada ainda.")).toBeInTheDocument();
  });

  it("mocks antigos sem `semDado` continuam funcionando", async () => {
    estado.semDado = undefined;
    montar(<ClientJourneyDashboard clientId="c1" clientName="Marina" onSelectProject={() => {}} />);
    expect(await screen.findByText("Tudo em dia: nada esperando você")).toBeInTheDocument();
  });

  it("publicações não lidas: Programados / No mês / No total dizem 'sem dado'", async () => {
    estado.semDado = { pendentes: false, entregues: false, etapas: false, publicacoes: true };
    const frente = { id: "p1", name: "Social", project_type: "social_media", status: "active", progress: 40 };
    estado.painel = { ...painelBase(), projects: [frente], activeProjects: [frente] };
    montar(<ClientJourneyDashboard clientId="c1" clientName="Marina" onSelectProject={() => {}} />);
    const grupo = await screen.findByRole("group", { name: "Conteúdos do ciclo" });
    expect((grupo.textContent || "").match(/sem dado/g)).toHaveLength(3);
  });

  it("cobrança vencida sem valor: 'Pagamento em atraso: sem dado'; com valor, soma de antes", async () => {
    estado.painel = { ...painelBase(), clientPendingBilling: [{ id: "b1", amount: null, due_date: "2026-01-10", status: "pending" }, { id: "b2", amount: 200, due_date: "2026-01-11", status: "pending" }] };
    montar(<ClientJourneyDashboard clientId="c1" clientName="Marina" onSelectProject={() => {}} />);
    expect(await screen.findByText(/Pagamento em atraso: sem dado/)).toBeInTheDocument();
    cleanup();
    estado.painel = { ...painelBase(), clientPendingBilling: [{ id: "b1", amount: 100, due_date: "2026-01-10", status: "pending" }, { id: "b2", amount: 200, due_date: "2026-01-11", status: "pending" }] };
    montar(<ClientJourneyDashboard clientId="c1" clientName="Marina" onSelectProject={() => {}} />);
    expect(await screen.findByText(/Pagamento em atraso: R\$\s300,00/)).toBeInTheDocument();
  });

  it("projeto com prazo sem progresso: 'progresso: sem dado' e a média ignora o ausente", async () => {
    const semProgresso = { id: "p1", name: "Site novo", project_type: "site", status: "active", progress: null };
    const comProgresso = { id: "p2", name: "Landing", project_type: "landing_page", status: "active", progress: 60 };
    estado.painel = { ...painelBase(), projects: [semProgresso, comProgresso], activeProjects: [semProgresso, comProgresso] };
    montar(<ClientJourneyDashboard clientId="c1" clientName="Marina" onSelectProject={() => {}} />);
    fireEvent.click(await screen.findByRole("tab", { name: /Frentes e projetos/ }));
    expect(await screen.findByText(/progresso: sem dado/)).toBeInTheDocument();
    // Média só do que tem progresso: 60%, não 30%.
    expect(screen.getAllByRole("img", { name: "60% concluído" }).length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByRole("img", { name: "30% concluído" })).toBeNull();
    expect(screen.queryByRole("img", { name: "0% concluído" })).toBeNull();
  });
});

describe("Aba Pagamentos do projeto", () => {
  const plano = { id: "pg1", total_value: 1000, entry_percentage: 50, entry_amount: 500, installments_count: 1, notes: null };

  it("plano não lido: 'sem dado', não 'Nenhum plano de pagamento configurado'", () => {
    estado.plano = { data: undefined, isLoading: false, isError: true };
    montar(<TabPayments projectId="p1" clientId="c1" projectName="Site" />);
    expect(screen.queryByText("Nenhum plano de pagamento configurado.")).toBeNull();
    expect(document.querySelector('[data-sem-dado="plano-de-pagamento"]')?.textContent).toBe("sem dado");
  });

  it("parcelas não lidas: Pago e Falta 'sem dado' (antes R$ 0,00 pago / tudo faltando)", () => {
    estado.plano = { data: plano, isLoading: false, isError: false };
    estado.parcelas = { data: undefined, isLoading: false, isError: true };
    montar(<TabPayments projectId="p1" clientId="c1" projectName="Site" />);
    expect(textoDaTela()).toMatch(/R\$\s1\.000,00/);
    expect(textoDaTela()).not.toMatch(/R\$\s0,00/);
    expect(document.querySelector('[data-sem-dado="parcelas"]')?.textContent).toBe("sem dado");
    expect(screen.queryByRole("progressbar")).toBeNull();
  });

  it("dado válido: mesmo pago, falta e percentual de antes", () => {
    estado.plano = { data: plano, isLoading: false, isError: false };
    estado.parcelas = {
      data: [
        { id: "i1", installment_number: 0, description: "Entrada", amount: 500, paid_amount: 500, status: "paid", due_date: "2026-10-10" },
        { id: "i2", installment_number: 1, description: "Parcela 1", amount: 500, paid_amount: 100, status: "partial", due_date: "2026-11-10" },
      ],
      isLoading: false,
      isError: false,
    };
    montar(<TabPayments projectId="p1" clientId="c1" projectName="Site" />);
    expect(textoDaTela()).toMatch(/R\$\s600,00/);
    expect(textoDaTela()).toMatch(/R\$\s400,00/);
    expect(textoDaTela()).toContain("60% do total");
    expect(textoDaTela()).not.toContain("sem dado");
  });

  it("total ausente: sem 'R$ NaN', sem barra", () => {
    estado.plano = { data: { ...plano, total_value: null }, isLoading: false, isError: false };
    estado.parcelas = { data: [], isLoading: false, isError: false };
    montar(<TabPayments projectId="p1" clientId="c1" projectName="Site" />);
    expect(textoDaTela()).not.toContain("NaN");
    expect(textoDaTela()).toContain("sem dado");
    expect(screen.queryByRole("progressbar")).toBeNull();
  });
});
