import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { agruparPorDestino, curvaDaSeta, distribuir, pontaDaSeta, posicaoDa, setasVisiveis } from "@/features/lab-canvas/layout";
import QuadroDoMapa from "@/features/lab-canvas/telas/QuadroDoMapa";
import type { EtapaDoMapa, NivelDoMapa, SetaDoMapa } from "@/features/lab-canvas/tipos";
import { modeloPorId } from "@/features/lab-canvas/templates";
import quizEN8n from "./fixtures/lab-cinza-troncos-quiz-n8n.json";
import outros from "./fixtures/lab-cinza-troncos-reais.json";
import reais from "./fixtures/lab-cinza-topologia-real.json";
class RO { observe() {} disconnect() {} unobserve() {} }
globalThis.ResizeObserver = globalThis.ResizeObserver || RO;
afterEach(cleanup);
const etapa = (id: string, x: number, y: number): EtapaDoMapa => ({ id, tipo: "pagina_vendas", titulo: id, x, y, coluna: 0, linha: 0 });
const etapas = [etapa("a",0,-250),etapa("b",0,0),etapa("c",0,250),etapa("d",800,0)];
const setas: SetaDoMapa[] = ["a","b","c"].map(de => ({id:de,de,para:"d",rotulo:de,valor:"10"}));
const nivel: NivelDoMapa = { id:"raiz",titulo:"Teste",etapas,setas,filhos:{} };
function montar(n = nivel, onApagarSeta = vi.fn()) {
  return render(<QuadroDoMapa nivel={n} selecionada={null} onClicar={() => {}} onAbrirCanvas={() => {}} onFundo={() => {}} onMover={() => {}} onApagarSeta={onApagarSeta} onMudarSeta={() => {}} chaveDoAjuste="teste" />);
}
describe("troncos por destino, somente na exibição", () => {
  it("agrupa 3 origens, preserva os dados e deduplica antes de agrupar", () => {
    const antes = structuredClone(nivel);
    const grupo = agruparPorDestino([...setas,{...setas[0],id:"duplicada"}],etapas);
    expect(grupo).toHaveLength(1);
    expect(grupo[0].setas.map(s=>s.id)).toEqual(["a","b","c"]);
    expect(grupo[0].trechos.size).toBe(3);
    expect(grupo[0].tronco.d).toContain("C");
    expect(nivel).toEqual(antes);
  });
  it("não junta destinos diferentes nem origem única; aceita lados opostos", () => {
    expect(agruparPorDestino(setas.map((s,i)=>({...s,para:etapas[i].id,de:"d"})),etapas)).toEqual([]);
    expect(agruparPorDestino(setas.slice(0,1),etapas)).toEqual([]);
    expect(agruparPorDestino(setas.slice(0,2),[etapa("a",0,0),etapa("b",1600,0),etapas[3]])[0].setas).toHaveLength(2);
  });
  it.each(["esquerda", "direita", "acima", "abaixo"])("agrupa pelo lado comum %s e ancora no meio da borda", (lado) => {
    const horizontal = lado === "esquerda" || lado === "direita";
    const sinal = lado === "esquerda" || lado === "acima" ? -1 : 1;
    const n = [etapa("d", 0, 0), ...["a", "b", "c"].map((id, i) =>
      etapa(id, horizontal ? sinal * 800 : (i - 1) * 250, horizontal ? (i - 1) * 250 : sinal * 800))];
    const grupo = agruparPorDestino(setas, n)[0];
    expect(grupo.setas).toHaveLength(3);
    const destino = posicaoDa(n[0]);
    expect(grupo.tronco.ponto(1)).toEqual(horizontal
      ? { x: sinal * (destino.w / 2 + 6), y: 0 }
      : { x: 0, y: sinal * (destino.h / 2 + 6) });
    for (const origem of n.slice(1)) {
      const t = grupo.tronco.ponto(0);
      const { x, y } = pontaDaSeta(origem, etapa("junção", t.x, t.y)).de;
      expect(grupo.trechos.get(origem.id)!.ponto(0)).toEqual({ x, y });
    }
  });
  it("aceita acima e abaixo; recusa origens encerradas em outro cartão", () => {
    expect(agruparPorDestino(setas.slice(0, 2), [etapa("a", 0, -800), etapa("b", 0, 800), etapa("d", 0, 0)])[0].setas).toHaveLength(2);
    expect(agruparPorDestino(setas.slice(0, 2), [etapa("a", -50, 0), etapa("b", -60, 0), {...etapa("d", 0, 0), largura:1000, altura:1000}])).toEqual([]);
  });
  it("deixa na curva padrão a origem cujo trecho cruza um cartão", () => {
    const grupo = agruparPorDestino(setas,[...etapas,etapa("obstaculo",220,-240)]);
    expect(grupo).toHaveLength(1);
    expect(grupo[0].setas.map(s=>s.id)).toEqual(["b","c"]);
  });
  it("renderiza 1 ponta, 3 trechos clicáveis, pílulas e seleção/Delete individual", () => {
    const apagar = vi.fn();
    const antes = structuredClone(nivel);
    const {container} = montar(nivel, apagar);
    expect(container.querySelectorAll("[data-tronco-de-setas]")).toHaveLength(1);
    expect(container.querySelectorAll("path[marker-end]")).toHaveLength(1);
    expect(container.querySelectorAll("[data-seta] [data-toque-da-seta]")).toHaveLength(3);
    expect(container.querySelectorAll("[data-rotulo-da-seta]")).toHaveLength(3);
    for (const s of setas) {
      fireEvent.pointerDown(container.querySelector(`[data-seta="${s.id}"] [data-toque-da-seta]`)!);
      expect(container.querySelector("[data-seta-ativa]")?.getAttribute("data-seta")).toBe(s.id);
      fireEvent.keyDown(window,{key:"Delete"});
      expect(apagar).toHaveBeenLastCalledWith(s.id);
    }
    fireEvent.pointerDown(container.querySelector("[data-toque-do-tronco]")!);
    expect(container.querySelector("[data-seta-ativa]")?.getAttribute("data-seta")).toBe("a");
    expect(nivel).toEqual(antes);
  });
  it.each(["rotulo", "valor"] as const)("mantém a única pílula de %s no próprio trecho e Delete individual", (campo) => {
    const n = {...nivel,setas:setas.map((s,i)=>({...s,rotulo:undefined,valor:undefined,[campo]:i===2?"Única":undefined}))};
    const grupo = agruparPorDestino(n.setas,n.etapas)[0];
    const trecho = grupo.trechos.get("c")!;
    const apagar = vi.fn();
    const {container} = montar(n, apagar);
    const pilula = container.querySelector('[data-rotulo-da-seta="c"]')!;
    const largura = Math.max(40, "Única".length * 6.4 + 18);
    expect(container.querySelectorAll("[data-rotulo-da-seta]")).toHaveLength(1);
    expect(pilula.getAttribute("transform")).toBe(`translate(${trecho.mx-largura/2}, ${trecho.my-10})`);
    expect(container.querySelector('[data-tronco-de-setas] [data-rotulo-da-seta]')).toBeNull();
    for (const alvo of [pilula, container.querySelector('[data-seta="c"] [data-toque-da-seta]')!]) {
      fireEvent.pointerDown(alvo);
      expect(container.querySelector('[data-seta-ativa]')?.getAttribute('data-seta')).toBe("c");
      fireEvent.keyDown(window,{key:"Delete"});
      expect(apagar).toHaveBeenLastCalledWith("c");
    }
    fireEvent.pointerDown(container.querySelector("[data-toque-do-tronco]")!);
    expect(container.querySelector('[data-seta-ativa]')?.getAttribute('data-seta')).toBe("a");
    fireEvent.keyDown(window,{key:"Delete"});
    expect(apagar).toHaveBeenLastCalledWith("a");
  });
  it.each(["esquerda", "direita", "acima", "abaixo"])("maximiza participantes com origens à %s e preserva excluídas", (lado) => {
    const horizontal = lado === "esquerda" || lado === "direita";
    const sinal = lado === "esquerda" || lado === "acima" ? -1 : 1;
    const origens = ["a", "b", "c", "e", "f"].map((id, i) => {
      const eixo = (i < 3 ? sinal : -sinal) * 800;
      const transversal = (i < 3 ? i - 1 : i - 3.5) * 250;
      return etapa(id, horizontal ? eixo : transversal, horizontal ? transversal : eixo);
    });
    const destino = etapa("d", 0, 0);
    // Insere o conjunto menor primeiro para não depender da ordem das setas.
    const entradas = [...origens.slice(3), ...origens.slice(0, 3)].map(e => ({ id:e.id, de:e.id, para:"d" }));
    const n = {...nivel, etapas:[...origens, destino], setas:entradas};
    const antes = structuredClone(n);
    const grupos = agruparPorDestino(n.setas, n.etapas);
    expect(grupos).toHaveLength(1);
    expect(grupos[0].setas.map(s=>s.id)).toEqual(["e", "f", "a", "b"]);
    const {container} = montar(n);
    expect(container.querySelectorAll("path[marker-end]")).toHaveLength(2);
    for (const origem of origens.filter(e => !grupos[0].setas.some(s => s.de === e.id))) {
      const pt = pontaDaSeta(origem, destino);
      const curva = curvaDaSeta(pt.de, pt.para);
      expect(container.querySelector(`[data-seta="${origem.id}"] path[marker-end]`)?.getAttribute("d")).toBe(curva.d);
    }
    expect(n).toEqual(antes);
  });
  it("GMN real tem somente criativos→Landing; Apps não tem convergências", () => {
    for (const [i, r] of reais.entries()) {
      const n = r as NivelDoMapa;
      const antes = structuredClone(n);
      const grupos = agruparPorDestino(setasVisiveis(n.setas),n.etapas);
      expect(grupos.map(g=>({para:g.para,origens:g.setas.map(s=>s.de)}))).toEqual(i===0 ? [{para:"landing_1",origens:["anuncio_1","anuncio_2","anuncio_3"]}] : []);
      const {container,unmount} = montar(n);
      expect(container.querySelectorAll("[data-tronco-de-setas]")).toHaveLength(i===0?1:0);
      for (const largura of [1440, 1920]) {
        const distribuido = distribuir(n, { w: largura, h: 800 }).nivel;
        const gruposNaTela = agruparPorDestino(distribuido.setas, distribuido.etapas);
        expect(gruposNaTela.map(g => g.setas.map(s => s.de))).toEqual(i === 0 ? [["anuncio_1", "anuncio_2", "anuncio_3"]] : []);
      }
      if (i === 0) {
        for (const s of n.setas.filter(s => s.de === "oferta_2")) {
          expect(container.querySelector(`[data-seta="${s.id}"] path[marker-end]`)).not.toBeNull();
        }
        expect(container.querySelectorAll('[data-tronco-de-setas="landing_1"] path[marker-end]')).toHaveLength(1);
        for (const id of ["anuncio_1", "anuncio_2", "anuncio_3"]) {
          expect(container.querySelector(`[data-seta="${id}__landing_1"] path[marker-end]`)).toBeNull();
        }
      }
      expect(n).toEqual(antes);
      unmount();
    }
  });
});


