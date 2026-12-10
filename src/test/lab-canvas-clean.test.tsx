import { describe, expect, it, vi } from "vitest";
import { fireEvent, render } from "@testing-library/react";
import QuadroDoMapa from "@/features/lab-canvas/telas/QuadroDoMapa";
import { rotaDaSeta, setasVisiveis } from "@/features/lab-canvas/layout";
import type { EtapaDoMapa, NivelDoMapa, SetaDoMapa } from "@/features/lab-canvas/tipos";

class RO { observe() {} disconnect() {} unobserve() {} }
globalThis.ResizeObserver = RO;
const etapa = (id: string, x: number, y: number): EtapaDoMapa => ({ id, tipo: "espera", titulo: id, coluna: 0, linha: 0, x, y });
const etapas = [etapa("a", 160, 160), etapa("b", 480, 160), etapa("c", 480, 400)];
const setas: SetaDoMapa[] = [
  { id: "ab", de: "a", para: "b", rotulo: "Contato qualificado" },
  { id: "ba", de: "b", para: "a", rotulo: "Outra ligação" },
  { id: "ac", de: "a", para: "c", rotulo: "sim" },
];
const nivel: NivelDoMapa = { id: "raiz", titulo: "Teste", etapas, setas };
const props = { nivel, selecionada: null, onClicar: vi.fn(), onAbrirCanvas: vi.fn(), onFundo: vi.fn(), onMover: vi.fn(), chaveDoAjuste: "raiz" };

describe("INF-34: apresentação limpa, dados intactos", () => {
  it("deduplica nos dois sentidos, prefere rótulo preenchido e mantém referências e dados", () => {
    const entrada = Object.freeze([Object.freeze({ ...setas[0], rotulo: "" }), Object.freeze(setas[1]), Object.freeze(setas[2])]);
    const antes = JSON.stringify(entrada);
    const visiveis = setasVisiveis(entrada);
    expect(visiveis).toEqual([setas[1], setas[2]]);
    expect(visiveis[0]).toBe(entrada[1]);
    expect(JSON.stringify(entrada)).toBe(antes);
    expect(setasVisiveis(setas).map((s) => s.id)).toEqual(["ab", "ac"]);
    expect(setasVisiveis([])).toEqual([]);
  });

  it("renderiza um par só e mostra rótulo apenas no hover ou seleção", () => {
    const antes = JSON.stringify(nivel);
    const { container, rerender } = render(<QuadroDoMapa {...props} />);
    expect(container.querySelectorAll("[data-seta]")).toHaveLength(2);
    const rotulo = () => container.querySelector('[data-rotulo-da-seta="ab"]')!;
    expect(rotulo().getAttribute("visibility")).toBe("hidden");
    expect(container.querySelector('[data-rotulo-da-seta="ac"]')!.getAttribute("visibility")).toBe("visible");
    const seta = container.querySelector('[data-seta="ab"]')!;
    fireEvent.pointerEnter(seta);
    expect(rotulo().getAttribute("visibility")).toBe("visible");
    fireEvent.pointerLeave(seta);
    expect(rotulo().getAttribute("visibility")).toBe("hidden");
    rerender(<QuadroDoMapa {...props} selecionada="b" />);
    expect(rotulo().getAttribute("visibility")).toBe("visible");
    rerender(<QuadroDoMapa {...props} />);
    fireEvent.pointerDown(seta.querySelector("[data-toque-da-seta]")!);
    expect(rotulo().getAttribute("visibility")).toBe("visible");
    expect(container.querySelector('[data-editor-da-seta="ab"]')).not.toBeNull();
    expect(JSON.stringify(nivel)).toBe(antes);
    expect(props.onMover).not.toHaveBeenCalled();
  });

  it("canvas escuro independente do tema, grade acompanha o zoom e linhas ficam abaixo dos cards", () => {
    const { container } = render(<QuadroDoMapa {...props} />);
    const quadro = container.querySelector<HTMLElement>("[data-quadro-do-mapa]")!;
    expect(quadro.style.backgroundColor).toBe("rgb(21, 23, 26)");
    expect(quadro.style.colorScheme).toBe("dark");
    expect(quadro.style.backgroundSize).toBe("24px 24px");
    fireEvent.click(container.querySelector('[aria-label="Aumentar zoom"]')!);
    expect(parseFloat(quadro.style.backgroundSize)).toBeCloseTo(28.8);
    const svg = container.querySelector("[data-seta]")!.closest("svg")!;
    const card = container.querySelector<HTMLElement>("[data-etapa]")!;
    expect(Number(svg.style.zIndex)).toBeLessThan(Number(card.style.zIndex));
  });

  it("leque usa uma saída/tronco comum e saltos longos passam pelo corredor externo", () => {
    const ab = rotaDaSeta(etapas[0], etapas[1], etapas);
    const ac = rotaDaSeta(etapas[0], etapas[2], etapas);
    expect(ab.d.split(" L")[0]).toBe(ac.d.split(" L")[0]);
    expect(ab.mx).toBe(ac.mx);
    expect(ac.d).toContain(" Q");
    expect(ac.d).not.toContain(" C");
    const longe = etapa("d", 1120, 400);
    const rota = rotaDaSeta(etapas[0], longe, [...etapas, longe]);
    expect(rota.my).toBeLessThan(108); // acima da borda superior dos cards
    expect(rota.d).not.toMatch(/NaN|Infinity/);
  });

  it("mesma coluna usa a borda direita sem subir e voltar pelo mapa", () => {
    const de = etapa("de", 1696, 448), para = etapa("para", 1728, 272);
    const rota = rotaDaSeta(de, para, [de, para]);
    expect(rota.my).toBe(360);
    expect(rota.d).toMatch(/L1846,272$/);
    const alinhada = rotaDaSeta(de, { ...para, x: de.x }, [de, { ...para, x: de.x }]);
    expect(alinhada.my).toBe(360);
    expect(alinhada.d).not.toContain(",144");
  });

  it("preço repetido na mesma coluna vira uma etiqueta, sem mudar os cards salvos", () => {
    const n = { ...nivel, etapas: etapas.map((e) => ({ ...e, preco: "R$ 100" })) };
    const antes = JSON.stringify(n);
    const { container } = render(<QuadroDoMapa {...props} nivel={n} />);
    expect(container.querySelectorAll("[data-etiqueta-da-coluna]")).toHaveLength(1);
    expect(container.querySelectorAll("[data-preco]")).toHaveLength(1);
    expect(JSON.stringify(n)).toBe(antes);
  });
});
