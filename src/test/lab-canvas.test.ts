import { describe, expect, it } from "vitest";
import { ETAPAS } from "@/features/lab-canvas/catalogo";
import { ofertaDoProduto, produtoDaAceleriq, produtosDaAceleriq } from "@/features/lab-canvas/dono";
import { escalaParaCaber, limitesDo, celulaLivre, centroDa, encaixar, posicaoDa, caixaDoNivel, GRADE } from "@/features/lab-canvas/layout";
import { normalizarLink, aceitaQuadro, capturaDaPagina } from "@/features/lab-canvas/telas/PreviaDoSite";
import { ehCanvasDeMapa, canvasDoMapa, mapaDoCanvas } from "@/features/lab-canvas/persistencia";
import { canvasDoMapa, ehCanvasDeMapa, mapaDoCanvas, nivelNoCaminho, trocarNivel } from "@/features/lab-canvas/persistencia";
import { MODELOS, aplicarCanais, modeloPorId } from "@/features/lab-canvas/templates";
import { normalizarCanvas } from "@/lib/laboratorio/nos";
import { canvasValido } from "../../supabase/functions/laboratorio/modulos/regras";
import type { MapaDoLab } from "@/features/lab-canvas/tipos";

function mapaDe(id: string): MapaDoLab {
  const m = modeloPorId(id)!;
  return { formato: "lab-canvas-v1", modelo: id, nome: m.nome, dono: { tipo: "livre" }, oferta: { objetivo: null, produto: null, preco: null, entregas: [] }, raiz: m.montar(null) };
}

describe("lab-canvas: modelos", () => {
  it("todo modelo monta etapas válidas, setas que apontam para etapas que existem e filhos para Anúncios", () => {
    for (const m of MODELOS) {
      const n = m.montar(null);
      const ids = new Set(n.etapas.map((e) => e.id));
      expect(ids.size, m.id).toBe(n.etapas.length);
      for (const e of n.etapas) expect(ETAPAS[e.tipo], `${m.id}:${e.tipo}`).toBeTruthy();
      for (const s of n.setas) {
        expect(ids.has(s.de), `${m.id}:${s.de}`).toBe(true);
        expect(ids.has(s.para), `${m.id}:${s.para}`).toBe(true);
      }
      for (const e of n.etapas) if (ETAPAS[e.tipo].abreFilho) expect(n.filhos && n.filhos[e.id], `${m.id}:${e.id}`).toBeTruthy();
      const celulas = new Set(n.etapas.map((e) => `${e.coluna}:${e.linha}`));
      expect(celulas.size, `${m.id}: duas etapas na mesma célula`).toBe(n.etapas.length);
    }
  });

  it("tripwire segue a referência: 3 upsells com downsell embaixo, setas verdes e vermelhas, laços tracejados", () => {
    const n = modeloPorId("tripwire")!.montar(null);
    const ups = n.etapas.filter((e) => e.tipo === "upsell");
    const downs = n.etapas.filter((e) => e.tipo === "downsell");
    expect(ups).toHaveLength(3);
    expect(downs).toHaveLength(3);
    ups.forEach((u, i) => expect(downs[i].coluna).toBe(u.coluna));
    expect(n.setas.filter((s) => s.tom === "verde").map((s) => s.rotulo)).toEqual(expect.arrayContaining(["+R$ 47", "+R$ 97", "+R$ 197"]));
    expect(n.setas.filter((s) => s.tom === "vermelho")).toHaveLength(3);
    expect(n.setas.some((s) => s.tom === "tracejado" && s.de === "vendas" && s.para === "remk")).toBe(true);
    expect(n.setas.some((s) => s.tom === "tracejado" && s.de === "checkout" && s.para === "zap")).toBe(true);
  });

  it("sem dono, todo preço é marcado como exemplo; número sem fonte fica null (sem dado)", () => {
    for (const m of MODELOS) {
      const n = m.montar(null);
      for (const e of n.etapas) if (e.preco && /\d/.test(e.preco)) expect(e.exemplo, `${m.id}:${e.id}`).toBe(true);
      for (const e of n.etapas) for (const k of e.metricas || []) if (k.fonte === "sem fonte") expect(k.valor).toBeNull();
    }
  });

  it("aplicarCanais troca a 1ª coluna e liga os canais novos aos mesmos destinos", () => {
    const n = modeloPorId("tripwire")!.montar(null);
    const novo = aplicarCanais(n, ["instagram", "youtube", "anuncio"]);
    const col0 = novo.etapas.filter((e) => e.coluna === 0).map((e) => e.tipo);
    expect(col0.sort()).toEqual(["anuncio", "instagram", "youtube"]);
    expect(novo.etapas.some((e) => e.tipo === "organico")).toBe(false);
    for (const t of ["instagram_canal", "youtube_canal", "anuncio"]) expect(novo.setas.some((s) => s.de === t && s.para === "vendas")).toBe(true);
    expect(novo.filhos && novo.filhos.anuncio).toBeTruthy();
    const celulas = new Set(novo.etapas.map((e) => `${e.coluna}:${e.linha}`));
    expect(celulas.size).toBe(novo.etapas.length);
  });
});

