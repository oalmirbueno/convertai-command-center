import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import CartaoDaEtapa from "@/features/lab-canvas/telas/CartaoDaEtapa";
import QuadroDoMapa from "@/features/lab-canvas/telas/QuadroDoMapa";
import { miniaturaDa, ProvedorDeMiniaturas } from "@/features/lab-canvas/miniaturas";
import { capaLocalDa, lerCapasLocais, type Capa } from "@/features/lab-canvas/capas-locais";
import { tamanhoDa } from "@/features/lab-canvas/layout";
import type { EtapaDoMapa, NivelDoMapa } from "@/features/lab-canvas/tipos";

vi.mock("@/features/lab-canvas/telas/PaginaAoVivo", () => ({ default: () => <div data-pagina-viva="" /> }));
class RO { observe() {} disconnect() {} unobserve() {} }
globalThis.ResizeObserver = globalThis.ResizeObserver || RO;
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const pagina: EtapaDoMapa = { id: "p", tipo: "landing", titulo: "Título inteiro de uma página com várias linhas de conteúdo", coluna: 0, linha: 0 };
const criativo: EtapaDoMapa = { ...pagina, id: "c", tipo: "criativo", escolhas: { arquivo: "/local/video.mp4" } };
const dados = { siteSugerido: "https://aceleriq.com", criativos: [] };
const capa: Capa = { projeto: "projeto", etapa: "c", arquivo: "/local/video.mp4", imagem: "/lab-capas-previa/c.jpg", origem: "texto" };
const carregar = (img: HTMLImageElement, w: number, h: number) => {
  Object.defineProperties(img, { naturalWidth: { value: w }, naturalHeight: { value: h } });
  fireEvent.load(img);
};
const cartao = (e: EtapaDoMapa) => <CartaoDaEtapa e={e} selecionada={false} temFilho={false} />;

