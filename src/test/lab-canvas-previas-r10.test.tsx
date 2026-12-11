import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { curvaDaSeta, pontaDaSeta, posicaoDa, posicaoDoRotulo } from "@/features/lab-canvas/layout";
import CartaoDaEtapa from "@/features/lab-canvas/telas/CartaoDaEtapa";
import QuadroDoMapa from "@/features/lab-canvas/telas/QuadroDoMapa";
import type { EtapaDoMapa, NivelDoMapa } from "@/features/lab-canvas/tipos";

vi.mock("@/features/lab-canvas/telas/PaginaAoVivo", () => ({ default: () => <div data-pagina-viva="" /> }));
class RO { observe() {} disconnect() {} unobserve() {} }
globalThis.ResizeObserver = globalThis.ResizeObserver || RO;
afterEach(cleanup);
type Caixa = { x: number; y: number; w: number; h: number };
const cruza = (a: Caixa, b: Caixa) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
const caixaDo = (p: { x: number; y: number }, w = 60, h = 20): Caixa => ({ x: p.x - w / 2 - 4, y: p.y - h / 2 - 4, w: w + 8, h: h + 8 });
const curva = curvaDaSeta({ x: 0, y: 0, lado: "h" }, { x: 1000, y: 0, lado: "h" });
const pagina: EtapaDoMapa = { id: "p", tipo: "landing", titulo: "Página", coluna: 0, linha: 0 };

describe("r10: posição dos rótulos", () => {
  it("mantém exatamente o meio livre", () => {
    expect(posicaoDoRotulo(curva, [], 60, [])).toEqual({ x: curva.mx, y: curva.my, t: 0.5 });
  });
  it("desloca na curva e fica fora de todas as caixas com folga", () => {
    const caixas = [{ x: 400, y: -100, w: 200, h: 200 }, { x: 620, y: -100, w: 100, h: 200 }];
    const p = posicaoDoRotulo(curva, caixas, 60, []);
    expect(p.t).not.toBe(0.5);
    expect(p).toEqual({ ...curva.ponto(p.t), t: p.t });
    expect(caixas.some(c => cruza(caixaDo(p), c))).toBe(false);
  });
  it("evita rótulo ocupado, respeitando também altura personalizada", () => {
    const ocupados = [{ x: 470, y: -10, w: 60, h: 20 }];
    const p = posicaoDoRotulo(curva, [], 60, ocupados, 40);
    expect(p.t).not.toBe(0.5);
    expect(cruza(caixaDo(p, 60, 40), ocupados[0])).toBe(false);
  });
  it("volta ao meio quando todos os candidatos estão ocupados", () => {
    expect(posicaoDoRotulo(curva, [], 60, [{ x: -1000, y: -1000, w: 3000, h: 2000 }]).t).toBe(0.5);
  });
  it("GMN: recusou sai do cartão Site, continua sobre a seta e preserva os dados", () => {
    const etapas = ["Principal", "Site (SiteBolt)", "Checklist"].map((titulo, i) => ({ ...pagina, id: ["oferta_2", "upsell_1", "downsell_1"][i], titulo, x: 200 + i * 400, y: 200 }));
    const nivel: NivelDoMapa = { id: "gmn", titulo: "Google Meu Negócio", etapas, filhos: {}, setas: [
      { id: "sim", de: "oferta_2", para: "upsell_1", rotulo: "aceitou", tom: "verde" },
      { id: "nao", de: "oferta_2", para: "downsell_1", rotulo: "recusou", valor: "R$ 10", tom: "vermelho" },
    ] };
    const antes = structuredClone(nivel);
    const { container } = render(<QuadroDoMapa nivel={nivel} selecionada={null} onClicar={() => {}} onAbrirCanvas={() => {}} onFundo={() => {}} onMover={() => {}} chaveDoAjuste="gmn-r10" />);
    const rotulo = container.querySelector('[data-rotulo-da-seta="nao"]')!;
    const [x, y] = rotulo.getAttribute("transform")!.match(/-?\d+(?:\.\d+)?/g)!.map(Number);
    const w = Number(rotulo.querySelector("rect")!.getAttribute("width"));
    expect(cruza({ x: x - 4, y: y - 4, w: w + 8, h: 28 }, posicaoDa(etapas[1]))).toBe(false);
    const pontas = pontaDaSeta(etapas[0], etapas[2]);
    const g = curvaDaSeta(pontas.de, pontas.para);
    expect(y + 10).toBe(g.my);
    expect(x + w / 2).not.toBe(g.mx);
    expect(rotulo.textContent).toBe("recusou · R$ 10");
    expect(nivel).toEqual(antes);
  });
});