// Quiz/n8n: geometrias sanitizadas das cópias locais usadas no harness INF-34.
// Sem contexto, cliente, links ou dados operacionais; títulos substituídos pelos IDs.
describe("INF-34 rodada 7 — topologias reais", () => {
  it.each([1440, 1920])("troncos seguros e uma ponta por destino em %i", largura => {
    for (const r of [reais[0], ...outros, ...quizEN8n]) {
      const original = structuredClone(r);
      const n = distribuir(r as NivelDoMapa, { w: largura, h: 900 }).nivel;
      const grupos = agruparPorDestino(n.setas, n.etapas);
      const tripwire = r.nome.startsWith("Tripwire");
      const quantidade = r.nome.includes("Tráfego pago") || r.nome.includes("Cliente de Volta") ? 6
        : r.nome.includes("Atrai") || r.nome.includes("GATUM") ? 5 : r.nome.startsWith("Automação") ? 4 : 3;
      expect(grupos.map(g => ({para:g.para, origens:g.setas.length})), r.nome).toEqual(
        r.nome.startsWith("Quiz") ? [{para:"quiz",origens:3},{para:"medio",origens:2}]
          : [{para:tripwire ? "vendas" : "landing_1", origens:quantidade}],
      );
      expect(new Set(grupos.map(g => g.para)).size).toBe(grupos.length);
      const { container, unmount } = montar(n);
      for (const g of grupos) {
        const inicio = g.tronco.ponto(0), fim = g.tronco.ponto(1);
        expect(Math.hypot(inicio.x-fim.x, inicio.y-fim.y)).toBeGreaterThanOrEqual(70);
        expect(new Set(g.setas.map(s => s.para))).toEqual(new Set([g.para]));
        expect(new Set(g.setas.map(s => s.de)).size).toBeGreaterThanOrEqual(2);
        expect(container.querySelectorAll(`[data-tronco-de-setas="${g.para}"] path[marker-end]`)).toHaveLength(1);
        for (const s of g.setas) {
          expect(container.querySelector(`[data-seta="${s.id}"] path[marker-end]`)).toBeNull();
          expect(g.trechos.get(s.id)!.ponto(1)).toEqual(inicio);
        }
        for (const e of n.etapas) {
          const p = posicaoDa(e);
          expect(inicio.x >= p.x-10 && inicio.x <= p.x+p.w+10 && inicio.y >= p.y-10 && inicio.y <= p.y+p.h+10).toBe(false);
          for (const c of [g.tronco, ...g.trechos.values()]) {
            for (let i=0; i<=1024; i++) {
              const q = c.ponto(i/1024);
              expect(q.x>p.x && q.x<p.x+p.w && q.y>p.y && q.y<p.y+p.h, `${r.nome}: ${g.para} / ${e.id}`).toBe(false);
            }
          }
        }
      }
      if (r === reais[0]) {
        const g = grupos.find(g => g.para === "landing_1")!;
        const p = posicaoDa(n.etapas.find(e => e.id === "landing_1")!);
        expect(g.setas.map(s => s.de)).toEqual(["anuncio_1", "anuncio_2", "anuncio_3"]);
        expect(g.tronco.ponto(1)).toEqual({ x:p.cx, y:p.cy+p.h/2+6 });
        expect(g.tronco.ponto(0).y).toBeGreaterThan(g.tronco.ponto(1).y);
        const reel = posicaoDa(n.etapas.find(e => e.id === "anuncio_1")!);
        const ramo = g.trechos.get("anuncio_1__landing_1")!;
        expect(ramo.ponto(0).y).toBe(reel.cy + reel.h/2 + 6);
        // A tangente de saída é vertical (borda inferior), inclusive no Reel.
        const inicio = ramo.ponto(0), perto = ramo.ponto(0.00001);
        expect(Math.abs(perto.x-inicio.x)).toBeLessThan(Math.abs(perto.y-inicio.y));
        for (const s of n.setas.filter(s => s.para === "landing_1")) {
          expect(container.querySelector(`[data-seta="${s.id}"] path[marker-end]`)).toBeNull();
        }
      }
      const convergencias = [...new Set(n.setas.map(s => s.para))].filter(id => new Set(setasVisiveis(n.setas).filter(s => s.para === id).map(s => s.de)).size >= 2);
      expect(convergencias.filter(id => !grupos.some(g => g.para === id))).toEqual(tripwire ? ["up2", "up3", "membros"] : []);
      expect(r).toEqual(original);
      unmount();
    }
  });
});


