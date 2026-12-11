import { describe, expect, it, vi, afterEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import Janela from "@/features/lab-canvas/telas/Janela";
import QuadroDoMapa from "@/features/lab-canvas/telas/QuadroDoMapa";
import GaleriaDeModelos from "@/features/lab-canvas/telas/GaleriaDeModelos";
import { modeloPorId, MODELOS } from "@/features/lab-canvas/templates";

class RO { observe() {} disconnect() {} unobserve() {} }
(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = (globalThis as unknown as { ResizeObserver?: unknown }).ResizeObserver || RO;

describe("lab-canvas: telas", () => {
  it("a galeria do sistema usa tokens e mantém filtros e indicação do modelo sugerido", () => {
    const { container } = render(<GaleriaDeModelos superficie="sistema" destaque="tripwire" onEscolher={() => {}} />);
    const todos = screen.getByRole("button", { name: "Todos" });
    expect(todos).toHaveClass("bg-primary", "text-primary-foreground");
    const filtro = screen.getByRole("button", { name: "Valor agregado" });
    expect(filtro).toHaveClass("bg-card", "border-border", "text-foreground");
    expect(container.querySelector('[data-modelo="tripwire"]')).toHaveClass("bg-card", "border-border", "ring-primary/40");
    expect(screen.getByText("sugerido")).toHaveClass("bg-primary", "text-primary-foreground");
    fireEvent.click(filtro);
    expect(filtro).toHaveClass("bg-primary", "text-primary-foreground");
    expect(todos).toHaveClass("bg-card", "border-border");
  });

  it("o canvas mostra todas as etapas, os valores nas setas, preço marcado como exemplo e abre Anúncios no duplo clique", () => {
    const n = modeloPorId("tripwire")!.montar(null);
    const onAbrir = vi.fn();
    const { container } = render(<QuadroDoMapa nivel={n} selecionada={null} onClicar={() => {}} onAbrirCanvas={onAbrir} onFundo={() => {}} onMover={() => {}} chaveDoAjuste="raiz" />);
    expect(container.querySelectorAll("[data-etapa]").length).toBe(n.etapas.length);
    expect(screen.getByText("+R$ 197")).toBeTruthy();
    expect(container.querySelectorAll("[data-preco][title]").length).toBeGreaterThan(0);
    fireEvent.doubleClick(container.querySelector('[data-etapa="anuncio"]')!);
    expect(onAbrir).toHaveBeenCalledWith("anuncio");
    expect(screen.getByText("Caber na tela")).toBeTruthy();
  });

  it("a galeria lista os modelos e filtra pela escada de valor", () => {
    const onEscolher = vi.fn();
    const { container } = render(<GaleriaDeModelos onEscolher={onEscolher} />);
    expect(container.querySelectorAll("[data-modelo]").length).toBe(MODELOS.length);
    fireEvent.click(screen.getByRole("button", { name: "Valor agregado" }));
    const filtrados = container.querySelectorAll("[data-modelo]");
    expect(filtrados.length).toBe(MODELOS.filter((m) => m.nivel === "Valor agregado").length);
    fireEvent.click(filtrados[0]);
    expect(onEscolher).toHaveBeenCalled();
  });
});

const ponteiro = (alvo: EventTarget, tipo: string, x: number, y: number) =>
  act(() => { alvo.dispatchEvent(new MouseEvent(tipo, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 })); });

describe("lab-canvas: arrasto do cartão", () => {
  afterEach(() => vi.restoreAllMocks());
  const montar = () => {
    const n = modeloPorId("tripwire")!.montar(null);
    const onMover = vi.fn(), onClicar = vi.fn();
    const r = render(<QuadroDoMapa nivel={n} selecionada={null} onClicar={onClicar} onAbrirCanvas={() => {}} onFundo={() => {}} onMover={onMover} chaveDoAjuste="raiz" />);
    return { n, onMover, onClicar, ...r };
  };
  const centro = (c: HTMLElement) => ({ x: Number(c.querySelector("[data-etapa=\"anuncio\"]")!.getAttribute("data-x")), y: Number(c.querySelector("[data-etapa=\"anuncio\"]")!.getAttribute("data-y")) });

  it("o cartão acompanha o mouse durante o arrasto, a seta recalcula, e ao soltar grava x/y encaixados", () => {
    const { container, onMover, onClicar } = montar();
    const alvo = container.querySelector('[data-etapa="anuncio"]') as HTMLElement;
    const c0 = centro(container);
    const seta0 = container.querySelector('[data-seta="anuncio__vendas"] path')!.getAttribute("d");
    ponteiro(alvo, "pointerdown", 100, 100);
    ponteiro(window, "pointermove", 140, 130);
    ponteiro(window, "pointermove", 213, 187);
    const durante = centro(container);
    expect(durante.x).toBe(c0.x + 113);
    expect(durante.y).toBe(c0.y + 87);
    expect(container.querySelector('[data-seta="anuncio__vendas"] path')!.getAttribute("d")).not.toBe(seta0);
    ponteiro(window, "pointerup", 213, 187);
    expect(onMover).toHaveBeenCalledTimes(1);
    const novas = onMover.mock.calls[0][0] as Record<string, { x: number; y: number }>;
    // v4: no primeiro arrasto as etapas que ainda estavam na grade congelam onde estão (só a arrastada muda).
    expect(Object.keys(novas)).toContain("anuncio");
    const v0 = container.querySelector('[data-etapa="vendas"]') as HTMLElement;
    if (novas.vendas) expect(Math.abs(novas.vendas.x - Number(v0.getAttribute("data-x")))).toBeLessThanOrEqual(8);
    expect(novas.anuncio.x % 16).toBe(0);
    expect(novas.anuncio.y % 16).toBe(0);
    expect(Math.abs(novas.anuncio.x - (c0.x + 113))).toBeLessThanOrEqual(8);
    expect(onClicar).not.toHaveBeenCalled();
  });

  it("soltar em cima de outro cartão não desfaz o arrasto (antes a célula ocupada devolvia o nó)", () => {
    const { container, onMover, n } = montar();
    const alvo = container.querySelector('[data-etapa="anuncio"]') as HTMLElement;
    const v = container.querySelector('[data-etapa="vendas"]') as HTMLElement;
    const dx = Number(v.getAttribute("data-x")) - centro(container).x, dy = Number(v.getAttribute("data-y")) - centro(container).y;
    ponteiro(alvo, "pointerdown", 50, 50);
    ponteiro(window, "pointermove", 50 + dx / 2, 50 + dy / 2);
    ponteiro(window, "pointermove", 50 + dx, 50 + dy);
    ponteiro(window, "pointerup", 50 + dx, 50 + dy);
    expect(onMover).toHaveBeenCalledTimes(1);
    expect(n.etapas.length).toBeGreaterThan(2);
  });

  it("clique sem mover seleciona (abre a janela) e não grava posição", () => {
    const { container, onMover, onClicar } = montar();
    const alvo = container.querySelector('[data-etapa="vendas"]') as HTMLElement;
    ponteiro(alvo, "pointerdown", 10, 10);
    ponteiro(window, "pointerup", 11, 10);
    expect(onClicar).toHaveBeenCalledWith("vendas");
    expect(onMover).not.toHaveBeenCalled();
  });

  it("Shift marca vários e o arrasto leva todos juntos", () => {
    const { container, onMover } = montar();
    const a = container.querySelector('[data-etapa="anuncio"]') as HTMLElement;
    const o = container.querySelector('[data-etapa="organico"]') as HTMLElement;
    act(() => { a.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, clientX: 1, clientY: 1, button: 0, shiftKey: true })); });
    act(() => { o.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, clientX: 1, clientY: 1, button: 0, shiftKey: true })); });
    ponteiro(a, "pointerdown", 100, 100);
    ponteiro(window, "pointermove", 160, 100);
    ponteiro(window, "pointerup", 160, 100);
    const novas = onMover.mock.calls[0][0] as Record<string, { x: number; y: number }>;
    const x = (id: string) => Number((container.querySelector(`[data-etapa="${id}"]`) as HTMLElement).getAttribute("data-x"));
    // As duas marcadas andam 60 px; as outras ficam paradas.
    expect(novas.anuncio.x - x("anuncio")).toBeGreaterThan(40);
    expect(novas.organico.x - x("organico")).toBeGreaterThan(40);
    expect(Math.abs(novas.vendas.x - x("vendas"))).toBeLessThanOrEqual(8);
  });

  it("a roda do mouse dá zoom no canvas e não deixa a página rolar (listener não passivo)", () => {
    const { container } = montar();
    const q = container.querySelector("[data-quadro-do-mapa]") as HTMLElement;
    const antes = Number(q.getAttribute("data-escala"));
    const ev = new WheelEvent("wheel", { deltaY: -100, deltaMode: 0, clientX: 300, clientY: 300, bubbles: true, cancelable: true });
    act(() => { q.dispatchEvent(ev); });
    expect(ev.defaultPrevented).toBe(true);
    expect(Number(q.getAttribute("data-escala"))).toBeGreaterThan(antes);
  });
});

describe("lab-canvas: janela (pop-up) da etapa", () => {
  function Caso() {
    const [aberta, setAberta] = useState(true);
    return aberta ? <Janela rotulo="Pulso" onFechar={() => setAberta(false)} dados={{ "data-teste-janela": "" }}><button type="button">dentro</button></Janela> : <p>fechou</p>;
  }
  it("tem role=dialog modal, fecha com Esc e clicando fora, mas não clicando dentro", () => {
    const { unmount } = render(<Caso />);
    const d = screen.getByRole("dialog", { name: "Pulso" });
    expect(d.getAttribute("aria-modal")).toBe("true");
    ponteiro(screen.getByText("dentro"), "pointerdown", 1, 1);
    expect(screen.queryByText("fechou")).toBeNull();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.getByText("fechou")).toBeTruthy();
    unmount();
    render(<Caso />);
    ponteiro(document.querySelector("[data-janela-sobreposicao]")!, "pointerdown", 1, 1);
    expect(screen.getByText("fechou")).toBeTruthy();
  });
});
