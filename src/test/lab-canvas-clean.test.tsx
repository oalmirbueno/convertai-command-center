import CartaoDaEtapa, { temMaisAbaixo } from "@/features/lab-canvas/telas/CartaoDaEtapa";
import { AvisoDeBloqueio } from "@/features/lab-canvas/telas/PaginaAoVivo";
import { montarCamada } from "@/features/lab-canvas/funil-camada";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render } from "@testing-library/react";
import QuadroDoMapa from "@/features/lab-canvas/telas/QuadroDoMapa";
import { distribuir, caixaDoNivel, posicaoDa, rotasDasSetas, rotaDaSeta, segmentoColide, setasVisiveis } from "@/features/lab-canvas/layout";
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

  const semColisao = (rota: ReturnType<typeof rotaDaSeta>, obstaculos: EtapaDoMapa[]) => {
    expect(rota.bloqueada).toBe(false);
    expect(rota.d).not.toMatch(/NaN|Infinity/);
    for (let i = 1; i < rota.pontos.length; i++) {
      const a = rota.pontos[i - 1], b = rota.pontos[i];
      expect(a.x === b.x || a.y === b.y).toBe(true);
      for (const e of obstaculos) expect(segmentoColide(a, b, posicaoDa(e), 12)).toBe(false);
    }
  };

  it("vizinhos ignoram outras linhas fora do trajeto, sem corredor", () => {
    const outra = etapa("outra", 320, 700);
    const rota = rotaDaSeta(etapas[0], etapas[1], [...etapas, outra]);
    semColisao(rota, [etapas[2], outra]);
    expect(rota.corredor).toBe(false);
    expect(rota.pontos.every(p => p.y === 160)).toBe(true);
    expect(rota.pontos[1].x).toBe(320);
    expect(rota.my).toBe(160);
  });

  it("obstáculo na linha reta desvia pelo vão interno mais curto", () => {
    const a = etapa("a", 160, 300), b = etapa("b", 800, 300);
    const meio = etapa("meio", 480, 300), abaixo = etapa("abaixo", 480, 520);
    const acima = etapa("acima", 480, 0);
    const rota = rotaDaSeta(a, b, [a, b, meio, abaixo, acima]);
    semColisao(rota, [meio, abaixo, acima]);
    expect(rota.corredor).toBe(false);
    expect(Math.min(...rota.pontos.map(p => p.y))).toBeGreaterThan(52);
    expect(Math.max(...rota.pontos.map(p => p.y))).toBeLessThan(468);
    // INF-34 rodada 4: com um card no meio da mesma linha, a rota sai por baixo da origem; o rótulo fica no trecho final, abaixo do destino.
    expect(rota.desvioProprio).toBe(true);
    expect(rota.my).toBeGreaterThan(posicaoDa(b).y + posicaoDa(b).h);
  });

  it("leque de três destinos compartilha saída e menor tronco válido, sem mutar dados", () => {
    const es = [etapa("a", 160, 160), etapa("b", 480, 160), etapa("c", 520, 400), etapa("d", 800, 640)];
    const ss = es.slice(1).map(e => ({ id: e.id, de: "a", para: e.id }));
    const antes = JSON.stringify([es, ss]);
    const rotas = [...rotasDasSetas(es, ss).values()];
    expect(rotas).toHaveLength(3);
    for (const [i, r] of rotas.entries()) {
      semColisao(r, es.filter(e => e.id !== "a" && e.id !== ss[i].para));
      expect(r.pontos[0]).toEqual(rotas[0].pontos[0]);
      expect(r.pontos[1]).toEqual(rotas[0].pontos[1]);
    }
    expect(rotas[0].pontos[1].x).toBe(320);
    expect(JSON.stringify([es, ss])).toBe(antes);
  });

  it("várias origens compartilham x de entrada", () => {
    const es = [etapa("a", 160, 160), etapa("b", 160, 400), etapa("c", 480, 280)];
    const rotas = [...rotasDasSetas(es, [{ id: "ac", de: "a", para: "c" }, { id: "bc", de: "b", para: "c" }]).values()];
    expect(rotas[0].pontos.at(-2)?.x).toBe(rotas[1].pontos.at(-2)?.x);
    rotas.forEach((r, i) => semColisao(r, [es[1 - i]]));
  });

  it("convergência não retorna através do próprio card", () => {
    const es = [etapa("a", 160, 160), etapa("c", -160, 400), etapa("b", 480, 160)];
    const rotas = [...rotasDasSetas(es, [{ id: "ab", de: "a", para: "b" }, { id: "cb", de: "c", para: "b" }]).values()];
    for (const r of rotas) {
      expect(r.bloqueada).toBe(false);
      for (let i = 1; i < r.pontos.length; i++) {
        for (const e of es) expect(segmentoColide(r.pontos[i - 1], r.pontos[i], posicaoDa(e), 0)).toBe(false);
      }
    }
  });

  it("mesma coluna conecta pelas bordas verticais, nos dois sentidos", () => {
    const de = etapa("de", 1696, 448), para = etapa("para", 1728, 272);
    for (const [a, b] of [[de, para], [para, de]]) {
      const rota = rotaDaSeta(a, b, [a, b]);
      semColisao(rota, []);
      expect(rota.corredor).toBe(false);
      expect(rota.pontos[0].x).toBe(a.x);
      expect(rota.pontos.at(-1)?.x).toBe(b.x);
      expect(rota.pontos[1].y).toBe(360);
    }
  });

  it("destino à esquerda usa o vão, sem corredor", () => {
    const rota = rotaDaSeta(etapas[1], etapas[0], etapas);
    semColisao(rota, [etapas[2]]);
    expect(rota.corredor).toBe(false);
    expect(rota.pontos[0].x).toBe(362);
    expect(rota.pontos.at(-1)?.x).toBe(278);
  });

  it("corredor externo é último recurso e escolhe o lado mais próximo", () => {
    const a = etapa("a", 160, 300), b = etapa("b", 800, 300);
    const obstaculo = { ...etapa("o", 480, 200), altura: 400 };
    const rota = rotaDaSeta(a, b, [a, b, obstaculo]);
    semColisao(rota, [obstaculo]);
    expect(rota.corredor).toBe(true);
    expect(Math.max(...rota.pontos.map(p => p.y))).toBe(464);
    expect(rota.my).toBe(300);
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

describe("INF-34 terceira passada", () => {
  it.each([1280, 1920])("GMN: Principal → Checklist sai por baixo da Principal e passa pelo vão abaixo, sem emoldurar o Site (%ipx)", (w) => {
    const es: EtapaDoMapa[] = [
      { ...etapa("oferta_2", 0, 0), x: undefined, y: undefined, tipo: "pagina_vendas", coluna: 3 },
      { ...etapa("upsell_1", 0, 0), x: undefined, y: undefined, tipo: "upsell", coluna: 4 },
      { ...etapa("upsell_2", 0, 0), x: undefined, y: undefined, tipo: "upsell", coluna: 4, linha: 1 },
      { ...etapa("upsell_3", 0, 0), x: undefined, y: undefined, tipo: "upsell", coluna: 4, linha: 2 },
      { ...etapa("downsell_1", 0, 0), x: undefined, y: undefined, tipo: "downsell", coluna: 5 },
    ];
    const ss = es.slice(1).map(e => ({ id: e.id, de: es[0].id, para: e.id }));
    const ns = distribuir({ ...nivel, etapas: es, setas: ss }, { w, h: 800 }).nivel;
    const antes = JSON.stringify(ns);
    const rs = rotasDasSetas(ns.etapas, ss);
    const r = rs.get("downsell_1")!;
    const principal = posicaoDa(ns.etapas[0]);
    const site = posicaoDa(ns.etapas[1]);
    const checklist = posicaoDa(ns.etapas[4]);
    expect(rs.size).toBe(4);
    expect(r.desvioProprio).toBe(true);
    // sai pela borda de baixo da Principal (centro), entra pela borda de baixo do Checklist
    expect(r.pontos[0]).toEqual({ x: principal.cx, y: principal.y + principal.h + 6 });
    expect(r.pontos[r.pontos.length - 1]).toEqual({ x: checklist.cx, y: checklist.y + checklist.h + 6 });
    // o trecho horizontal fica abaixo da linha dos cards, no vão livre acima do Pulso
    const pulso = posicaoDa(ns.etapas[2]);
    const ys = r.pontos.map(p => p.y);
    expect(Math.max(...ys)).toBeGreaterThan(principal.y + principal.h);
    expect(Math.max(...ys)).toBeLessThan(pulso.y);
    // nada passa por cima do Site nem pelas laterais dele: nenhum ponto acima do topo do Site
    expect(r.pontos.every(p => p.y > site.y + site.h)).toBe(true);
    // trecho inicial separado das outras setas da Principal (que saem pela lateral direita)
    for (const [id, rota] of rs) {
      if (id === "downsell_1") continue;
      expect(rota.pontos[0]).toEqual({ x: principal.x + principal.w + 6, y: principal.cy });
    }
    // rótulo no último trecho, abaixo do Checklist, fora dele
    expect(r.my).toBeGreaterThan(checklist.y + checklist.h);
    for (const [id, rota] of rs) {
      for (const e of ns.etapas.filter(e => e.id !== es[0].id && e.id !== id)) {
        for (let i = 1; i < rota.pontos.length; i++) expect(segmentoColide(rota.pontos[i - 1], rota.pontos[i], posicaoDa(e), 8)).toBe(false);
      }
    }
    expect(JSON.stringify(ns)).toBe(antes);
  });

  it("vínculos CRM ortogonais contornam etapas intermediárias sem modificar dados", () => {
    const es = [etapa("entrada", 480, 400), etapa("principal", 800, 400), etapa("barreira", 480, 160)];
    es[0].titulo = "Entrada: oferta"; es[0].tipo = "pagina_vendas";
    es[1].titulo = "Principal: oferta"; es[1].tipo = "pagina_vendas";
    const antes = JSON.stringify(es);
    const camada = montarCamada({ etapas: es, caixa: caixaDoNivel({ ...nivel, etapas: es }), fluxos: [], aviso: false });
    expect(camada.vinculos.length).toBeGreaterThan(0);
    for (const v of camada.vinculos) {
      const no = camada.nos.find(n => n.id === `crm-${v.papel}`)!;
      const origem = { ...etapa(no.id, no.x + no.w / 2, no.y + no.h / 2), largura: no.w, altura: no.h };
      const r = rotaDaSeta(origem, es.find(e => e.id === v.etapaId)!, [origem, ...es], {}, true);
      expect(v.d).toBe(r.d);
      expect(v.d).not.toMatch(/C|NaN/);
      expect(r.pontos[0].x).toBe(origem.x);
      for (let i = 1; i < r.pontos.length; i++) {
        const a = r.pontos[i - 1], b = r.pontos[i];
        expect(a.x === b.x || a.y === b.y).toBe(true);
        for (const e of es.filter(e => e.id !== v.etapaId)) expect(segmentoColide(a, b, posicaoDa(e), 0)).toBe(false);
      }
    }
    expect(JSON.stringify(es)).toBe(antes);
  });

  it.each([[0, 171, 226, true], [54, 171, 226, false], [55, 171, 226, false], [0, 171, 171, false], [0, 171, 120, false]])("dica de rolagem (%i, %i, %i)", (top, height, total, esperado) => {
    expect(temMaisAbaixo(top, height, total)).toBe(esperado);
  });

  it("nota mostra dica sem bloquear scroll e a remove no fim, preservando tamanho e texto", () => {
    const e: EtapaDoMapa = { ...etapa("nota", 0, 0), tipo: "nota", titulo: "Dor, promessa e copy", texto: "DOR: Dor real\n\nPROMESSA: Promessa\n\nÂNGULO DE COPY: Ângulo", largura: 320, altura: 175 };
    const antes = JSON.stringify(e);
    const { container } = render(<CartaoDaEtapa e={e} selecionada={false} temFilho={false} />);
    const corpo = container.querySelector<HTMLElement>("[data-conteudo-da-nota]")!;
    Object.defineProperties(corpo, { scrollHeight: { value: 226 }, clientHeight: { value: 171 } });
    fireEvent.scroll(corpo);
    expect(container.querySelector("[data-dica-rolagem]")?.className).toContain("pointer-events-none");
    expect(container.textContent).toContain("role ↓");
    corpo.scrollTop = 55;
    fireEvent.scroll(corpo);
    expect(container.querySelector("[data-dica-rolagem]")).toBeNull();
    expect(container.querySelector<HTMLElement>('[data-forma="nota"]')!.style.height).toBe("175px");
    expect(JSON.stringify(e)).toBe(antes);
  });

  it("aviso escuro fica acima do véu e usa texto claro também fora do modo compacto", () => {
    const { container } = render(<AvisoDeBloqueio url="https://aceleriq.com" escuro motivo="bloqueado" />);
    expect(container.querySelector("[data-quadro-bloqueado]")?.className).toContain("z-[2]");
    expect(container.querySelectorAll("p")[1].className).toContain("text-[#B7BDC4]");
  });
});
