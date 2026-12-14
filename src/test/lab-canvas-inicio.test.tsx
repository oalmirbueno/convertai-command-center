import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeAll, describe, expect, it, vi } from "vitest";

/** INF-24 (07/12/2026): Início novo, intake estilo Typeform e o mapa aberto no editor novo. */

const m = vi.hoisted(() => ({ chamar: vi.fn(), criado: null as any, salvos: 0 }));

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
    case "projeto_salvar": m.criado = { ...m.criado, canvas: corpo.canvas, versao: (m.criado.versao || 1) + 1 }; m.salvos += 1; return { projeto: m.criado };
    default: return {};
  }
});

function Endereco() { const l = useLocation(); return <span data-testid="endereco">{l.search}</span>; }

describe("Laboratório: Início novo e mapa", () => {
  it("atalho → intake (uma pergunta por tela) → Livre + produto → modelo → monta o canvas e abre o mapa", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/laboratorio"]}>
          <Routes><Route path="/laboratorio" element={<><Laboratorio /><Endereco /></>} /></Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByText("O que vamos criar hoje?")).toBeInTheDocument();
    const inicio = document.querySelector("[data-inicio-novo-do-lab]")!;
    expect(inicio).not.toHaveClass("bg-white");
    expect(inicio).toHaveClass("bg-[#DDE0E3]", "border-[#D2D6DA]");
    for (const cartao of inicio.querySelectorAll("[data-modelo]")) {
      expect(cartao).toHaveClass("bg-card", "border-border", "shadow-card", "p-2.5");
      expect(cartao.firstElementChild).toHaveClass("bg-muted/60");
    }
    expect(screen.getByRole("button", { name: "Começar" })).toHaveClass("bg-primary", "text-primary-foreground");

    fireEvent.click(document.querySelector('[data-atalho-novo="tripwire"]') as HTMLElement);
    expect(await screen.findByText("De quem é o produto?")).toBeInTheDocument();
    // 14/12/2026: "Aceleriq" agora abre a entrada V4 (teste próprio em lab-entrada-v4.test.tsx);
    // o fluxo pelo modelo segue igual para Livre e Cliente.
    fireEvent.click(screen.getByText("Livre"));
    expect(await screen.findByText("Qual é o produto?")).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText("Nome do produto"), { target: { value: "Pulso" } });
    fireEvent.change(screen.getByPlaceholderText("Preço (ex.: R$ 97)"), { target: { value: "R$ 1.497/mês" } });
    fireEvent.click(document.querySelector("[data-seguir]") as HTMLElement);
    expect(await screen.findByText("Qual funil?")).toBeInTheDocument();
    const galeriaDoIntake = document.querySelector("[data-intake] [data-galeria-de-modelos]")!;
    const legado = galeriaDoIntake.querySelector('[data-modelo]:not([data-modelo="tripwire"])')!;
    expect(legado).toHaveClass("bg-[#FAFAFB]", "border-[#E9ECEF]", "p-2");
    expect(legado).not.toHaveClass("bg-card", "border-border");
    expect(legado.firstElementChild).toHaveClass("bg-white");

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
    // Clicar numa etapa abre uma JANELA (pop-up) com o conteúdo; nunca um painel na lateral.
    const ponteiro = (alvo: EventTarget, tipo: string) => act(() => { alvo.dispatchEvent(new MouseEvent(tipo, { bubbles: true, cancelable: true, clientX: 10, clientY: 10, button: 0 })); });
    ponteiro(document.querySelector('[data-etapa="vendas"]') as HTMLElement, "pointerdown");
    ponteiro(window, "pointerup");
    const janela = await screen.findByRole("dialog", { name: "Pulso" });
    expect(janela.getAttribute("data-painel-da-etapa")).toBe("vendas");
    expect(document.querySelector("aside")).toBeNull();
    expect(document.querySelector("[data-painel-lateral]")).toBeNull();
    // Endereço sem https vira link completo e abre a prévia (imagem para site que proíbe quadro).
    // Leva D: um seletor só (base + painel + Aceleriq + colar link).
    fireEvent.click(document.querySelector("[data-abrir-seletor-de-link]") as HTMLElement);
    fireEvent.change(document.querySelector("[data-colar-link]") as HTMLInputElement, { target: { value: "aceleriq.com" } });
    fireEvent.click(document.querySelector("[data-usar-link]") as HTMLElement);
    await waitFor(() => expect(document.querySelector("[data-link-escolhido]")!.textContent).toBe("https://aceleriq.com/"));
    // INF-27: abre ao vivo por padrão (a borda diz se o site deixa; sem resposta, prazo + load).
    expect(document.querySelector('[data-quadro-da-previa="vivo"] [data-pagina-ao-vivo]')).not.toBeNull();
    // A foto continua a um toque e vem da rota do próprio painel (worker), que tenta as fontes públicas por dentro.
    fireEvent.click(document.querySelector("[data-modo-imagem]") as HTMLElement);
    const quadro = document.querySelector('[data-quadro-da-previa="imagem"]') as HTMLElement;
    expect(quadro).not.toBeNull();
    expect(quadro.getAttribute("data-fonte-da-imagem")).toContain("/api/lab/captura?url=https%3A%2F%2Faceleriq.com%2F");
    expect(document.querySelector("[data-abrir-em-nova-aba]")!.getAttribute("href")).toBe("https://aceleriq.com/");
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    // Arrastar grava a posição no canvas (lab_projetos.canvas) pelo salvar de sempre.
    const antes = m.salvos;
    const anuncio = document.querySelector('[data-etapa="anuncio"]') as HTMLElement;
    ponteiro(anuncio, "pointerdown");
    act(() => { window.dispatchEvent(new MouseEvent("pointermove", { clientX: 210, clientY: 90 })); });
    act(() => { window.dispatchEvent(new MouseEvent("pointerup", { clientX: 210, clientY: 90 })); });
    await waitFor(() => expect(m.salvos).toBeGreaterThan(antes), { timeout: 4000 });
    const salvo = m.criado.canvas.nos[0].dados.mapa.raiz.etapas.find((e: any) => e.id === "anuncio");
    expect(typeof salvo.x).toBe("number");
    expect(salvo.x % 16).toBe(0);
    expect(salvo.y % 16).toBe(0);
    expect(m.criado.canvas.nos[0].dados.mapa.raiz.etapas.find((e: any) => e.id === "vendas").url).toBe("https://aceleriq.com/");
    // Anúncios abre o canvas de dentro, com breadcrumb.
    fireEvent.doubleClick(document.querySelector('[data-etapa="anuncio"]') as HTMLElement);
    await waitFor(() => expect(document.querySelector('[data-editor-do-mapa]')!.getAttribute("data-nivel")).toBe("anuncio"));
    expect(document.querySelectorAll('[data-tipo="criativo"]').length).toBe(3);
  });
});