describe("INF-34 rodada 9: prévias", () => {
  it("criativo usa raio 6, contain e a altura útil sem máscara", () => {
    const r = render(cartao({ ...criativo, imagem: "/real.jpg" }));
    const img = r.container.querySelector("img")!; carregar(img, 1080, 1350);
    const midia = img.parentElement!;
    expect(midia.dataset.raio).toBe("6"); expect(midia.style.borderRadius).toBe("6px"); expect(midia.className).toContain("rounded-md");
    expect(midia.className).not.toMatch(/rounded-full|rounded-2xl|clip/);
    expect(midia.style.clipPath).toBe(""); expect(img.style.objectFit).toBe("contain");
    expect(midia.style.height).toBe("86px"); expect(midia.parentElement!.className).toContain("py-2");
  });
  it("página mantém 16:10 como teto e encolhe a área com altura salva", () => {
    const r = render(cartao({ ...pagina, largura: 322 }));
    const area = r.container.querySelector<HTMLElement>("[data-area-da-pagina]")!;
    expect(area.className).toContain("w-full"); expect(area.className).not.toContain("flex-1");
    expect(area.dataset.proporcao).toBe("16:10"); expect(area.style.height).toBe("200px");
    const wrapper = r.container.querySelector<HTMLElement>('[data-forma="pagina"]')!;
    expect(wrapper.style.height).toBe(""); expect(wrapper.style.minHeight).toBe("196px");
    expect(r.container.querySelector("[data-titulo-do-cartao]")!.className).not.toMatch(/clamp|truncate/);
    expect(r.container.querySelector("[data-titulo-do-cartao]")!.textContent).toBe(pagina.titulo);
    expect(r.container.querySelector("[data-sinais]")).toBeNull();
    r.rerender(cartao({ ...pagina, largura: 322, altura: 140, alturaDeExibicao: 500 }));
    expect(wrapper.style.height).toBe("140px"); expect(area.style.height).toBe("200px");
    expect(area.style.flexShrink).toBe("1"); expect(area.style.minHeight).toBe("0");
    expect(area.parentElement!.className).toBe("flex h-full flex-col");
    const titulo = r.container.querySelector("[data-titulo-do-cartao]")!;
    expect(titulo.textContent).toBe(pagina.titulo);
    expect(titulo.className).not.toMatch(/clamp|truncate/);
    expect(titulo.parentElement!.className).toContain("shrink-0");
    expect(r.container.querySelector("[data-medida-do-cartao]")!.parentElement!.className).toContain("overflow-hidden");
    expect(tamanhoDa({ ...pagina, alturaDeExibicao: 350 }).h).toBe(350);
    expect(tamanhoDa({ ...pagina, altura: 180, alturaDeExibicao: 350 }).h).toBe(180);
    expect(tamanhoDa({ ...pagina, tamanho: "grande" }).h).toBe(255);
    r.rerender(cartao({ ...pagina, url: "https://site.test", imagem: "/foto.jpg" }));
    expect(r.container.querySelector("[data-imagem-nitida]")!.className).toContain("[&_img]:object-contain");
  });
  it("sem link próprio não usa site sugerido (imagem própria continua); URL do arquivo válida é própria", () => {
    for (const e of [pagina, { ...pagina, escolhas: { link_do_arquivo: "sem dado" } }]) {
      expect(miniaturaDa(e, dados)).toEqual({ tipo: "vazia", acao: "Sem página ligada" });
    }
    // Imagem própria da etapa (dado dela, não a home sugerida) continua aparecendo.
    expect(miniaturaDa({ ...pagina, imagem: "/foto.jpg" }, dados)).toEqual({ tipo: "criativo", imagem: "/foto.jpg" });
    for (const e of [{ ...pagina, url: "https://site.test/p" }, { ...pagina, escolhas: { link_do_arquivo: "site.test/p" } }]) {
      expect(miniaturaDa(e, dados)).toEqual({ tipo: "pagina", url: "https://site.test/p", sugerida: false });
    }
    const r = render(<ProvedorDeMiniaturas value={dados}>{cartao(pagina)}</ProvedorDeMiniaturas>);
    expect(r.container.querySelector('[data-miniatura="sem-pagina"]')).not.toBeNull();
    expect(r.getByText("Sem página ligada")).not.toBeNull(); expect(r.getByText("Ligar página")).not.toBeNull();
    expect(r.container.querySelector("img")).toBeNull();
  });
  it("imagem própria sem link mantém foto e sinaliza a falta de página", () => {
    const montar = (e: EtapaDoMapa) => <ProvedorDeMiniaturas value={dados}>{cartao(e)}</ProvedorDeMiniaturas>;
    const r = render(montar({ ...pagina, altura: 140, imagem: "/foto.jpg" }));
    expect(r.container.querySelector("img")!.getAttribute("src")).toBe("/foto.jpg");
    expect(r.container.querySelector("[data-selo-sem-pagina]")!.textContent).toBe("Sem página ligada");
    for (const link of [{ url: "https://site.test" }, { escolhas: { link_do_arquivo: "site.test/p" } }]) {
      r.rerender(montar({ ...pagina, imagem: "/foto.jpg", ...link }));
      expect(r.container.querySelector("img")!.getAttribute("src")).toBe("/foto.jpg");
      expect(r.container.querySelector("[data-selo-sem-pagina]")).toBeNull();
    }
  });
  it.each(["/lab-capas-previa/%2e%2e/x.jpg", "//host/lab-capas-previa/x.jpg", "/lab-capas-previa/x.jpg?q=1", "/lab-capas-previa/x.jpg#foto"])("rejeita capa insegura %s no índice e na consulta", async imagem => {
    const invalida = { ...capa, imagem };
    expect(capaLocalDa(criativo, "projeto", [invalida])).toBeUndefined();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ capas: [invalida] }), { headers: { "content-type": "application/json" } })));
    expect(await lerCapasLocais()).toEqual([]);
  });
  it("retorna o pathname normalizado da capa válida", () => {
    expect(capaLocalDa(criativo, "projeto", [{ ...capa, imagem: "/lab-capas-previa/sub/../c.jpg" }])).toBe(capa.imagem);
  });
  it("capa exige projeto, etapa e arquivo exatos e caminho da prévia", () => {
    expect(capaLocalDa(criativo, "projeto", [capa])).toBe(capa.imagem);
    expect(capaLocalDa(criativo, "outro", [capa])).toBeUndefined();
    expect(capaLocalDa({ ...criativo, id: "outro" }, "projeto", [capa])).toBeUndefined();
    expect(capaLocalDa({ ...criativo, escolhas: { arquivo: "outro.mp4" } }, "projeto", [capa])).toBeUndefined();
    expect(capaLocalDa(criativo, "projeto", [{ ...capa, imagem: "https://fora.test/c.jpg" }])).toBeUndefined();
  });
  it("índice aceita só JSON válido e ignora HTML do SPA, falha HTTP/rede e formato inválido", async () => {
    const fetcher = vi.fn(); vi.stubGlobal("fetch", fetcher);
    fetcher.mockResolvedValue(new Response("<html>SPA</html>", { headers: { "content-type": "text/html" } }));
    expect(await lerCapasLocais()).toEqual([]);
    for (const body of ["inválido", JSON.stringify({ capas: [{}] }), JSON.stringify({ outro: [] })]) {
      fetcher.mockResolvedValue(new Response(body, { headers: { "content-type": "application/json" } }));
      expect(await lerCapasLocais()).toEqual([]);
    }
    fetcher.mockRejectedValue(new Error("offline")); expect(await lerCapasLocais()).toEqual([]);
    fetcher.mockResolvedValue(new Response("{}", { status: 404 })); expect(await lerCapasLocais()).toEqual([]);
    fetcher.mockResolvedValue(new Response(JSON.stringify({ capas: [capa] }), { headers: { "content-type": "application/json; charset=utf-8" } }));
    expect(await lerCapasLocais()).toEqual([capa]);
    expect(fetcher).toHaveBeenLastCalledWith("/lab-capas-previa/indice.json", { mode: "same-origin" });
  });
  it("capa local usa a mesma mídia 9:16, respeita imagem própria e não entra em canal", () => {
    const contexto = { ...dados, capasLocais: { c: { imagem: capa.imagem, origem: capa.origem } } };
    const montar = (e: EtapaDoMapa) => <ProvedorDeMiniaturas value={contexto}>{cartao(e)}</ProvedorDeMiniaturas>;
    const r = render(montar(criativo)); const img = r.container.querySelector<HTMLImageElement>("img[data-capa-local]")!;
    expect(img.getAttribute("src")).toBe(capa.imagem); carregar(img, 1080, 1920);
    expect(img.parentElement!.dataset.proporcao).toBe("9:16");
    expect(img.parentElement!.title).toBe("Capa local da prévia: texto"); expect(img.style.objectFit).toBe("contain");
    r.rerender(montar({ ...criativo, imagem: "/propria.jpg" }));
    expect(r.container.querySelector("img")!.getAttribute("src")).toBe("/propria.jpg"); expect(r.container.querySelector("[data-capa-local]")).toBeNull();
    r.rerender(montar({ ...criativo, tipo: "anuncio" })); expect(r.container.querySelector("img")).toBeNull();
    expect(criativo.imagem).toBeUndefined();
  });
});

