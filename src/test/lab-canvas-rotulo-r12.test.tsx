import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { posicaoDa, posicaoDoRotulo, curvaDaSeta } from "@/features/lab-canvas/layout";
import QuadroDoMapa from "@/features/lab-canvas/telas/QuadroDoMapa";
import raizReal from "./fixtures/lab-gmn-real-1111.json";
import type { EtapaDoMapa, NivelDoMapa } from "@/features/lab-canvas/tipos";

vi.mock("@/features/lab-canvas/telas/PaginaAoVivo", () => ({ default: () => <div data-pagina-viva="" /> }));
class RO { observe() {} disconnect() {} unobserve() {} }
globalThis.ResizeObserver = globalThis.ResizeObserver || RO;
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
type Caixa = { x: number; y: number; w: number; h: number };
const cruza = (a: Caixa, b: Caixa) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

describe("r12: rótulo da seta nunca fica sobre um cartão", () => {
  it("seta que passa inteira por trás de um cartão: rótulo vai para fora de todos, perto da ponta", () => {
    const curva = curvaDaSeta({ x: 0, y: 0, lado: "h" }, { x: 1000, y: 0, lado: "h" });
    const caixas = [{ x: 20, y: -80, w: 960, h: 160 }];
    const p = posicaoDoRotulo(curva, caixas, 60, []);
    expect(cruza({ x: p.x - 34, y: p.y - 14, w: 68, h: 28 }, caixas[0])).toBe(false);
    expect(p.x).toBeGreaterThan(500);
  });
  it("cartão alto: continua achando lugar fora dele, perto da ponta", () => {
    const curva = curvaDaSeta({ x: 0, y: 0, lado: "h" }, { x: 1000, y: 0, lado: "h" });
    const caixas = [{ x: 20, y: -200, w: 960, h: 400 }];
    const p = posicaoDoRotulo(curva, caixas, 60, []);
    expect(cruza({ x: p.x - 34, y: p.y - 14, w: 68, h: 28 }, caixas[0])).toBe(false);
    expect(Math.hypot(p.x - 1000, p.y)).toBeLessThan(400);
  });
  it("sem nenhum lugar livre devolve o meio (comportamento antigo)", () => {
    const curva = curvaDaSeta({ x: 0, y: 0, lado: "h" }, { x: 1000, y: 0, lado: "h" });
    expect(posicaoDoRotulo(curva, [], 60, [{ x: -5000, y: -5000, w: 20000, h: 20000 }]).t).toBe(0.5);
  });
  it("dados reais do GMN (lidos em 11/12): nenhum rótulo cruza cartão ou etiqueta de preço; mapa intacto", () => {
    // Área útil de um notebook 1440×900 (sem layout em jsdom, o mapa cairia numa grade de 0 px).
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1440);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(780);
    const nivel = structuredClone(raizReal) as unknown as NivelDoMapa;
    const antes = structuredClone(nivel);
    const { container } = render(<QuadroDoMapa nivel={nivel} selecionada={null} onClicar={() => {}} onAbrirCanvas={() => {}} onFundo={() => {}} onMover={() => {}} chaveDoAjuste="gmn-real-r12" />);
    const cartoes = [...container.querySelectorAll<HTMLElement>("[data-etapa]")].map(el => {
      const [x, y] = el.style.transform.replace("translate3d", "").match(/-?\d+(?:\.\d+)?/g)!.map(Number);
      const e = nivel.etapas.find(q => q.id === el.dataset.etapa) as EtapaDoMapa;
      const c = posicaoDa({ ...e, x: undefined, y: undefined } as EtapaDoMapa);
      return { id: e.id, caixa: { x, y: y - (e.preco ? 16 : 0), w: c.w, h: c.h + (e.preco ? 16 : 0) } };
    });
    const rotulos = [...container.querySelectorAll<SVGGElement>("[data-rotulo-da-seta]")];
    expect(rotulos.length).toBeGreaterThan(3);
    const recusou = container.querySelector('[data-rotulo-da-seta="oferta_2__downsell_1"]');
    expect(recusou).not.toBeNull();
    const cruzam: string[] = [];
    for (const r of rotulos) {
      const [x, y] = r.getAttribute("transform")!.match(/-?\d+(?:\.\d+)?/g)!.map(Number);
      const w = Number(r.querySelector("rect")!.getAttribute("width"));
      for (const c of cartoes) if (cruza({ x, y, w, h: 20 }, c.caixa)) cruzam.push(`${r.getAttribute("data-rotulo-da-seta")}×${c.id}`);
    }
    expect(cruzam).toEqual([]);
    expect(nivel).toEqual(antes);
  });
});
