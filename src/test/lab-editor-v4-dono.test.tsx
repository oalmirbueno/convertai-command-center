import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { MapaDoLab } from "@/features/lab-canvas/tipos";

/**
 * 14/12/2026: no editor do mapa, um mapa V4 não troca para produto antigo pelo seletor de dono;
 * mapa legado continua com a lista de produtos antigos. Banco falso em memória, dados sintéticos.
 */

class RO { observe() {} disconnect() {} unobserve() {} }
(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = (globalThis as unknown as { ResizeObserver?: unknown }).ResizeObserver || RO;

const atual = vi.hoisted(() => ({ mapa: null as unknown }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null }) }) }) }), functions: { invoke: async () => ({ data: null }) }, storage: { from: () => ({}) } } }));
vi.mock("@/lib/laboratorio/api", async (orig) => {
  const real = await orig<typeof import("@/lib/laboratorio/api")>();
  return {
    ...real,
    lerProjeto: async () => {
      const { canvasDoMapa } = await import("@/features/lab-canvas/persistencia");
      return { projeto: { id: "p-sintetico", nome: "Mapa sintético", versao: 1, canvas: canvasDoMapa(atual.mapa as never) } };
    },
    salvarProjeto: vi.fn(async () => ({ versao: 2 })),
  };
});
vi.mock("@/features/lab-canvas/fontes", () => ({ lerContaDaAceleriq: async () => null, lerCriativos: async () => [], lerSitesDoDono: async () => [] }));
vi.mock("@/features/lab-canvas/ao-vivo", async (orig) => {
  const real = await orig<typeof import("@/features/lab-canvas/ao-vivo")>();
  return { ...real, useAoVivo: () => ({ ads: undefined, vendas: undefined, agenda: undefined, whats: undefined, carregando: false, buscando: false, atualizado: 0 }) };
});
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));

import EditorDoMapa from "@/features/lab-canvas/telas/EditorDoMapa";
import { mapaDaEntradaV4 } from "@/features/lab-canvas/entrada-v4";
import { mapaRascunhoDoProduto } from "@/features/grupos-de-projetos/semente";
import { produtosDaAceleriq } from "@/features/lab-canvas/dono";

afterEach(cleanup);

async function abrir(mapa: MapaDoLab) {
  atual.mapa = mapa;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { container } = render(<QueryClientProvider client={qc}><EditorDoMapa projetoId="p-sintetico" clientes={[]} onVoltar={() => {}} /></QueryClientProvider>);
  await waitFor(() => expect(container.querySelector("[data-dono]")).not.toBeNull());
  const seletor = container.querySelector("[data-dono]") as HTMLSelectElement;
  return Object.assign(Array.from(seletor.options).map((o) => o.value), { travado: seletor.disabled });
}

describe("editor do mapa: dono de mapa V4 × legado", () => {
  it("mapa V4 não oferece produto antigo no seletor (só a própria rota, clientes e livre)", async () => {
    const valores = await abrir(mapaDaEntradaV4("growth.cobranca")!);
    expect(valores).toContain("aceleriq:");
    for (const p of produtosDaAceleriq()) expect(valores).not.toContain(`aceleriq:${p.produto.id}`);
    expect(valores.travado).toBe(true);
  });

  it("mapa legado segue com os 20 produtos antigos no seletor", async () => {
    const valores = await abrir(mapaRascunhoDoProduto("atrai")!);
    expect(valores.travado).toBe(false);
    expect(valores.filter((v) => v.startsWith("aceleriq:") && v !== "aceleriq:")).toHaveLength(produtosDaAceleriq().length);
    expect(valores).toContain("aceleriq:atrai");
  });
});
