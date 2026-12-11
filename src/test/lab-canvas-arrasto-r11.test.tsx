import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import QuadroDoMapa from "@/features/lab-canvas/telas/QuadroDoMapa";
import type { EtapaDoMapa, NivelDoMapa } from "@/features/lab-canvas/tipos";

class RO { observe() {} disconnect() {} unobserve() {} }
globalThis.ResizeObserver = globalThis.ResizeObserver || RO;
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
const etapa = (id: string, x: number, y: number): EtapaDoMapa => ({ id, tipo: "criativo", titulo: id, coluna: 0, linha: 0, x, y, largura: 100, altura: 80 });
const etapas = [etapa("a", 101, 103), etapa("b", 303, 107), etapa("c", 705, 503)];
const nivel: NivelDoMapa = { id: "raiz", titulo: "Seleção", etapas, setas: [] };
const pointer = (alvo: EventTarget, tipo: string, x: number, y: number, extra: MouseEventInit = {}, touch = false) => act(() => {
  const e = new MouseEvent(tipo, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, ...extra });
  Object.defineProperty(e, "pointerType", { value: touch ? "touch" : "mouse" });
  alvo.dispatchEvent(e);
  return e;
});
const montar = () => {
  const onClicar = vi.fn(), onMover = vi.fn(), onFundo = vi.fn(), onDuplicar = vi.fn(), onApagar = vi.fn();
  const r = render(<QuadroDoMapa nivel={nivel} selecionada={null} onClicar={onClicar} onAbrirCanvas={() => {}} onFundo={onFundo} onMover={onMover} onDuplicar={onDuplicar} onApagar={onApagar} chaveDoAjuste="raiz" />);
  const quadro = r.container.querySelector<HTMLElement>("[data-quadro-do-mapa]")!;
  vi.spyOn(quadro, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, x: 0, y: 0, width: 1000, height: 800, right: 1000, bottom: 800, toJSON() {} });
  const marcadas = () => [...r.container.querySelectorAll("[data-etapa][data-marcada]")].map(e => e.getAttribute("data-etapa"));
  const caixa = (x0: number, y0: number, x1: number, y1: number, extra: MouseEventInit = { shiftKey: true }) => { pointer(quadro, "pointerdown", x0, y0, extra); pointer(window, "pointermove", x1, y1, extra); pointer(window, "pointerup", x1, y1, extra); };
  return { ...r, quadro, marcadas, caixa, onClicar, onMover, onFundo, onDuplicar, onApagar };
};

describe("INF-34 regressão dos gestos R11", () => {
  it("arrasta cartão sozinho e grava a nova posição", () => {
    const r = montar(); const a = r.container.querySelector('[data-etapa="a"]')!;
    pointer(a, "pointerdown", 101, 103);
    pointer(window, "pointermove", 131, 128); pointer(window, "pointerup", 131, 128);
    expect(r.onMover).toHaveBeenCalledExactlyOnceWith({ a: { x: 128, y: 128 } });
    expect(r.onClicar).not.toHaveBeenCalled();
  });
  it("Shift+caixa marca dois cartões e arrastar um move ambos pelo mesmo delta", () => {
    const r = montar(); r.caixa(40, 40, 360, 150, { shiftKey: true });
    expect(r.marcadas()).toEqual(["a", "b"]);
    pointer(r.container.querySelector('[data-etapa="a"]')!, "pointerdown", 101, 103);
    pointer(window, "pointermove", 131, 128); pointer(window, "pointerup", 131, 128);
    expect(r.onMover).toHaveBeenCalledExactlyOnceWith({ a: { x: 128, y: 128 }, b: { x: 330, y: 132 } });
  });
  it("arrasto esquerdo no fundo faz pan sem caixa nem seleção", () => {
    const r = montar(); const antes = r.quadro.style.backgroundPosition;
    pointer(r.quadro, "pointerdown", 40, 40); pointer(window, "pointermove", 360, 150);
    expect(r.quadro.style.backgroundPosition).not.toBe(antes);
    expect(r.container.querySelector('[data-caixa-de-selecao]')).toBeNull();
    expect(r.marcadas()).toEqual([]); expect(document.activeElement).toBe(r.quadro);
    pointer(window, "pointerup", 360, 150);
    expect(r.onFundo).not.toHaveBeenCalled(); expect(r.onMover).not.toHaveBeenCalled();
  });
  it.each([{ shiftKey: true }, { metaKey: true }, { ctrlKey: true }])("modificador %o desenha caixa e soma à seleção", extra => {
    const r = montar(); r.caixa(650, 450, 760, 550);
    pointer(r.quadro, "pointerdown", 40, 40, extra); pointer(window, "pointermove", 360, 150, extra);
    expect(r.container.querySelector('[data-caixa-de-selecao]')).not.toBeNull();
    expect(r.marcadas()).toEqual(["a", "b", "c"]);
    pointer(window, "pointerup", 360, 150, extra);
    expect(r.container.querySelector('[data-caixa-de-selecao]')).toBeNull();
  });
  it("pointercancel remove caixa e restaura seleção base", () => {
    const r = montar(); r.caixa(650, 450, 760, 550);
    pointer(r.quadro, "pointerdown", 40, 40, { shiftKey: true }); pointer(window, "pointermove", 360, 150);
    pointer(window, "pointercancel", 360, 150);
    expect(r.marcadas()).toEqual(["c"]); expect(r.container.querySelector('[data-caixa-de-selecao]')).toBeNull();
    pointer(window, "pointerup", 360, 150); expect(r.onFundo).not.toHaveBeenCalled();
  });
  it("clique parado no cartão abre a etapa mesmo prevenindo pointerdown", () => {
    const r = montar(); const a = r.container.querySelector('[data-etapa="a"]')!;
    const e = new MouseEvent("pointerdown", { bubbles: true, cancelable: true, button: 0 });
    Object.defineProperty(e, "pointerType", { value: "mouse" });
    act(() => { a.dispatchEvent(e); }); expect(e.defaultPrevented).toBe(true);
    pointer(window, "pointerup", 0, 0);
    expect(r.onClicar).toHaveBeenCalledExactlyOnceWith("a"); expect(r.onMover).not.toHaveBeenCalled();
  });
  it("dragstart no quadro e em descendente é prevenido", () => {
    const r = montar();
    for (const alvo of [r.quadro, r.container.querySelector('[data-etapa="a"]')!]) {
      const e = new MouseEvent("dragstart", { bubbles: true, cancelable: true });
      fireEvent(alvo, e); expect(e.defaultPrevented).toBe(true);
    }
  });
  it("pointerdown de mouse no cartão leva o foco ao cartão (Delete não fica no campo anterior)", () => {
    const r = montar(); const campo = document.createElement("input"); document.body.appendChild(campo); campo.focus();
    const a = r.container.querySelector<HTMLElement>('[data-etapa="a"]')!;
    pointer(a, "pointerdown", 101, 103, { shiftKey: true }); pointer(window, "pointerup", 101, 103, { shiftKey: true });
    expect(document.activeElement).toBe(a);
    campo.remove();
  });
});
