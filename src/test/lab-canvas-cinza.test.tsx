import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { cleanup, fireEvent, render } from "@testing-library/react";
import QuadroDoMapa, { COR_DA_CONTAGEM, FUNDO_DO_CANVAS } from "@/features/lab-canvas/telas/QuadroDoMapa";
import { setasVisiveis } from "@/features/lab-canvas/layout";
import { caixasDasSecoes } from "@/features/lab-canvas/notas";
import type { MapaDoLab, SetaDoMapa } from "@/features/lab-canvas/tipos";
import apps from "./fixtures/funil-apps-inf27.json";

class RO { observe() {} disconnect() {} unobserve() {} }
globalThis.ResizeObserver = globalThis.ResizeObserver || RO;
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const raiz = (apps.mapa as unknown as MapaDoLab).raiz;
const montar = (setas = raiz.setas) => render(
  <QuadroDoMapa nivel={{ ...raiz, setas }} selecionada={null} onClicar={() => {}} onAbrirCanvas={() => {}} onFundo={() => {}} onMover={() => {}} chaveDoAjuste="raiz" />,
);
function luminancia(hex: string) {
  const h = hex.slice(1);
  const completo = h.length === 3 ? [...h].map((c) => c + c).join("") : h;
  const [r, g, b] = [0, 2, 4].map((i) => {
    const v = parseInt(completo.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contraste(a: string, b: string) {
  const valores = [luminancia(a), luminancia(b)].sort((x, y) => y - x);
  return (valores[0] + 0.05) / (valores[1] + 0.05);
}

describe("INF-34: canvas cinza, cartões livres e curvas sem duplicatas", () => {
  it("deduplica nos dois sentidos, prefere rótulo e preserva ordem e entrada", () => {
    const setas: SetaDoMapa[] = [
      { id: "1", de: "a", para: "b", valor: "10" },
      { id: "2", de: "b", para: "c", rotulo: "Primeira" },
      { id: "3", de: "b", para: "a", rotulo: "Preferida" },
      { id: "4", de: "a", para: "b", rotulo: "Outra" },
      { id: "5", de: "c", para: "b" },
      { id: "6", de: "c", para: "d" },
      { id: "7", de: "c", para: "d" },
    ];
    const antes = structuredClone(setas);
    setas.forEach(Object.freeze);
    Object.freeze(setas);
    expect(setasVisiveis(setas)).toEqual([setas[2], setas[1], setas[5]]);
    expect(setas).toEqual(antes);
    expect(setasVisiveis([])).toEqual([]);
  });

  it("tem fundo cinza claro e pontos que acompanham pan e zoom, sem tema escuro", () => {
    const { container } = montar();
    const quadro = container.querySelector<HTMLElement>("[data-quadro-do-mapa]")!;
    expect(FUNDO_DO_CANVAS).toBe("#C2C6CB");
    expect(quadro.style.backgroundColor).toBe("rgb(194, 198, 203)");
    expect(quadro.style.colorScheme).not.toBe("dark");
    expect(quadro.className).not.toMatch(/dark|bg-black|bg-white/);
    // O CSSOM do jsdom descarta radial-gradient; confira o CSS emitido pelo React.
    const html = renderToStaticMarkup(<QuadroDoMapa nivel={raiz} selecionada={null} onClicar={() => {}} onAbrirCanvas={() => {}} onFundo={() => {}} onMover={() => {}} chaveDoAjuste="raiz" />);
    expect(html).toContain("background-image:radial-gradient(circle, rgba(17,17,17,0.16) 1px, transparent 1px)");
    expect(quadro.style.backgroundSize).toBe("24px 24px");
    fireEvent.wheel(quadro, { deltaX: 12, deltaY: 8 });
    expect(quadro.style.backgroundPosition).toBe("-12px -8px");
    fireEvent.wheel(quadro, { deltaY: -100, ctrlKey: true });
    expect(quadro.style.backgroundSize).toBe("60px 60px");
  });

  it("mantém título, contagem e posicionamento das seções sem caixas", () => {
    const { container } = montar();
    for (const c of caixasDasSecoes(raiz.etapas)) {
      const secao = container.querySelector<HTMLElement>(`[data-secao-do-canvas="${c.secao.chave}"]`)!;
      expect(secao).not.toBeNull();
      expect(secao.className).not.toMatch(/bg-|border|shadow/);
      expect(secao.className).toContain("pointer-events-none");
      expect(secao.style.left).not.toBe("");
      expect(secao.textContent).toContain(c.secao.rotulo);
      const contagem = secao.querySelector<HTMLElement>("span > span:last-child")!;
      expect(contagem.textContent).toBe(String(c.total));
      expect(contagem.style.color).toBe("rgb(61, 66, 71)");
    }
  });

  it("desenha uma curva e um rótulo por par sem alterar os dados", () => {
    const [a, b, c] = raiz.etapas;
    const setas: SetaDoMapa[] = [
      { id: "ab", de: a.id, para: b.id },
      { id: "bc", de: b.id, para: c.id, rotulo: "Segunda" },
      { id: "ba", de: b.id, para: a.id, rotulo: "Preferida" },
      { id: "ab2", de: a.id, para: b.id, rotulo: "Duplicada" },
    ];
    const antes = structuredClone(setas);
    const { container } = montar(setas);
    expect([...container.querySelectorAll("[data-seta]")].map((e) => e.getAttribute("data-seta"))).toEqual(["ba", "bc"]);
    expect(container.querySelectorAll("[data-rotulo-da-seta]")).toHaveLength(2);
    for (const path of container.querySelectorAll("[data-seta] path")) expect(path.getAttribute("d")).toContain("C");
    expect(setas).toEqual(antes);
  });

  it("garante contraste dos títulos, contagens e pílulas em todos os tons", () => {
    expect(contraste("#111", FUNDO_DO_CANVAS)).toBeGreaterThanOrEqual(4.5);
    expect(contraste(COR_DA_CONTAGEM, FUNDO_DO_CANVAS)).toBeGreaterThanOrEqual(4.5);
    // Canal, zoom, título de grupo, título n8n e link fora dos cartões.
    for (const cor of ["#4A5057", "#3D4247", "#111", "#006100"]) {
      expect(contraste(cor, FUNDO_DO_CANVAS)).toBeGreaterThanOrEqual(4.5);
    }
    // A legenda da trilha e os controles têm painel branco próprio.
    for (const cor of ["#111", "#2B2F33", "#4A5057", "#007A00"]) {
      expect(contraste(cor, "#FFFFFF")).toBeGreaterThanOrEqual(4.5);
    }
    for (const tom of ["neutro", "verde", "vermelho", "tracejado"] as const) {
      const { container, unmount } = montar([{ id: "s", de: raiz.etapas[0].id, para: raiz.etapas[1].id, rotulo: "Valor", tom }]);
      const pilula = container.querySelector("[data-rotulo-da-seta]")!;
      expect(contraste(pilula.querySelector("text")!.getAttribute("fill")!, pilula.querySelector("rect")!.getAttribute("fill")!)).toBeGreaterThanOrEqual(4.5);
      unmount();
    }
  });
});
