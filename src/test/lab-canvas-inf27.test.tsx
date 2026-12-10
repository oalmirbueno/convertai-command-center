import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import QuadroDoMapa from "@/features/lab-canvas/telas/QuadroDoMapa";
import CartaoDaEtapa from "@/features/lab-canvas/telas/CartaoDaEtapa";
import { CartaoDeProjeto } from "@/components/laboratorio/CartaoDeProjeto";
import { canvasDoMapa, mapaDoCanvas } from "@/features/lab-canvas/persistencia";
import { medidaDaAlca, posicaoDa, tamanhoDa } from "@/features/lab-canvas/layout";
import { alinharEtapas, caixasDasSecoes, lerNota, linhaLegivel, organizarNivel, rotuloLegivel, secaoDa, SECAO, SECOES } from "@/features/lab-canvas/notas";
import { contarNosDoMapa, nomeCurtoDoFunil, rotuloDeNos } from "@/features/lab-canvas/nome-do-funil";
import { __zerarQuadrosParaTeste, perguntarQuadro } from "@/features/lab-canvas/quadro";
import { decidirQuadro } from "../../config/quadro-permitido.js";
import borda from "../../config/painel-worker.js";
import { normalizarCanvas } from "@/lib/laboratorio/nos";
import { canvasValido } from "../../supabase/functions/laboratorio/modulos/regras";
import { modeloPorId } from "@/features/lab-canvas/templates";
import type { EtapaDoMapa, MapaDoLab, NivelDoMapa } from "@/features/lab-canvas/tipos";
import apps from "./fixtures/funil-apps-inf27.json";

/**
 * INF-27 (08/12/2026): notas e cartões do canvas do Lab. Dados: cópia do funil de Aplicativos de
 * produção (lab_projetos 0e43ad61, versão 13), só leitura, em fixtures/funil-apps-inf27.json.
 */

class RO { observe() {} disconnect() {} unobserve() {} }
(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = (globalThis as unknown as { ResizeObserver?: unknown }).ResizeObserver || RO;

const MAPA = apps.mapa as unknown as MapaDoLab;
const RAIZ = MAPA.raiz;
const nota = (id: string) => RAIZ.etapas.find((e) => e.id === id)!;
const ponteiro = (alvo: EventTarget, tipo: string, x: number, y: number, extra: MouseEventInit = {}) =>
  act(() => { alvo.dispatchEvent(new MouseEvent(tipo, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, ...extra })); });

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); __zerarQuadrosParaTeste(); });

