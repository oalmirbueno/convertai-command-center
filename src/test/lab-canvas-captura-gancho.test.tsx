import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/features/lab-canvas/capturas", () => ({ obterCaptura: vi.fn(async () => "blob:foto") }));
import { useCaptura } from "@/features/lab-canvas/ganchos-de-captura";

describe("INF-34 useCaptura", () => {
  it("trocar de null para uma URL não devolve o 'falhou' da anterior (sem aviso piscando antes da foto)", async () => {
    const vistos: string[] = [];
    const { result, rerender } = renderHook(({ u }: { u: string | null }) => { const r = useCaptura(u, true); vistos.push(r.estado); return r; }, { initialProps: { u: null as string | null } });
    expect(result.current.estado).toBe("falhou");
    vistos.length = 0;
    rerender({ u: "https://aceleriq.com/" });
    expect(vistos[0]).toBe("carregando");
    await waitFor(() => expect(result.current.estado).toBe("ok"));
    expect(result.current.src).toBe("blob:foto");
    expect(vistos).not.toContain("falhou");
  });
});
