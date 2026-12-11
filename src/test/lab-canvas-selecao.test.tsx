import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import QuadroDoMapa from "@/features/lab-canvas/telas/QuadroDoMapa";
import { deslocamentoDoGrupo, etapasNaCaixa } from "@/features/lab-canvas/selecao";
import { LIMITE_DO_CANVAS } from "@/features/lab-canvas/layout";
import type { EtapaDoMapa, NivelDoMapa } from "@/features/lab-canvas/tipos";

class RO { observe() {} disconnect() {} unobserve() {} }
globalThis.ResizeObserver = globalThis.ResizeObserver || RO;
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
const etapa = (id: string, x: number, y: number): EtapaDoMapa => ({ id, tipo: "criativo", titulo: id, coluna: 0, linha: 0, x, y, largura: 100, altura: 80 });
const etapas = [etapa("a", 101, 103), etapa("b", 303, 107), etapa("c", 705, 503)];
const nivel: NivelDoMapa = { id: "raiz", titulo: "Seleção", etapas, setas: [] };
const pointer = (alvo: EventTarget, tipo: string, x: number, y: number, extra: MouseEventInit = {}, touch = false) => act(() => {
  const e = new MouseEvent(tipo, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, ...extra });
  if (touch) Object.defineProperty(e, "pointerType", { value: "touch" });
  alvo.dispatchEvent(e);
});
const montar = () => {
  const onMover = vi.fn(), onFundo = vi.fn(), onDuplicar = vi.fn(), onApagar = vi.fn();
  const r = render(<QuadroDoMapa nivel={nivel} selecionada={null} onClicar={() => {}} onAbrirCanvas={() => {}} onFundo={onFundo} onMover={onMover} onDuplicar={onDuplicar} onApagar={onApagar} chaveDoAjuste="raiz" />);
  const quadro = r.container.querySelector<HTMLElement>("[data-quadro-do-mapa]")!;
  vi.spyOn(quadro, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, x: 0, y: 0, width: 1000, height: 800, right: 1000, bottom: 800, toJSON() {} });
  const marcadas = () => [...r.container.querySelectorAll("[data-etapa][data-marcada]")].map(e => e.getAttribute("data-etapa"));
  const caixa = (x0: number, y0: number, x1: number, y1: number, extra: MouseEventInit = { shiftKey: true }) => { pointer(quadro, "pointerdown", x0, y0, extra); pointer(window, "pointermove", x1, y1, extra); pointer(window, "pointerup", x1, y1, extra); };
  return { ...r, quadro, marcadas, caixa, onMover, onFundo, onDuplicar, onApagar };
};

describe("INF-34 seleção pura", () => {
  it("intersecta, exclui e aceita caixa invertida sem mudar etapas", () => {
    const antes = structuredClone(etapas);
    expect(etapasNaCaixa(etapas, { x: 50, y: 50, w: 310, h: 100 })).toEqual(["a", "b"]);
    expect(etapasNaCaixa(etapas, { x: 360, y: 150, w: -310, h: -100 })).toEqual(["a", "b"]);
    expect(etapasNaCaixa(etapas, { x: 400, y: 200, w: 10, h: 10 })).toEqual([]);
    expect(etapas).toEqual(antes);
  });
  it("encaixa só a âncora e mantém distâncias fora da grade", () => {
    const n = deslocamentoDoGrupo(etapas, ["a", "b"], "a", 20.3, 11.9);
    expect(n.a).toEqual({ x: 128, y: 112 });
    expect(n.b.x - n.a.x).toBe(202); expect(n.b.y - n.a.y).toBe(4);
    expect(deslocamentoDoGrupo([etapa("a", 1, 1)], ["a"], "a", 6.6, 6.6).a).toEqual({ x: 0, y: 0 });
  });
  it("limita todo grupo e devolve inteiros finitos mesmo com entrada inválida", () => {
    const n = deslocamentoDoGrupo(etapas, ["a", "b"], "a", 99999, -99999);
    expect(n.b.x).toBe(LIMITE_DO_CANVAS); expect(n.a.y).toBe(-LIMITE_DO_CANVAS);
    expect(n.b.x - n.a.x).toBe(202); expect(n.b.y - n.a.y).toBe(4);
    const invalidas = deslocamentoDoGrupo([etapa("a", NaN, Infinity), etapa("b", 10.2, -10.9)], ["a", "b"], "a", NaN, Infinity);
    for (const q of Object.values(invalidas)) for (const v of Object.values(q)) { expect(Number.isInteger(v)).toBe(true); expect(Number.isFinite(v)).toBe(true); }
    expect(deslocamentoDoGrupo([], [], "a", 0, 0)).toEqual({});
  });
});