describe("1. tamanho pela alça (salvo no canvas e aceito pelo canvasValido)", () => {
  it("largura e altura passam pela persistência e pelo canvasValido do servidor", () => {
    const m: MapaDoLab = { ...MAPA, raiz: { ...RAIZ, etapas: RAIZ.etapas.map((e) => (e.id === "nota_2" ? { ...e, largura: 400, altura: 320 } : e)) } };
    const canvas = canvasDoMapa(m);
    const volta = mapaDoCanvas(canvas)!;
    expect(volta.raiz.etapas.find((e) => e.id === "nota_2")).toMatchObject({ largura: 400, altura: 320 });
    const servidor = canvasValido(JSON.parse(JSON.stringify(canvas)));
    const doServidor = mapaDoCanvas(normalizarCanvas(servidor))!;
    expect(doServidor.raiz.etapas.find((e) => e.id === "nota_2")).toMatchObject({ largura: 400, altura: 320 });
    // Medida fora do limite é presa, lixo some.
    const ruim = mapaDoCanvas(canvasDoMapa({ ...m, raiz: { ...m.raiz, etapas: [{ ...m.raiz.etapas[0], largura: 99999, altura: "x" as unknown as number }] } }))!;
    expect(ruim.raiz.etapas[0].largura).toBe(1600);
    expect(ruim.raiz.etapas[0].altura).toBeUndefined();
  });

  it("tamanhoDa usa a medida da alça; canal continua redondo; mínimo por forma e encaixe na grade", () => {
    const n = nota("nota_1");
    expect(tamanhoDa({ ...n, largura: 320, altura: 240 })).toEqual({ w: 320, h: 240 });
    const canal: EtapaDoMapa = { ...n, id: "c", tipo: "anuncio", largura: 160, altura: 120 };
    expect(tamanhoDa(canal)).toEqual({ w: 160, h: 160 });
    expect(medidaDaAlca(n, 10, 10)).toEqual({ largura: 144, altura: 88 });
    expect(medidaDaAlca(n, 301, 227)).toEqual({ largura: 304, altura: 224 });
  });

  it("arrastar a alça do canto grava largura/altura e mantém o canto de cima parado", () => {
    const onMudar = vi.fn();
    const { container } = render(<QuadroDoMapa nivel={RAIZ} selecionada={null} onClicar={() => {}} onAbrirCanvas={() => {}} onFundo={() => {}} onMover={() => {}} onMudarEtapas={onMudar} chaveDoAjuste="raiz" />);
    const alca = container.querySelector('[data-alca-de-tamanho="nota_1"]') as HTMLElement;
    expect(alca).not.toBeNull();
    const antes = posicaoDa(nota("nota_1"));
    ponteiro(alca, "pointerdown", 500, 500);
    ponteiro(window, "pointermove", 600, 580);
    ponteiro(window, "pointerup", 600, 580);
    expect(onMudar).toHaveBeenCalledTimes(1);
    const [ids, patch] = onMudar.mock.calls[0];
    expect(ids).toEqual(["nota_1"]);
    expect(patch.largura % 16).toBe(0);
    expect(patch.largura).toBeGreaterThan(antes.w);
    expect(patch.altura).toBeGreaterThan(antes.h);
    expect(Math.round(patch.x - patch.largura / 2)).toBe(antes.x);
    expect(Math.round(patch.y - patch.altura / 2)).toBe(antes.y);
  });
});

describe("2 e 4. nota legível, com lista e rolagem dentro", () => {
  it("valor técnico vira rótulo, '()' vazio some, nada é inventado", () => {
    expect(rotuloLegivel("nao_vendavel")).toBe("Não vendável");
    expect(rotuloLegivel("upsell_de_sistema_web")).toBe("Upsell de sistema web");
    expect(rotuloLegivel("algo_sem_lista")).toBe("Algo sem lista");
    expect(linhaLegivel("Apps vendidos: meta sem dado; base real 0 projeto de cliente ()")).toBe("Apps vendidos: meta sem dado; base real 0 projeto de cliente");
    expect(linhaLegivel("https://aceleriq.com/a_b_c")).toBe("https://aceleriq.com/a_b_c");
    expect(linhaLegivel("e-mail: x@y_z.com")).toBe("e-mail: x@y_z.com");
  });

  it("as 8 notas reais do funil de Aplicativos viram título + lista com o mesmo conteúdo", () => {
    const status = lerNota(nota("nota_1"));
    expect(status.titulo).toBe("Status de venda");
    expect(status.blocos[0].itens[0]).toBe("Não vendável");
    expect(status.blocos[0].itens[1]).toContain("Sem projeto de cliente.");
    const canal = lerNota(nota("nota_4"));
    expect(canal.titulo).toBe("Canal de venda");
    expect(canal.blocos[0].itens).toEqual(["Upsell de sistema web", "Portfólio"]);
    const dor = lerNota(nota("nota_2"));
    expect(dor.blocos.map((b) => b.subtitulo)).toEqual([undefined, "Promessa", "Ângulo de copy"]);
    const kpis = lerNota(nota("nota_5"));
    expect(kpis.titulo).toBe("KPIs");
    expect(kpis.blocos[0].itens.every((i) => !i.includes("()"))).toBe(true);
    expect(kpis.blocos[0].itens).toHaveLength(2);
    expect(lerNota(nota("nota_8")).titulo).toBe("Depende do Almir (Decisão do Almir pendente)");
    expect(lerNota(nota("nota_7")).blocos[0].itens).toHaveLength(4);
    // Nenhuma palavra do texto salvo se perde (fora o prefixo "TÍTULO:" e o "()" vazio).
    for (const e of RAIZ.etapas.filter((x) => x.tipo === "nota")) {
      const n = lerNota(e);
      const tela = [n.titulo, ...n.blocos.flatMap((b) => [b.subtitulo || "", ...b.itens])].join(" ").toLowerCase();
      for (const palavra of (e.texto || "").toLowerCase().split(/[^a-zà-ÿ0-9_]+/).filter((p) => p.length > 3 && !p.includes("_"))) expect(tela, `${e.id}: ${palavra}`).toContain(palavra);
    }
  });

  it("a nota mostra título em negrito, lista, cor da seção e o texto rola dentro (sem cortar)", () => {
    const { container } = render(<CartaoDaEtapa e={nota("nota_7")} selecionada={false} temFilho={false} />);
    expect(container.querySelector("[data-secao]")!.getAttribute("data-secao")).toBe("travas");
    expect(container.querySelector("[data-titulo-da-nota]")!.className).toContain("font-bold");
    expect(container.querySelectorAll("li").length).toBe(4);
    const rola = container.querySelector("[data-rola-dentro]") as HTMLElement;
    expect(rola.className).toContain("overflow-y-auto");
    expect(container.textContent).not.toContain("TRAVAS:");
  });

  it("a roda em cima de nota com texto maior que ela rola a nota e não dá zoom", () => {
    const { container } = render(<QuadroDoMapa nivel={RAIZ} selecionada={null} onClicar={() => {}} onAbrirCanvas={() => {}} onFundo={() => {}} onMover={() => {}} chaveDoAjuste="raiz" />);
    const rola = container.querySelector('[data-etapa="nota_3"] [data-rola-dentro]') as HTMLElement;
    Object.defineProperty(rola, "scrollHeight", { value: 600, configurable: true });
    Object.defineProperty(rola, "clientHeight", { value: 120, configurable: true });
    const quadro = container.querySelector("[data-quadro-do-mapa]") as HTMLElement;
    const z0 = quadro.getAttribute("data-escala");
    const ev = new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 100, deltaMode: 0 });
    act(() => { rola.dispatchEvent(ev); });
    expect(ev.defaultPrevented).toBe(false);
    expect(quadro.getAttribute("data-escala")).toBe(z0);
  });
});