describe("lab-canvas: dono Aceleriq (seed v2)", () => {
  it("lê os 20 produtos e preenche objetivo, produto, preço e entregas sem inventar", () => {
    const lista = produtosDaAceleriq();
    expect(lista.length).toBe(20);
    const trafego = produtoDaAceleriq("trafego-pago")!;
    const o = ofertaDoProduto(trafego)!;
    expect(o.produto).toBe(trafego.ofertas[0].nome);
    expect(o.preco).toBe("R$ 1.497/mês");
    expect(o.entregas.length).toBeGreaterThan(0);
  });

  it("preço 'Decisão do Almir' / 'pendente' aparece exatamente assim no canvas e não fica marcado como exemplo", () => {
    const comDecisao = produtosDaAceleriq().find((p) => p.ofertas[0] && /decis/i.test(p.ofertas[0].preco.status || ""));
    if (!comDecisao) return;
    const o = ofertaDoProduto(comDecisao)!;
    expect(o.preco).toBe("Decisão do Almir");
    const n = modeloPorId("tripwire")!.montar(o);
    const vendas = n.etapas.find((e) => e.id === "vendas")!;
    expect(vendas.preco).toBe("Decisão do Almir");
    expect(vendas.exemplo).toBe(false);
  });
});

describe("lab-canvas: persistência em lab_projetos.canvas", () => {
  it("vai e volta pelo canvas do Lab e passa no canvasValido da função (1 nó, 0 ligações)", () => {
    const mapa = mapaDe("tripwire");
    const canvas = canvasDoMapa(mapa);
    expect(() => canvasValido(canvas)).not.toThrow();
    const lido = normalizarCanvas(JSON.parse(JSON.stringify(canvasValido(canvas))));
    expect(ehCanvasDeMapa(lido)).toBe(true);
    const volta = mapaDoCanvas(lido)!;
    expect(volta.raiz.etapas.length).toBe(mapa.raiz.etapas.length);
    expect(volta.raiz.setas.length).toBe(mapa.raiz.setas.length);
    expect(Object.keys(volta.raiz.filhos || {})).toEqual(Object.keys(mapa.raiz.filhos || {}));
  });

  it("projeto antigo não é lido como mapa", () => {
    expect(mapaDoCanvas({ nos: [{ id: "a", tipo: "texto", x: 0, y: 0, dados: {} }], ligacoes: [], viewport: { x: 0, y: 0, zoom: 1 } } as never)).toBeNull();
  });

  it("descarta lixo: tipo desconhecido, seta para etapa que não existe", () => {
    const mapa = mapaDe("quiz");
    const sujo = JSON.parse(JSON.stringify(mapa));
    sujo.raiz.etapas.push({ id: "x", tipo: "bomba", coluna: 1, linha: 1 });
    sujo.raiz.setas.push({ id: "s", de: "quiz", para: "nao-existe" });
    const volta = mapaDoCanvas(canvasDoMapa(sujo))!;
    expect(volta.raiz.etapas.some((e) => e.id === "x")).toBe(false);
    expect(volta.raiz.setas.some((s) => s.para === "nao-existe")).toBe(false);
  });

  it("caminho de pastas: acha e troca o nível filho sem mexer no resto", () => {
    const mapa = mapaDe("tripwire");
    const filho = nivelNoCaminho(mapa.raiz, ["anuncio"])!;
    expect(filho.etapas.some((e) => e.tipo === "criativo")).toBe(true);
    const novo = trocarNivel(mapa.raiz, ["anuncio"], { ...filho, titulo: "Trocado" });
    expect(nivelNoCaminho(novo, ["anuncio"])!.titulo).toBe("Trocado");
    expect(novo.etapas).toBe(mapa.raiz.etapas);
  });
});