describe("r10: etiqueta de preço conta como parte do cartão", () => {
  it.each([-90, -70, -50, -30, -10, 10, 30])("recusou não cai na etiqueta de preço do cartão Site (desvio %i)", desvio => {
    const etapas = ["Principal", "Site (SiteBolt)", "Checklist"].map((titulo, i) => ({ ...pagina, id: ["oferta_2", "upsell_1", "downsell_1"][i], titulo, x: 200 + i * 400, y: i === 1 ? 200 + desvio : 200, ...(i === 1 ? { preco: "R$ 997 avulso à vista" } : {}) }));
    const nivel: NivelDoMapa = { id: "gmn", titulo: "GMN", etapas, filhos: {}, setas: [
      { id: "sim", de: "oferta_2", para: "upsell_1", rotulo: "aceitou", tom: "verde" },
      { id: "nao", de: "oferta_2", para: "downsell_1", rotulo: "recusou", tom: "vermelho" },
    ] };
    const { container } = render(<QuadroDoMapa nivel={nivel} selecionada={null} onClicar={() => {}} onAbrirCanvas={() => {}} onFundo={() => {}} onMover={() => {}} chaveDoAjuste="gmn-r10-preco" />);
    const rotulo = container.querySelector('[data-rotulo-da-seta="nao"]')!;
    const [x, y] = rotulo.getAttribute("transform")!.match(/-?\d+(?:\.\d+)?/g)!.map(Number);
    const w = Number(rotulo.querySelector("rect")!.getAttribute("width"));
    const c = posicaoDa(etapas[1]);
    expect(cruza({ x: x - 4, y: y - 4, w: w + 8, h: 28 }, { ...c, y: c.y - 16, h: c.h + 16 })).toBe(false);
  });
});

describe("r10: selo de link do perfil", () => {
  it.each([undefined, "/captura.jpg", "/propria.png"])("mostra selo na miniatura %s", imagem => {
    const { container } = render(<CartaoDaEtapa e={{ ...pagina, url: "https://perfil.test", escolhas: { link_origem: "perfil" }, imagem }} selecionada={false} temFilho={false} />);
    const selo = container.querySelector("[data-area-da-pagina] [data-selo-link-do-perfil]")!;
    expect(selo.textContent).toBe("Link do perfil");
    expect(selo.getAttribute("title")).toBe("Este endereço é o link do perfil (link da bio), não uma página própria desta etapa");
    expect(selo.className).toContain("pointer-events-none");
    expect(selo.className).not.toContain("group-hover:opacity-0");
  });
  it("em cartão estreito o selo cede ao botão Navegar no hover", () => {
    const { container } = render(<CartaoDaEtapa e={{ ...pagina, largura: 170, url: "https://perfil.test", escolhas: { link_origem: "perfil" } }} selecionada={false} temFilho={false} />);
    expect(container.querySelector("[data-selo-link-do-perfil]")!.className).toContain("group-hover:opacity-0");
  });
  it("em cartão largo o selo não some no hover", () => {
    const { container } = render(<CartaoDaEtapa e={{ ...pagina, largura: 320, url: "https://perfil.test", escolhas: { link_origem: "perfil" } }} selecionada={false} temFilho={false} />);
    expect(container.querySelector("[data-selo-link-do-perfil]")!.className).not.toContain("group-hover:opacity-0");
  });
  it.each([
    { url: "https://base.test", escolhas: { link_origem: "base" } },
    { url: "https://base.test" },
    { escolhas: { link_origem: "perfil" } },
    { url: "  ", escolhas: { link_origem: "perfil" } },
  ])("não mostra sem URL ou outra origem: %j", patch => {
    const { container } = render(<CartaoDaEtapa e={{ ...pagina, ...patch }} selecionada={false} temFilho={false} />);
    expect(container.querySelector("[data-selo-link-do-perfil]")).toBeNull();
  });
});