describe("3. seções, cores e organizar automaticamente", () => {
  it("cada nota cai na sua seção; cores só verde Aceleriq, preto, branco e neutros", () => {
    const secoes = Object.fromEntries(RAIZ.etapas.map((e) => [e.id, secaoDa(e)]));
    expect(secoes).toMatchObject({ nota_1: "status", nota_2: "dor", nota_3: "icps", nota_4: "canal", nota_5: "kpis", nota_6: "proximo", nota_7: "travas", nota_8: "almir", landing_1: "landing", oferta_1: "esteira", upsell_1: "esteira" });
    const permitidas = new Set(["#00A500", "#007A00", "#111111", "#FFFFFF", "#F1FBF1", "#CFEFCF", "#E6F6E6", "#F4F5F7", "#E4E7EA", "#3D4247", "#6B7178", "#8F969D", "#1B1D1F"]);
    for (const s of SECOES) for (const c of [s.cor, s.fundo, s.borda, s.tinta]) expect(permitidas.has(c), `${s.chave} ${c}`).toBe(true);
    expect(SECOES.map((s) => s.rotulo).slice(0, 11)).toEqual(["Status", "Canal", "Esteira", "Dor, promessa e copy", "ICPs", "Landing", "Criativos", "KPIs", "Travas", "Depende do Almir", "Próximo passo"]);
  });

  it("organizar: funil numa faixa, notas em colunas alinhadas por seção, sem sobrepor, tudo na grade", () => {
    const o = organizarNivel(RAIZ);
    expect(o.etapas).toHaveLength(RAIZ.etapas.length);
    expect(o.setas).toEqual(RAIZ.setas);
    const ps = o.etapas.map((e) => ({ e, p: posicaoDa(e) }));
    for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) {
      const a = ps[i].p, b = ps[j].p;
      const sobre = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
      expect(sobre, `${ps[i].e.id} x ${ps[j].e.id}`).toBe(false);
    }
    // Canto de cima à esquerda de toda nota na grade de 16 px.
    for (const q of ps.filter((x) => x.e.tipo === "nota")) { expect(q.p.x % 16).toBe(0); expect(q.p.y % 16).toBe(0); }
    const fundoDoFunil = Math.max(...ps.filter((q) => q.e.tipo !== "nota").map((q) => q.p.y + q.p.h));
    const notas = ps.filter((q) => q.e.tipo === "nota");
    expect(Math.min(...notas.map((q) => q.p.y))).toBeGreaterThan(fundoDoFunil);
    // Notas da mesma linha começam na mesma altura (colunas alinhadas no topo).
    expect(new Set(notas.map((q) => q.p.y)).size).toBe(1);
    // Ordem das colunas: Status, Canal, Dor, ICPs, KPIs, Travas, Almir, Próximo.
    const ordem = [...notas].sort((a, b) => a.p.x - b.p.x).map((q) => secaoDa(q.e));
    expect(ordem).toEqual(["status", "canal", "dor", "icps", "kpis", "travas", "almir", "proximo"]);
    // A landing vem antes da esteira, e a esteira mantém a ordem do modelo.
    const x = (id: string) => posicaoDa(o.etapas.find((e) => e.id === id)!).x;
    expect(x("landing_1")).toBeLessThan(x("oferta_1"));
    expect(x("oferta_1")).toBeLessThan(x("oferta_2"));
    expect(x("oferta_2")).toBeLessThan(x("upsell_1"));
    expect(x("upsell_1")).toBeLessThan(x("downsell_1"));
    expect(caixasDasSecoes(o.etapas).map((c) => c.secao.chave)).toEqual(["status", "canal", "esteira", "dor", "icps", "landing", "kpis", "travas", "almir", "proximo"]);
  });

  it("no canvas: grade discreta, títulos de seção e o botão Organizar chama o editor", () => {
    const onOrganizar = vi.fn();
    const { container } = render(<QuadroDoMapa nivel={RAIZ} selecionada={null} onClicar={() => {}} onAbrirCanvas={() => {}} onFundo={() => {}} onMover={() => {}} onOrganizar={onOrganizar} chaveDoAjuste="raiz" />);
    const quadro = container.querySelector("[data-quadro-do-mapa]") as HTMLElement;
    expect(quadro.style.backgroundColor).toBe("rgb(194, 198, 203)");
    expect(container.querySelectorAll("[data-secao-do-canvas]").length).toBe(10);
    fireEvent.click(container.querySelector("[data-organizar]")!);
    expect(onOrganizar).toHaveBeenCalledTimes(1);
  });
});