describe("custo e estabilidade da busca de troncos", () => {
  it("mantém o lado e d=110 ao arrastar um pixel em torno de um empate", () => {
    const entrada = setas.slice(0, 2);
    const resultados = [-1, 0, 1].map(dy => agruparPorDestino(entrada, [
      etapa("a", -800, dy), etapa("b", 800, 0), etapa("d", 0, 0),
    ])[0]);
    expect(new Set(resultados.map(g => g.tronco.d)).size).toBe(1);
    for (const g of resultados) {
      expect(g.setas).toHaveLength(2);
      const a = g.tronco.ponto(0), b = g.tronco.ponto(1);
      expect(Math.hypot(a.x-b.x, a.y-b.y)).toBe(110);
    }
  });

  it("preserva o lado anterior quando a dominância muda na diagonal", () => {
    const cards = [etapa("a",-800,-700), etapa("b",-900,-900), etapa("d",0,0)];
    const antes = agruparPorDestino(setas.slice(0,2),cards);
    const depois = agruparPorDestino(setas.slice(0,2),cards.map(e=>e.id === "a" ? {...e,y:-701} : e),antes);
    expect(depois[0].tronco.d).toBe(antes[0].tronco.d);
    expect(depois[0].setas).toHaveLength(2);
  });

  it("processa 30 cards e 20 ligações em menos de 50 ms por chamada (média aquecida)", () => {
    const cards = Array.from({length:30}, (_, i) => etapa(String(i), (i%6)*500, Math.floor(i/6)*300));
    const ligacoes = Array.from({length:20}, (_, i) => ({id:String(i), de:String(i), para:String(25+i%5)}));
    for (let i=0; i<5; i++) agruparPorDestino(ligacoes, cards);
    const inicio = performance.now();
    for (let i=0; i<20; i++) agruparPorDestino(ligacoes, cards);
    const media = (performance.now()-inicio)/20;
    console.info(`Troncos 30 cards / 20 setas: ${media.toFixed(2)} ms/chamada`);
    expect(media).toBeLessThan(50);
  });

  it.each([1440, 1920])("verifica as convergências do modelo Quiz em %i", w => {
    const n = distribuir(modeloPorId("quiz")!.montar(), {w,h:900}).nivel;
    const grupos = agruparPorDestino(n.setas,n.etapas);
    expect(grupos.map(g=>({destino:g.para,origens:g.setas.map(s=>s.de)}))).toEqual([
      {destino:"quiz",origens:["anuncio","instagram"]},
      {destino:"medio",origens:["quiz","baixo"]},
    ]);
    const ids = new Set(grupos.flatMap(g=>g.setas.map(s=>s.id)));
    const convergencias = new Set(n.setas.filter(s=>n.setas.filter(o=>o.para===s.para).length>1).map(s=>s.para));
    expect(n.setas.filter(s=>convergencias.has(s.para)&&!ids.has(s.id))).toEqual([]);
  });
});
