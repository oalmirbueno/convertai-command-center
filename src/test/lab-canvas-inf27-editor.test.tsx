import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import apps from "./fixtures/funil-apps-inf27.json";

/**
 * INF-27, item 7 no editor de verdade (EditorDoMapa): Organizar, desfazer/refazer e o salvar
 * automático levam a medida nova. Banco falso em memória (nada vai para o Supabase).
 */

class RO { observe() {} disconnect() {} unobserve() {} }
(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = (globalThis as unknown as { ResizeObserver?: unknown }).ResizeObserver || RO;

const salvos: { canvas: { nos: { dados: { mapa: { raiz: { etapas: { id: string; x?: number; largura?: number }[] } } } }[] } }[] = [];
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null }) }) }) }), functions: { invoke: async () => ({ data: null }) }, storage: { from: () => ({}) } } }));
vi.mock("@/lib/laboratorio/api", async (orig) => {
  const real = await orig<typeof import("@/lib/laboratorio/api")>();
  return {
    ...real,
    lerProjeto: async () => {
      const { canvasDoMapa } = await import("@/features/lab-canvas/persistencia");
      return { projeto: { id: "0e43ad61", nome: apps.nome, versao: 13, canvas: canvasDoMapa(apps.mapa as never) } };
    },
    salvarProjeto: vi.fn(async (p: (typeof salvos)[number]) => { salvos.push(p); return { versao: 14 + salvos.length }; }),
  };
});
vi.mock("@/features/lab-canvas/fontes", () => ({ lerContaDaAceleriq: async () => null, lerCriativos: async () => [], lerSitesDoDono: async () => [] }));
vi.mock("@/features/lab-canvas/ao-vivo", async (orig) => {
  const real = await orig<typeof import("@/features/lab-canvas/ao-vivo")>();
  return { ...real, useAoVivo: () => ({ ads: undefined, vendas: undefined, agenda: undefined, whats: undefined, carregando: false, buscando: false, atualizado: 0 }) };
});

import EditorDoMapa from "@/features/lab-canvas/telas/EditorDoMapa";

describe("editor do mapa: organizar, desfazer e refazer", () => {
  it("Organizar move tudo, Ctrl+Z volta, Ctrl+Shift+Z refaz, e o salvar leva largura/altura", async () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1440);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(860);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { container } = render(<QueryClientProvider client={qc}><EditorDoMapa projetoId="0e43ad61" clientes={[]} onVoltar={() => {}} /></QueryClientProvider>);
    await waitFor(() => expect(container.querySelector('[data-etapa="nota_1"]')).not.toBeNull());
    const pos = () => container.querySelector('[data-etapa="nota_1"]')!.getAttribute("data-x");
    const antes = pos();
    fireEvent.click(container.querySelector("[data-organizar]")!);
    const depois = pos();
    expect(depois).not.toBe(antes);
    act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true })); });
    expect(pos()).toBe(antes);
    act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, shiftKey: true })); });
    expect(pos()).toBe(depois);
    // Botões da barra também.
    fireEvent.click(container.querySelector("[data-desfazer]")!);
    expect(pos()).toBe(antes);
    fireEvent.click(container.querySelector("[data-refazer]")!);
    expect(pos()).toBe(depois);
    await waitFor(() => expect(salvos.length).toBeGreaterThan(0), { timeout: 3000 });
    const etapas = salvos[salvos.length - 1].canvas.nos[0].dados.mapa.raiz.etapas;
    expect(etapas.find((e) => e.id === "nota_1")!.largura).toBe(272);
  });
});