const pointer = (el: EventTarget, tipo: string, x: number, y: number, extra = {}) => act(() => {
  el.dispatchEvent(new MouseEvent(tipo, { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y, ...extra }));
});
it("mede conteúdo, atualiza geometria sem mover centros e nunca grava alturaDeExibicao nos callbacks", () => {
  let altura = 398;
  const observadores: { callback: ResizeObserverCallback; elementos: Element[] }[] = [];
  class Medidor {
    registro: typeof observadores[number];
    constructor(callback: ResizeObserverCallback) { this.registro = { callback, elementos: [] }; observadores.push(this.registro); }
    observe(el: Element) { this.registro.elementos.push(el); }
    disconnect() {} unobserve() {}
  }
  vi.stubGlobal("ResizeObserver", Medidor);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function(this: HTMLElement) { return this.hasAttribute("data-medida-do-cartao") ? altura : 0; });
  const nivel: NivelDoMapa = { id: "n", titulo: "Teste", etapas: [{ ...pagina, x: 200, y: 300 }, { ...pagina, id: "p2", x: 600, y: 300, altura: 180 }], setas: [{ id: "s", de: "p", para: "p2" }] };
  const antes = structuredClone(nivel);
  const onMover = vi.fn(), onMudarEtapas = vi.fn(), onDuplicar = vi.fn(), onOrganizar = vi.fn();
  const r = render(<QuadroDoMapa nivel={nivel} selecionada={null} onClicar={() => {}} onAbrirCanvas={() => {}} onFundo={() => {}} onMover={onMover} onMudarEtapas={onMudarEtapas} onDuplicar={onDuplicar} onOrganizar={onOrganizar} chaveDoAjuste="n" />);
  const no = r.container.querySelector<HTMLElement>('[data-etapa="p"]')!;
  expect(no.dataset.y).toBe("300"); expect(no.style.transform).toContain("100px"); // centro 300 - altura exibida 400/2
  altura = 448;
  act(() => observadores.filter(o => o.elementos.some(e => e.hasAttribute("data-medida-do-cartao"))).forEach(o => o.callback([], {} as ResizeObserver)));
  expect(no.style.transform).toContain("75px"); expect(no.dataset.y).toBe("300");
  pointer(no, "pointerdown", 200, 300); pointer(window, "pointermove", 230, 330); pointer(window, "pointerup", 230, 330);
  expect(onMover).toHaveBeenCalledTimes(1);
  fireEvent.click(r.container.querySelector('[data-personalizar="p"]')!);
  fireEvent.keyDown(window, { key: "d", ctrlKey: true }); expect(onDuplicar).toHaveBeenCalledWith(["p"]);
  fireEvent.click(r.container.querySelector("[data-mudar-tamanho]")!); expect(onMudarEtapas).toHaveBeenCalledWith(["p"], { tamanho: "grande", largura: undefined, altura: undefined });
  pointer(r.container.querySelector('[data-etapa="p2"]')!, "pointerdown", 600, 300, { shiftKey: true }); pointer(window, "pointerup", 600, 300);
  fireEvent.click(r.container.querySelector("[data-abrir-alinhar]")!); fireEvent.click(r.getByLabelText("Alinhar em cima"));
  expect(onMover).toHaveBeenCalledTimes(2);
  for (const [posicoes] of onMover.mock.calls) for (const pos of Object.values(posicoes)) expect(Object.keys(pos as object).sort()).toEqual(["x", "y"]);
  fireEvent.click(r.container.querySelector("[data-organizar]")!); expect(onOrganizar).toHaveBeenCalledWith();
  expect(JSON.stringify([onMover.mock.calls, onMudarEtapas.mock.calls, onDuplicar.mock.calls])).not.toContain("alturaDeExibicao");
  expect(nivel).toEqual(antes);
});
