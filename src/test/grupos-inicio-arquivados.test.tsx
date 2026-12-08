import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeAll, describe, expect, it, vi } from "vitest";

/** INF-26: o Início esconde os arquivados por padrão; o filtro "Arquivados" mostra e desarquiva. Projetos de sistema nunca aparecem. */

const m = vi.hoisted(() => ({ chamadas: [] as any[], arquivado: true }));

vi.mock("@/lib/mesa/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/mesa/api")>()),
  chamarFuncao: async (_f: string, c: any) => {
    m.chamadas.push(c);
    if (c.acao === "projetos_listar") {
      const base = (id: string, nome: string, status: string) => ({ id, nome, client_id: null, status, versao: 1, nos: 1, updated_at: "2026-12-08T10:00:00Z" });
      if (c.arquivados === true) return { projetos: m.arquivado ? [base("arq1", "Funil antigo", "arquivado"), base("sis", "[sistema] Grupos do Laboratório e dos Funis (não apagar)", "arquivado")] : [] };
      return { projetos: [base("at1", "Funil ativo", "ativo"), base("vaza", "Veio arquivado do servidor", "arquivado")] };
    }
    if (c.acao === "projeto_arquivar") { m.arquivado = c.arquivar === false ? false : true; return { projeto: {} }; }
    if (c.acao === "creditos") return { disponivel: true, saldo_usd: 3, ativa: true, pode_carregar: true, movimentos: [] };
    return {};
  },
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ profile: { role: "admin" }, user: { id: "u1" } }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => {
  const cadeia = (): any => new Proxy(function () {}, { get: (_t, k) => (k === "then" ? (ok: (v: unknown) => void) => ok({ data: [], error: null }) : cadeia()), apply: () => cadeia() });
  return { supabase: { from: () => cadeia(), rpc: () => cadeia(), functions: { invoke: vi.fn() }, storage: { from: () => ({}) } } };
});

import InicioDoLab from "@/features/lab-canvas/telas/InicioDoLab";

beforeAll(() => { (globalThis as any).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }; });

describe("Início: arquivados", () => {
  it("esconde arquivados por padrão, lista no filtro e desarquiva", async () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <InicioDoLab clientes={[]} onAbrirProjeto={() => {}} onClassico={() => {}} />
      </QueryClientProvider>,
    );
    expect(await screen.findByText("Funil ativo")).toBeInTheDocument();
    expect(screen.queryByText("Veio arquivado do servidor")).toBeNull();
    expect(m.chamadas.some((c) => c.acao === "projetos_listar" && c.arquivados === true)).toBe(false);
    fireEvent.click(document.querySelector("[data-filtro-arquivados]") as HTMLElement);
    expect(await screen.findByText("Funil antigo")).toBeInTheDocument();
    expect(screen.queryByText(/\[sistema\]/)).toBeNull();
    expect(screen.queryByText("Funil ativo")).toBeNull();
    fireEvent.click(document.querySelector('[data-desarquivar="arq1"]') as HTMLElement);
    await waitFor(() => expect(m.chamadas.find((c) => c.acao === "projeto_arquivar")).toEqual({ acao: "projeto_arquivar", projeto_id: "arq1", arquivar: false }));
    expect(await screen.findByText("Nenhum projeto arquivado.")).toBeInTheDocument();
  });
});