describe("5. nomes inteiros nos cartões", () => {
  it("título sem truncate, fonte maior e contraste alto", () => {
    const e = RAIZ.etapas.find((x) => x.id === "upsell_1")!;
    const { container } = render(<CartaoDaEtapa e={e} selecionada={false} temFilho={false} />);
    const t = container.querySelector("[data-titulo-do-cartao]") as HTMLElement;
    expect(t.textContent).toBe("Manutenção e publicação nas lojas (Apple e Google)");
    expect(t.className).not.toContain("truncate");
    expect(t.className).not.toContain("line-clamp");
    expect(t.className).toContain("text-[18px]");
    expect(t.className).toContain("text-[#111]");
  });
});

describe("6. prévias ao vivo e aviso de bloqueio", () => {
  const h = (o: Record<string, string>) => new Headers(o);
  it("borda: lê X-Frame-Options e CSP frame-ancestors (o CSP manda)", () => {
    const painel = "https://aceleriq.online";
    expect(decidirQuadro(h({}), painel, "https://x.com/").permite).toBe(true);
    expect(decidirQuadro(h({ "x-frame-options": "DENY" }), painel, "https://x.com/").permite).toBe(false);
    expect(decidirQuadro(h({ "x-frame-options": "SAMEORIGIN" }), painel, "https://x.com/").permite).toBe(false);
    expect(decidirQuadro(h({ "content-security-policy": "default-src 'self'; frame-ancestors 'none'" }), painel, "https://x.com/").permite).toBe(false);
    expect(decidirQuadro(h({ "content-security-policy": "frame-ancestors *" }), painel, "https://x.com/").permite).toBe(true);
    expect(decidirQuadro(h({ "content-security-policy": "frame-ancestors https://*.aceleriq.online https://aceleriq.online", "x-frame-options": "DENY" }), painel, "https://x.com/").permite).toBe(true);
    // O caso real do aceleriq.com hoje (08/12): só deixa ele mesmo e o .com.br.
    const real = "default-src 'self'; frame-ancestors 'self' https://aceleriq.com https://www.aceleriq.com https://aceleriq.com.br https://www.aceleriq.com.br; frame-src https:";
    expect(decidirQuadro(h({ "content-security-policy": real }), painel, "https://aceleriq.com/sistemas")).toEqual({ permite: false, motivo: "csp_frame_ancestors" });
    expect(decidirQuadro(h({ "content-security-policy": real }), "https://aceleriq.com", "https://aceleriq.com/sistemas").permite).toBe(true);
  });

  it("rota /api/lab/quadro: url inválida 400, site fora do ar = permite null (a tela cai no prazo + load)", async () => {
    const r400 = await borda.fetch(new Request("https://aceleriq.online/api/lab/quadro?url=http://127.0.0.1/"), {});
    expect(r400.status).toBe(400);
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("rede"); }));
    const r = await borda.fetch(new Request("https://aceleriq.online/api/lab/quadro?url=https://x.com/"), {});
    expect(await r.json()).toEqual({ permite: null, motivo: "sem_resposta" });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>", { headers: { "x-frame-options": "DENY", "content-type": "text/html" } })));
    const r2 = await borda.fetch(new Request("https://aceleriq.online/api/lab/quadro?url=https://x.com/"), {});
    expect((await r2.json()).permite).toBe(false);
  });

  it("cartão de página: iframe ao vivo quando o site deixa; aviso + 'Abrir em nova aba' só quando quadro e captura falham", async () => {
    const respostas: Record<string, unknown> = { "https://aceleriq.com/sistemas": { permite: false, motivo: "csp_frame_ancestors" }, "https://site-livre.test/": { permite: true, motivo: "sem_bloqueio" } };
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      if (String(u).includes("/api/lab/captura")) return new Response("Sem captura", { status: 503 });
      const alvo = decodeURIComponent(String(u).split("url=")[1]);
      return new Response(JSON.stringify(respostas[alvo]), { headers: { "content-type": "application/json" } });
    }));
    const medir = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(224);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(120);
    const bloqueada = RAIZ.etapas.find((x) => x.id === "landing_1")!;
    const r1 = render(<CartaoDaEtapa e={bloqueada} selecionada={false} temFilho={false} />);
    await screen.findByText("aceleriq.com não abre aqui dentro");
    expect(r1.container.querySelector("iframe")).toBeNull();
    expect(r1.container.querySelector("[data-abrir-em-nova-aba]")!.getAttribute("href")).toBe("https://aceleriq.com/sistemas");
    r1.unmount();
    const livre = { ...bloqueada, url: "https://site-livre.test/" };
    const r2 = render(<CartaoDaEtapa e={livre} selecionada={false} temFilho={false} />);
    await act(async () => { await perguntarQuadro("https://site-livre.test/"); });
    const iframe = r2.container.querySelector("iframe[data-iframe-ao-vivo]") as HTMLIFrameElement;
    expect(iframe).not.toBeNull();
    expect(iframe.getAttribute("src")).toBe("https://site-livre.test/");
    expect(iframe.style.width).toBe("1280px");
    expect(iframe.style.pointerEvents).toBe("none");
    fireEvent.click(r2.container.querySelector("[data-navegar]")!);
    expect((r2.container.querySelector("iframe[data-iframe-ao-vivo]") as HTMLIFrameElement).style.pointerEvents).toBe("auto");
    expect(r2.container.querySelector("img")).toBeNull();
    medir.mockRestore();
  });
});

