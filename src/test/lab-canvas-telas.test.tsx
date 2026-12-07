import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import QuadroDoMapa from "@/features/lab-canvas/telas/QuadroDoMapa";
import GaleriaDeModelos from "@/features/lab-canvas/telas/GaleriaDeModelos";
import { modeloPorId, MODELOS } from "@/features/lab-canvas/templates";

class RO { observe() {} disconnect() {} unobserve() {} }
(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = (globalThis as unknown as { ResizeObserver?: unknown }).ResizeObserver || RO;

describe("lab-canvas: telas", () => {
  it("o canvas mostra todas as etapas, os valores nas setas, preço marcado como exemplo e abre Anúncios no duplo clique", () => {
    const n = modeloPorId("tripwire")!.montar(null);
    const onAbrir = vi.fn();
    const { container } = render(<QuadroDoMapa nivel={n} selecionada={null} onSelecionar={() => {}} onAbrir={onAbrir} onMover={() => {}} chaveDoAjuste="raiz" />);
    expect(container.querySelectorAll("[data-etapa]").length).toBe(n.etapas.length);
    expect(screen.getByText("+R$ 197")).toBeTruthy();
    expect(screen.getAllByText("exemplo").length).toBeGreaterThan(0);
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
