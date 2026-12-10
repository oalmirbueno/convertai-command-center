import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import CartaoDaEtapa, { PaginaNoCartao } from "@/features/lab-canvas/telas/CartaoDaEtapa";
import PaginaAoVivo from "@/features/lab-canvas/telas/PaginaAoVivo";
import ImagemNitida from "@/features/lab-canvas/telas/ImagemNitida";
import { caixaContida, larguraDaMidia, rotuloDaProporcao } from "@/features/lab-canvas/proporcao";
import type { EtapaDoMapa } from "@/features/lab-canvas/tipos";

const mocks = vi.hoisted(() => ({ quadro: "bloqueado", captura: { src: "blob:foto-real" as string | null, estado: "ok" as "ok" | "falhou" | "carregando" } }));
vi.mock("@/features/lab-canvas/quadro", async importOriginal => ({ ...await importOriginal<typeof import("@/features/lab-canvas/quadro")>(), useQuadroPermitido: () => ({ estado: mocks.quadro, motivo: "csp_frame_ancestors" }) }));
vi.mock("@/features/lab-canvas/ganchos-de-captura", () => ({ usePertoDaTela: () => true, useCaptura: () => mocks.captura }));
class RO { observe() {} disconnect() {} unobserve() {} }
globalThis.ResizeObserver = globalThis.ResizeObserver || RO;
beforeEach(() => { mocks.quadro = "bloqueado"; mocks.captura = { src: "blob:foto-real", estado: "ok" }; });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); });
const criativo: EtapaDoMapa = { id: "c", tipo: "criativo", titulo: "Criativo real", coluna: 0, linha: 0, imagem: "https://cdn.test/real.jpg" };
const carregar = (img: HTMLImageElement, w: number, h: number) => {
  Object.defineProperty(img, "naturalWidth", { value: w, configurable: true });
  Object.defineProperty(img, "naturalHeight", { value: h, configurable: true });
  fireEvent.load(img);
};

describe("INF-34 proporções", () => {
  it.each([[1080, 1920, "9:16"], [1080, 1350, "4:5"], [1080, 1080, "1:1"], [1920, 1080, "16:9"], [1200, 900, "4:3"], [900, 1200, "3:4"], [1910, 1000, "1.91:1"], [123, 456, "123x456"]])("%s×%s tem rótulo %s", (w, h, esperado) => {
    expect(rotuloDaProporcao(Number(w), Number(h))).toBe(esperado);
  });
  it("contain não corta nem distorce e centraliza no topo", () => {
    for (const n of [{ w: 1280, h: 800 }, { w: 1080, h: 1920 }, { w: 1920, h: 1080 }]) {
      const a = { w: 224, h: 110 }, c = caixaContida(n, a);
      expect(c.w).toBeLessThanOrEqual(a.w); expect(c.h).toBeLessThanOrEqual(a.h);
      expect(c.w / c.h).toBeCloseTo(n.w / n.h); expect(c.x).toBeCloseTo((a.w - c.w) / 2); expect(c.y).toBe(0);
    }
    expect(larguraDaMidia({ w: 1000, h: 1 }, 80, 224)).toBe(112);
    expect(larguraDaMidia({ w: 1, h: 1000 }, 80, 224)).toBe(36);
  });
});

describe("INF-34 criativos reais", () => {
  it.each([[1080, 1920, "9:16"], [1080, 1080, "1:1"], [1920, 1080, "16:9"]])("mostra %s×%s inteiro", (w, h, razao) => {
    const r = render(<CartaoDaEtapa e={criativo} selecionada={false} temFilho={false} />);
    const img = r.container.querySelector("img")!;
    carregar(img, Number(w), Number(h));
    const caixa = r.container.querySelector<HTMLElement>('[data-miniatura="criativo"]')!;
    expect(caixa.dataset.proporcao).toBe(razao); expect(img.style.objectFit).toBe("contain");
    expect(parseFloat(caixa.style.width)).toBeCloseTo(larguraDaMidia({ w: Number(w), h: Number(h) }, 78, 224));
    expect(caixa.style.height).toBe("78px");
  });
  it("erro volta ao ícone, e criativo sem imagem nunca inventa foto", () => {
    const r = render(<CartaoDaEtapa e={criativo} selecionada={false} temFilho={false} />);
    fireEvent.error(r.container.querySelector("img")!);
    expect(r.container.querySelector("img")).toBeNull();
    const fallback = r.container.querySelector("[data-imagem-falhou]")!;
    expect(fallback.getAttribute("title")).toBe("Imagem do criativo indisponível"); expect(fallback.querySelector("svg")).not.toBeNull();
    r.rerender(<CartaoDaEtapa e={{ ...criativo, imagem: null, escolhas: { arquivo: "/servidor/privado.jpg" } }} selecionada={false} temFilho={false} />);
    expect(r.container.querySelector("img")).toBeNull();
  });
  it("mídia larga e título longo: nome inteiro (sem line-clamp, regra do INF-27) e mídia na altura útil do card", () => {
    const titulo = "Criativo real com um título comprido que precisa caber no cartão";
    const r = render(<CartaoDaEtapa e={{ ...criativo, titulo }} selecionada={false} temFilho={false} />);
    carregar(r.container.querySelector("img")!, 1920, 1080);
    expect(r.container.querySelector<HTMLElement>('[data-forma="bloco"]')!.style.minHeight).toBe("104px");
    expect(r.container.querySelector<HTMLElement>('[data-miniatura="criativo"]')!.style.height).toBe("78px");
    const t = r.container.querySelector<HTMLElement>("[data-titulo-do-cartao]")!;
    expect(t.textContent).toBe(titulo); expect(t.className).not.toContain("line-clamp");
  });
  it("ImagemNitida também volta ao ícone e recupera ao trocar a fonte", () => {
    const r = render(<ImagemNitida src="https://cdn.test/expirada" lado={112} redonda fallback={<svg data-icone-original="" />} />);
    fireEvent.error(r.container.querySelector("img")!); expect(r.container.querySelector("[data-imagem-falhou] [data-icone-original]")).not.toBeNull();
    r.rerender(<ImagemNitida src="https://cdn.test/nova" lado={112} redonda />); expect(r.container.querySelector("img")).not.toBeNull();
  });
});