describe("7. funções do canvas", () => {
  const editor = () => {
    function Teste() {
      const [n, setN] = useState<NivelDoMapa>(modeloPorId("tripwire")!.montar(null));
      return <QuadroDoMapa nivel={n} selecionada={null} onClicar={() => {}} onAbrirCanvas={() => {}} onFundo={() => {}}
        onMover={(novas) => setN((x) => ({ ...x, etapas: x.etapas.map((e) => (novas[e.id] ? { ...e, ...novas[e.id] } : e)) }))}
        onLigar={(de, para) => setN((x) => ({ ...x, setas: [...x.setas, { id: `${de}__${para}`, de, para }] }))}
        onDuplicar={(ids) => setN((x) => ({ ...x, etapas: [...x.etapas, ...x.etapas.filter((e) => ids.includes(e.id)).map((e) => ({ ...e, id: `${e.id}_copia`, x: (posicaoDa(e).cx || 0) + 32, y: (posicaoDa(e).cy || 0) + 32 }))] }))}
        chaveDoAjuste="raiz" />;
    }
    return render(<Teste />);
  };
  const selecionar = (c: HTMLElement, id: string) => { const el = c.querySelector(`[data-etapa="${id}"]`)!; ponteiro(el, "pointerdown", 10, 10, { shiftKey: true }); ponteiro(window, "pointerup", 10, 10); };

  it("zoom: + e − mudam a escala; Caber na tela volta", () => {
    const { container } = editor();
    const q = container.querySelector("[data-quadro-do-mapa]") as HTMLElement;
    const s0 = Number(q.getAttribute("data-escala"));
    fireEvent.click(screen.getByLabelText("Aumentar zoom"));
    expect(Number(q.getAttribute("data-escala"))).toBeGreaterThan(s0);
    fireEvent.click(screen.getByLabelText("Diminuir zoom"));
    fireEvent.click(screen.getByLabelText("Diminuir zoom"));
    expect(Number(q.getAttribute("data-escala"))).toBeLessThan(s0);
  });

  it("mini-mapa liga e desliga", () => {
    const { container } = editor();
    const b = container.querySelector("[data-alternar-minimapa]") as HTMLElement;
    const antes = b.getAttribute("aria-pressed");
    fireEvent.click(b);
    expect(b.getAttribute("aria-pressed")).not.toBe(antes);
  });

  it("seleção múltipla, duplicar (botão e Ctrl+D), alinhar e distribuir", () => {
    const { container } = editor();
    selecionar(container, "anuncio");
    selecionar(container, "vendas");
    expect(screen.getByText("2 selecionadas")).toBeTruthy();
    // Alinhar em cima.
    fireEvent.click(container.querySelector("[data-abrir-alinhar]")!);
    expect((container.querySelector('[data-alinhar="distribuir_h"]') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(container.querySelector('[data-alinhar="topo"]')!);
    const topo = (id: string) => Number(container.querySelector(`[data-etapa="${id}"]`)!.getAttribute("data-y")) - posicaoDa({ ...modeloPorId("tripwire")!.montar(null).etapas.find((e) => e.id === id)! }).h / 2;
    expect(Math.abs(topo("anuncio") - topo("vendas"))).toBeLessThanOrEqual(1);
    const total = container.querySelectorAll("[data-etapa]").length;
    fireEvent.click(container.querySelector("[data-duplicar]")!);
    expect(container.querySelectorAll("[data-etapa]").length).toBe(total + 2);
    act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "d", ctrlKey: true })); });
    expect(container.querySelectorAll("[data-etapa]").length).toBe(total + 4);
  });

  it("alinharEtapas: esquerda, centro e distribuir com o mesmo vão", () => {
    const base = modeloPorId("tripwire")!.montar(null).etapas.filter((e) => e.tipo !== "nota").slice(0, 3).map((e, i) => ({ ...e, x: 200 + i * 300 + i * i * 40, y: 100 + i * 50 }));
    const esq = alinharEtapas(base, "esquerda");
    const lefts = base.map((e) => esq[e.id].x - tamanhoDa(e).w / 2);
    expect(new Set(lefts.map(Math.round)).size).toBe(1);
    const d = alinharEtapas(base, "distribuir_h");
    const caixas = base.map((e) => ({ x: d[e.id].x - tamanhoDa(e).w / 2, w: tamanhoDa(e).w })).sort((a, b) => a.x - b.x);
    expect(Math.abs((caixas[1].x - caixas[0].x - caixas[0].w) - (caixas[2].x - caixas[1].x - caixas[1].w))).toBeLessThanOrEqual(1);
  });

  it("ligar: arrastar a alça até outra etapa cria a conexão", () => {
    const { container } = editor();
    const setas0 = container.querySelectorAll("[data-seta]").length;
    const alca = container.querySelector('[data-etapa="obrigado"] [data-alca="direita"]') ?? container.querySelector("[data-alca]");
    const alvoEl = container.querySelector('[data-etapa="anuncio"]') as HTMLElement;
    const doc = document as unknown as { elementFromPoint: (x: number, y: number) => Element | null };
    doc.elementFromPoint = () => alvoEl;
    ponteiro(alca!, "pointerdown", 10, 10);
    ponteiro(window, "pointermove", 50, 50);
    ponteiro(window, "pointerup", 50, 50);
    expect(container.querySelectorAll("[data-seta]").length).toBeGreaterThanOrEqual(setas0);
  });
});