describe("lab-canvas: layout cabe na tela", () => {
  it("o tripwire cabe numa tela de 1440x900 sem ficar ilegível (escala >= 0,6)", () => {
    const n = modeloPorId("tripwire")!.montar(null);
    const s = escalaParaCaber({ w: 1440, h: 900 - 60 - 72 }, limitesDo(n));
    expect(s).toBeGreaterThanOrEqual(0.6);
    expect(s).toBeLessThanOrEqual(1);
  });
  it("célula livre não sobrepõe", () => {
    const n = modeloPorId("tripwire")!.montar(null);
    const c = celulaLivre(n, 0);
    expect(n.etapas.some((e) => e.coluna === c.coluna && e.linha === c.linha)).toBe(false);
  });
});

describe("lab-canvas: posição livre, encaixe e persistência do arrasto", () => {
  it("sem x/y vale a célula da grade; com x/y vale a posição livre, e o encaixe é de 16 px", () => {
    const n = modeloPorId("tripwire")!.montar(null);
    const e = n.etapas[2];
    const c0 = centroDa(e);
    expect(posicaoDa({ ...e, x: 400, y: 300 }).cx).toBe(400);
    expect(centroDa({ ...e, x: 400, y: 300 })).toEqual({ cx: 400, cy: 300 });
    expect(c0.cx).not.toBe(400);
    expect(encaixar(407)).toBe(400);
    expect(encaixar(409)).toBe(416);
    expect(GRADE).toBe(16);
  });
  it("a caixa do nível acompanha o nó arrastado para longe", () => {
    const n = modeloPorId("tripwire")!.montar(null);
    const antes = caixaDoNivel(n);
    const longe = { ...n, etapas: n.etapas.map((e, i) => (i === 0 ? { ...e, x: 3000, y: 2000 } : e)) };
    const depois = caixaDoNivel(longe);
    expect(depois.w).toBeGreaterThan(antes.w);
    expect(depois.h).toBeGreaterThan(antes.h);
  });
  it("x e y salvos voltam na leitura do canvas e valores absurdos são limitados", () => {
    const n = modeloPorId("tripwire")!.montar(null);
    const mapa = { formato: "lab-canvas-v1" as const, modelo: "tripwire", nome: "T", dono: { tipo: "livre" as const }, oferta: { objetivo: null, produto: null, preco: null, entregas: [] }, raiz: { ...n, etapas: n.etapas.map((e, i) => (i === 0 ? { ...e, x: 432, y: 288 } : i === 1 ? { ...e, x: 99999, y: -99999 } : e)) } };
    const canvas = canvasDoMapa(mapa);
    expect(ehCanvasDeMapa(canvas)).toBe(true);
    const volta = mapaDoCanvas(JSON.parse(JSON.stringify(canvas)))!;
    expect(volta.raiz.etapas[0].x).toBe(432);
    expect(volta.raiz.etapas[0].y).toBe(288);
    expect(volta.raiz.etapas[1].x).toBe(8000);
    expect(volta.raiz.etapas[1].y).toBe(-4000);
    expect(volta.raiz.etapas[2].x).toBeUndefined();
  });
});

describe("lab-canvas: link da página", () => {
  it("aceita o endereço sem https, o caminho do painel e recusa o que não é página", () => {
    expect(normalizarLink("aceleriq.com")).toBe("https://aceleriq.com/");
    expect(normalizarLink("  https://aceleriq.com/lp?x=1 ")).toBe("https://aceleriq.com/lp?x=1");
    expect(normalizarLink("/proposta/abc")).toBe(`${window.location.origin}/proposta/abc`);
    expect(normalizarLink("javascript:alert(1)")).toBeNull();
    expect(normalizarLink("mailto:a@b.com")).toBeNull();
    expect(normalizarLink("duas palavras")).toBeNull();
    expect(normalizarLink("semponto")).toBeNull();
    expect(normalizarLink("")).toBeNull();
  });
  it("só abre ao vivo o que sabemos que aceita quadro; o resto vem como imagem", () => {
    expect(aceitaQuadro("https://aceleriq.online/x")).toBe(true);
    expect(aceitaQuadro("https://lab-canvas-aceleriq-painel.almirbarrosbueno.workers.dev/")).toBe(true);
    expect(aceitaQuadro("https://aceleriq.com/")).toBe(false);
    const cap = capturaDaPagina("https://aceleriq.com/", "celular");
    expect(cap.startsWith("https://api.microlink.io/?")).toBe(true);
    expect(cap).toContain("url=https%3A%2F%2Faceleriq.com%2F");
    expect(cap).toContain("viewport.width=390");
  });
});