describe("INF-34 caixa e pan", () => {
  it("Cmd seleciona ao vivo sem mudar escala nem pan; Shift soma", () => {
    const r = montar(); const escala = r.quadro.dataset.escala, pan = r.quadro.style.backgroundPosition;
    pointer(r.quadro, "pointerdown", 40, 40, { metaKey: true }); pointer(window, "pointermove", 360, 150);
    expect(r.marcadas()).toEqual(["a", "b"]); expect(r.container.querySelector("[data-caixa-de-selecao]")).not.toBeNull();
    pointer(window, "pointerup", 360, 150);
    expect(r.quadro.dataset.escala).toBe(escala); expect(r.quadro.style.backgroundPosition).toBe(pan); expect(r.onMover).not.toHaveBeenCalled();
    r.caixa(650, 450, 760, 550, { shiftKey: true }); expect(r.marcadas()).toEqual(["a", "b", "c"]);
    fireEvent.keyDown(window, { key: "d", ctrlKey: true }); expect(r.onDuplicar).toHaveBeenCalledWith(["a", "b", "c"]);
    fireEvent.keyDown(window, { key: "Delete" }); expect(r.onApagar).toHaveBeenCalledWith(["a", "b", "c"]);
  });
  it("clique parado limpa e Esc cancela caixa sem ressuscitar seleção", () => {
    const r = montar(); r.caixa(40, 40, 360, 150); r.caixa(500, 300, 502, 300, {});
    expect(r.marcadas()).toEqual([]); expect(r.onFundo).toHaveBeenCalledTimes(1);
    pointer(r.quadro, "pointerdown", 40, 40, { metaKey: true }); pointer(window, "pointermove", 360, 150);
    fireEvent.keyDown(window, { key: "Escape" }); pointer(window, "pointermove", 760, 550); pointer(window, "pointerup", 760, 550);
    expect(r.marcadas()).toEqual([]); expect(r.container.querySelector("[data-caixa-de-selecao]")).toBeNull();
  });
  it("meio, direito, espaço e toque fazem pan; direito parado preserva menu", () => {
    const r = montar();
    for (const button of [1, 2]) {
      const antes = r.quadro.style.backgroundPosition;
      r.caixa(20, 20, 60, 50, { button }); expect(r.quadro.style.backgroundPosition).not.toBe(antes); expect(r.marcadas()).toEqual([]);
      if (button === 2) expect(fireEvent.contextMenu(r.quadro)).toBe(false);
    }
    pointer(r.quadro, "pointerdown", 20, 20, { button: 2 }); pointer(window, "pointerup", 20, 20, { button: 2 }); expect(fireEvent.contextMenu(r.quadro)).toBe(true);
    fireEvent.keyDown(window, { key: " ", code: "Space" }); expect(r.quadro.style.cursor).toBe("grab");
    r.caixa(20, 20, 50, 50, {}); expect(r.marcadas()).toEqual([]); fireEvent.keyUp(window, { key: " ", code: "Space" });
    const antes = r.quadro.style.backgroundPosition; pointer(r.quadro, "pointerdown", 20, 20, {}, true); pointer(window, "pointermove", 60, 60, {}, true); pointer(window, "pointerup", 60, 60, {}, true);
    expect(r.quadro.style.backgroundPosition).not.toBe(antes); expect(r.marcadas()).toEqual([]);
  });
  it("arrastar marcado usa mesma prévia e grava todos uma única vez sem mudar distâncias", () => {
    const r = montar(); r.caixa(40, 40, 360, 150);
    const a = r.container.querySelector<HTMLElement>('[data-etapa="a"]')!;
    pointer(a, "pointerdown", 101, 103); pointer(window, "pointermove", 131, 128);
    const b = r.container.querySelector<HTMLElement>('[data-etapa="b"]')!;
    const previa = { a: { x: Number(a.dataset.x), y: Number(a.dataset.y) }, b: { x: Number(b.dataset.x), y: Number(b.dataset.y) } };
    expect(previa.b.x - previa.a.x).toBe(202); expect(previa.b.y - previa.a.y).toBe(4);
    pointer(window, "pointerup", 131, 128); expect(r.onMover).toHaveBeenCalledTimes(1);
    // Ao soltar, a âncora encaixa na grade de 16 e o mesmo deslocamento vai para todos (distâncias iguais às da prévia).
    const gravado = r.onMover.mock.calls[0][0] as Record<string, { x: number; y: number }>;
    expect(Object.keys(gravado).sort()).toEqual(["a", "b"]);
    expect(gravado.a.x % 16).toBe(0); expect(gravado.a.y % 16).toBe(0);
    expect(gravado.b.x - gravado.a.x).toBe(202); expect(gravado.b.y - gravado.a.y).toBe(4);
    expect(Math.abs(gravado.a.x - previa.a.x)).toBeLessThanOrEqual(8); expect(Math.abs(gravado.a.y - previa.a.y)).toBeLessThanOrEqual(8);
  });
  it("converte caixa de tela para mundo com offset, pan e zoom", () => {
    const r = montar();
    vi.mocked(r.quadro.getBoundingClientRect).mockReturnValue({ left: 80, top: 40, x: 80, y: 40, width: 1000, height: 800, right: 1080, bottom: 840, toJSON() {} });
    fireEvent.wheel(r.quadro, { deltaX: 20, deltaY: 10 });
    fireEvent.wheel(r.quadro, { clientX: 80, clientY: 40, deltaY: -30, ctrlKey: true });
    const escala = Number(r.quadro.dataset.escala);
    const [px, py] = r.quadro.style.backgroundPosition.split(" ").map(parseFloat);
    r.caixa(80 + px + 40 * escala, 40 + py + 40 * escala, 80 + px + 360 * escala, 40 + py + 150 * escala);
    expect(r.marcadas()).toEqual(["a", "b"]);
  });
  it("espaço digitado em input não ativa modo pan", () => {
    const r = montar(); const input = document.createElement("input"); r.quadro.appendChild(input);
    fireEvent.keyDown(input, { key: " ", code: "Space" }); expect(r.quadro.style.cursor).not.toBe("grab");
    r.caixa(40, 40, 360, 150); expect(r.marcadas()).toEqual(["a", "b"]);
  });
  it("mini-mapa só aparece quando ligado manualmente", () => {
    const r = montar(); const botao = r.container.querySelector('[data-alternar-minimapa]')!;
    expect(botao.getAttribute("aria-pressed")).toBe("false"); expect(r.container.querySelector("[data-minimapa]")).toBeNull();
    fireEvent.click(botao); expect(botao.getAttribute("aria-pressed")).toBe("true");
  });
});