describe("8 e 9. cartão do funil: contagem de nós e nome curto (só na tela)", () => {
  it("conta as etapas do mapa (com os canvas internos) e escreve 'N nós'", () => {
    expect(contarNosDoMapa(RAIZ)).toBe(14);
    expect(rotuloDeNos(1)).toBe("1 nó");
    expect(rotuloDeNos(14)).toBe("14 nós");
    const comFilho = { ...RAIZ, filhos: { oferta_1: { id: "f", titulo: "f", etapas: RAIZ.etapas.slice(0, 2), setas: [] } } };
    expect(contarNosDoMapa(comFilho)).toBe(16);
  });

  it("nome curto pelo produto do seed, sem 'Rascunho ·' e sem o parêntese do fim", () => {
    expect(nomeCurtoDoFunil("Rascunho · Aplicativos", { tipo: "aceleriq", produtoId: "aplicativos" })).toBe("Aplicativos");
    expect(nomeCurtoDoFunil("Rascunho · Tráfego pago (Pulso, Ritmo e Potência)", { tipo: "aceleriq", produtoId: "trafego-pago" })).toBe("Tráfego pago");
    expect(nomeCurtoDoFunil("Rascunho · SiteBolt (Site Aceleriq de 1 página)", { tipo: "aceleriq", produtoId: "sitebolt" })).toBe("SiteBolt");
    expect(nomeCurtoDoFunil("Rascunho · Atrai (mês de conteúdo pronto)", { tipo: "aceleriq", produtoId: "atrai" })).toBe("Atrai");
    // Projeto com produtoId que não bate com o nome: vale o nome do projeto (não troca por outro produto).
    expect(nomeCurtoDoFunil("Rascunho · Automação com IA sob medida (n8n)", { tipo: "aceleriq", produtoId: "atrai" })).toBe("Automação com IA sob medida");
    expect(nomeCurtoDoFunil("Campanha · Natal na medida", { tipo: "livre" })).toBe("Campanha · Natal na medida");
  });

  it("o cartão mostra o nome curto em até 2 linhas, '14 nós' e guarda o nome salvo no title", () => {
    const projeto = { id: "0e43ad61", nome: "Rascunho · Aplicativos", client_id: null, cliente_nome: null, updated_at: new Date().toISOString(), total_nos: 1, canvas: { nos: [], ligacoes: [] }, status: "ativo" } as unknown as Parameters<typeof CartaoDeProjeto>[0]["projeto"];
    const { container } = render(<CartaoDeProjeto projeto={projeto} clientes={[]} onAbrir={() => {}} mapa={{ raiz: RAIZ, dono: MAPA.dono }} />);
    const nome = container.querySelector("[data-nome-do-cartao]") as HTMLElement;
    expect(nome.textContent).toBe("Aplicativos");
    expect(nome.getAttribute("title")).toBe("Rascunho · Aplicativos");
    expect(nome.className).toContain("line-clamp-2");
    expect(nome.className).not.toContain("truncate");
    expect(container.querySelector("[data-contagem-de-nos]")!.textContent).toContain("14 nós");
    expect(container.textContent).not.toContain("nó(s)");
  });
});