describe("INF-34 página no cartão", () => {
  const montar = () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(224);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(110);
    return render(<PaginaNoCartao url="https://aceleriq.com/sistemas" sugerida={false} />);
  };
  it("quadro bloqueado mostra foto sem aviso e sem recorte", () => {
    const r = montar(); const foto = r.container.querySelector('[data-previa-da-pagina="foto"]')!;
    expect(foto).not.toBeNull(); expect(foto.getAttribute("data-proporcao")).toBe("16:10");
    expect(foto.querySelector("img")!.className).toContain("object-contain"); expect(r.container.querySelector("[data-quadro-bloqueado]")).toBeNull();
    fireEvent.error(foto.querySelector("img")!); expect(r.container.querySelector('[data-previa-da-pagina="aviso"]')).not.toBeNull();
  });
  it("foto falhando mostra aviso, mas durante carga fica só spinner", () => {
    mocks.captura = { src: null, estado: "carregando" }; const r = montar();
    expect(r.container.querySelector('[data-previa-da-pagina="carregando"]')).not.toBeNull(); expect(r.container.querySelector("[data-quadro-bloqueado]")).toBeNull();
    mocks.captura = { src: null, estado: "falhou" }; r.rerender(<PaginaNoCartao url="https://aceleriq.com/sistemas" sugerida={false} />);
    expect(r.container.querySelector('[data-previa-da-pagina="aviso"]')).not.toBeNull(); expect(r.getByText("Abrir em nova aba")).not.toBeNull();
  });
  it.each(["verificando", "sem_saber"])("%s sem carregar também mostra foto", estado => {
    mocks.quadro = estado; const r = montar(); expect(r.container.querySelector('[data-previa-da-pagina="foto"]')).not.toBeNull();
  });
  it("permitido tem viewport inteiro contido; prazo sem load cai na foto", () => {
    vi.useFakeTimers(); mocks.quadro = "permite"; const r = montar(); const iframe = r.container.querySelector("iframe")!;
    expect(iframe.style.width).toBe("1280px"); expect(iframe.style.height).toBe("800px");
    expect(iframe.style.transform).toBe(`scale(${110 / 800})`); expect(parseFloat(iframe.style.left)).toBeCloseTo((224 - 1280 * 110 / 800) / 2);
    expect(r.container.querySelector('[data-previa-da-pagina="vivo"]')).not.toBeNull();
    act(() => vi.advanceTimersByTime(30000)); expect(r.container.querySelector('[data-previa-da-pagina="foto"]')).not.toBeNull();
  });
  it("Navegar deixa iframe interativo após carregar", () => {
    mocks.quadro = "permite"; const r = montar(); const iframe = r.container.querySelector("iframe")!; fireEvent.load(iframe);
    expect(iframe.style.pointerEvents).toBe("none"); fireEvent.click(r.getByText("Navegar")); expect(iframe.style.pointerEvents).toBe("auto");
  });
  it("outras telas mantêm comportamento e geometria anterior", () => {
    mocks.quadro = "permite";
    const r = render(<PaginaAoVivo url="https://site.test" largura={224} altura={400} />);
    expect(r.container.querySelector("[data-previa-da-pagina]")).toBeNull();
    expect(r.container.querySelector("iframe")!.style.height).toBe(`${Math.ceil(400 / (224 / 1280))}px`);
  });
});
