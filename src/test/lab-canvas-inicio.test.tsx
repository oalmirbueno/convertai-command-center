import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeAll, describe, expect, it, vi } from "vitest";

/** INF-24 (07/12/2026): Início novo, intake estilo Typeform e o mapa aberto no editor novo. */

const m = vi.hoisted(() => ({ chamar: vi.fn(), criado: null as any }));

vi.mock("@/lib/mesa/api", async (orig) => ({ ...(await orig<typeof import("@/lib/mesa/api")>()), chamarFuncao: m.chamar }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ profile: { role: "admin" }, user: { id: "u1" } }) }));
vi.mock("@/hooks/useSupabaseData", () => ({ useClients: () => ({ data: [{ id: "11111111-1111-4111-8111-111111111111", company_name: "Acerbi" }], isLoading: false }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock("@/components/laboratorio/estudio-livre/EstudioLivre", () => ({ default: () => <div /> }));
vi.mock("@/integrations/supabase/client", () => {
  const cadeia = (): any => {
    const c: any = new Proxy(function () {}, { get: (_t, k) => (k === "then" ? (ok: (v: unknown) => void) => ok({ data: [], error: null }) : c), apply: () => c });
    return c;
  };
  return { supabase: { from: () => cadeia(), rpc: () => cadeia(), functions: { invoke: vi.fn() }, storage: { from: () => ({}) } } };
});

import Laboratorio from "@/pages/Laboratorio";

beforeAll(() => {
  (globalThis as any).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  if (!(Element.prototype as any).scrollIntoView) (Element.prototype as any).scrollIntoView = () => {};
});

const ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

m.chamar.mockImplementation(async (f: string, corpo: any) => {
  if (f !== "laboratorio") return {};
  switch (corpo.acao) {
    case "projetos_listar": return { projetos: [] };
    case "creditos": return { disponivel: true, saldo_usd: 3, ativa: true, pode_carregar: true, movimentos: [] };
    case "projeto_criar":
      m.criado = { id: ID, nome: corpo.nome, client_id: corpo.client_id, contexto: corpo.contexto || "", canvas: corpo.canvas, versao: 1, status: "ativo", updated_at: "2026-12-07T19:00:00Z" };
      return { projeto: m.criado };
    case "projeto_ler": return { projeto: m.criado, execucoes: {} };
    default: return {};
  }
});

function Endereco() { const l = useLocation(); return <span data-testid="endereco">{l.search}</span>; }

describe("Laboratório: Início novo e mapa", () => {
  it("atalho → intake (uma pergunta por tela) → Aceleriq + produto → modelo → monta o canvas e abre o mapa", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/laboratorio"]}>
          <Routes><Route path="/laboratorio" element={<><Laboratorio /><Endereco /></>} /></Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByText("O que vamos criar hoje?")).toBeInTheDocument();
    fireEvent.click(document.querySelector('[data-atalho-novo="tripwire"]') as HTMLElement);
    expect(await screen.findByText("De quem é o produto?")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Aceleriq"));
    expect(await screen.findByText("Qual produto da Aceleriq?")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Tráfego pago (Pulso, Ritmo e Potência)"));
    expect(document.querySelector("[data-previa-da-oferta]")!.textContent).toContain("R$ 1.497/mês");
    fireEvent.click(document.querySelector("[data-seguir]") as HTMLElement);
    expect(await screen.findByText("Qual funil?")).toBeInTheDocument();
    fireEvent.click(document.querySelector('[data-intake] [data-modelo="tripwire"]') as HTMLElement);
    expect(await screen.findByText("Por onde entra o tráfego?")).toBeInTheDocument();
    fireEvent.click(document.querySelector("[data-seguir]") as HTMLElement);
    fireEvent.click(document.querySelector("[data-seguir]") as HTMLElement);
    fireEvent.click(await screen.findByText("Montar o canvas"));
    await waitFor(() => expect(m.criado).not.toBeNull());
    expect(m.criado.canvas.nos).toHaveLength(1);
    expect(m.criado.canvas.nos[0].dados.formato).toBe("lab-canvas-v1");
    expect(m.criado.canvas.nos[0].dados.mapa.oferta.preco).toBe("R$ 1.497/mês");
    expect(m.criado.client_id).toBeNull();
    await waitFor(() => expect(screen.getByTestId("endereco").textContent).toContain(`projeto=${ID}`));
    expect(await screen.findByLabelText("Caminho dos canvas", {}, { timeout: 4000 })).toBeInTheDocument();
    // Anúncios abre o canvas de dentro, com breadcrumb.
    fireEvent.doubleClick(document.querySelector('[data-etapa="anuncio"]') as HTMLElement);
    await waitFor(() => expect(document.querySelector('[data-editor-do-mapa]')!.getAttribute("data-nivel")).toBe("anuncio"));
    expect(document.querySelectorAll('[data-tipo="criativo"]').length).toBe(3);
  });
});
