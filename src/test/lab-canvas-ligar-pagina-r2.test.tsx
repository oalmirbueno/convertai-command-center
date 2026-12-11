import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import QuadroDoMapa from "@/features/lab-canvas/telas/QuadroDoMapa";
import { linkReal, opcoesDoCampo, type LinkDetectado } from "@/features/lab-canvas/opcoes-de-link";
import { campoDaEtapa } from "@/features/lab-canvas/campos-de-link";
import { SemPrevia } from "@/features/lab-canvas/telas/PaginaAoVivo";
import type { EtapaDoMapa } from "@/features/lab-canvas/tipos";

// Dados no formato do painel, com lixo de demonstração no meio dos reais.
const detectados: LinkDetectado[] = [
  { link: "https://aceleriq.com/", rotulo: "Pulso (tráfego pago)", origem: "produto_aceleriq", par: { landing: "https://aceleriq.com/", checkout: "https://pay.kiwify.com.br/pulso-demo" } },
  { link: "https://aceleriq.com/ritmo", rotulo: "Ritmo (conteúdo)", origem: "produto_aceleriq", par: { landing: "https://aceleriq.com/ritmo", checkout: "https://pay.kiwify.com.br/ritmo-demo" } },
  { link: "https://aceleriq.com", rotulo: "Site da Aceleriq", origem: "aceleriq" },
  { link: "https://ritmo.aceleriq.com/", rotulo: "Site Ritmo (demo)", origem: "site_casa" },
  { link: "https://aceleriq.com/raio-x", rotulo: "[DEMO] Criativo 1 · dor", origem: "anuncio" },
  { link: "https://aceleriq.com/", rotulo: "Vendas · Tripwire", origem: "lab" },
  { link: "https://aceleriq.com/agencia", rotulo: "Landing · Tráfego pago", origem: "lab" },
  { link: "https://pay.kiwify.com.br/AbC123x", rotulo: "Pulso real", origem: "produto_aceleriq", par: { landing: null, checkout: "https://pay.kiwify.com.br/AbC123x" } },
];
const vazio = { produtos: [], grupos: [], redes: [] } as never;

describe("INF-35 R2: só link real na lista", () => {
  it("linkReal: placeholder, exemplo e home de produto saem; site da casa/aceleriq/base ficam", () => {
    expect(linkReal("produto_aceleriq", "https://pay.kiwify.com.br/pulso-demo")).toBe(false);
    expect(linkReal("produto_aceleriq", "https://aceleriq.com/")).toBe(false);
    expect(linkReal("lab", "https://aceleriq.com")).toBe(false);
    expect(linkReal("anuncio", "https://example.com/x")).toBe(false);
    expect(linkReal("produto_aceleriq", "https://aceleriq.com/?utm_source=demo")).toBe(false);
    expect(linkReal("lab", "https://aceleriq.com/#/oferta")).toBe(true);
    expect(linkReal("anuncio", "https://aceleriq.com/")).toBe(true);
    expect(linkReal("produto_aceleriq", "https://aceleriq.com/agendar-demo", "Agendar demo")).toBe(true);
    expect(linkReal("base", "https://loja.test/x")).toBe(false);
    expect(linkReal("base", "https://aceleriq.com/agencia", "Produto (demo)")).toBe(false);
    expect(linkReal("aceleriq", "https://aceleriq.com/")).toBe(true);
    expect(linkReal("site_casa", "https://clientex.com.br/")).toBe(true);
    expect(linkReal("produto_aceleriq", "https://pay.kiwify.com.br/AbC123x")).toBe(true);
    expect(linkReal("lab", "https://aceleriq.com/agencia")).toBe(true);
  });
  it.each(["checkout", "pagina_vendas"] as const)("campo de %s: nenhuma opção com -demo, [DEMO] nem produto apontando para a home", (tipo) => {
    const campo = campoDaEtapa(tipo)!;
    const g = opcoesDoCampo(campo, vazio, [], detectados);
    const todas = [...g.daBase, ...g.detectadas];
    expect(todas.length).toBeGreaterThan(0);
    for (const o of todas) {
      expect(o.link).not.toMatch(/demo/i);
      expect(o.rotulo).not.toMatch(/demo/i);
      if (o.origem === "produto_aceleriq" || o.origem === "lab" || o.origem === "anuncio") expect(new URL(o.link).pathname).not.toBe("/");
    }
    expect(todas.some((o) => o.link === "https://pay.kiwify.com.br/AbC123x")).toBe(true);
  });
  it("Site da Aceleriq (home legítima) continua na lista de página", () => {
    const g = opcoesDoCampo(campoDaEtapa("pagina_vendas")!, vazio, [], detectados);
    expect(g.detectadas.some((o) => o.rotulo === "Site da Aceleriq")).toBe(true);
    expect(g.detectadas.some((o) => o.link.includes("ritmo-demo") || o.link.includes("pulso-demo"))).toBe(false);
  });
});

vi.mock("@/features/lab-canvas/ganchos-de-captura", () => ({ usePertoDaTela: () => false, useCaptura: () => ({ src: null, estado: "carregando" }) }));
vi.mock("@/features/lab-canvas/telas/PaginaAoVivo", async (orig) => ({ ...(await orig<object>()), default: () => <div data-previa-da-pagina="carregando" /> }));
vi.mock("@/lib/linksDoCliente", () => ({ useLinksDoCliente: () => ({ links: { produtos: [], grupos: [], redes: [] }, redes: [], carregando: false }), useSalvarLinks: () => vi.fn() }));
vi.mock("@/features/lab-canvas/fontes-de-links", () => ({ useFontesDeLinks: () => ({ detectados, carregando: false }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
class RO { observe() {} disconnect() {} unobserve() {} }
globalThis.ResizeObserver = globalThis.ResizeObserver || RO;
afterEach(() => cleanup());

const base: EtapaDoMapa = { id: "checkout", tipo: "checkout", titulo: "Checkout", coluna: 0, linha: 0 };
const contexto = { clienteId: "c", alvo: { clienteId: "c", contaExternaId: null }, ehAceleriq: true, projetoId: "p" };
const montar = (patch: Partial<EtapaDoMapa>) => render(<QuadroDoMapa nivel={{ id: "raiz", titulo: "Mapa", etapas: [{ ...base, ...patch }], setas: [] }} contextoDoLink={contexto} selecionada={null} onClicar={() => {}} onMudarEtapas={() => {}} onAbrirCanvas={() => {}} onFundo={() => {}} onMover={() => {}} chaveDoAjuste="raiz" />);
const pointer = (alvo: EventTarget, tipo: string) => act(() => { const ev = new MouseEvent(tipo, { bubbles: true, cancelable: true, button: 0 }); Object.defineProperty(ev, "pointerType", { value: "mouse" }); alvo.dispatchEvent(ev); });

describe("INF-35 R2: cartão com link", () => {
  it("popover aberto não lista demo nem home de produto", () => {
    montar({});
    const chip = document.querySelector<HTMLElement>("[data-ligar-pagina]")!;
    pointer(chip, "pointerdown"); pointer(window, "pointerup"); fireEvent.click(chip);
    const texto = Array.from(document.querySelectorAll("[data-pop-opcao]")).map((x) => x.textContent).join("|");
    expect(texto).toContain("AbC123x");
    expect(texto).not.toMatch(/demo|pulso-demo|ritmo-demo/i);
    expect(texto).not.toContain("Pulso (tráfego pago)");
  });
  it("com link ligado nunca aparece 'Sem página ligada' e o Trocar fica dentro da miniatura", () => {
    montar({ url: "https://pay.kiwify.com.br/AbC123x" });
    expect(document.body.textContent).not.toContain("Sem página ligada");
    expect(document.querySelector("[data-miniatura=sem-pagina]")).toBeNull();
    const trocar = document.querySelector("[data-trocar-pagina]")!;
    expect(trocar.closest("[data-area-da-pagina]")).toBeTruthy();
    expect(trocar.className).toContain("bottom-2");
    expect(trocar.className).not.toMatch(/-top-|-left-|-right-/);
  });
  it("imagem subida no popover vale como página: sem selo 'Sem página ligada'", () => {
    montar({ imagem: "https://storage.test/capa.png", escolhas: { imagem_subida: "1" } });
    expect(document.body.textContent).not.toContain("Sem página ligada");
    expect(document.querySelector("[data-trocar-pagina]")).toBeTruthy();
  });
  it("sem prévia: domínio + ícone, nunca vazio", () => {
    const r = render(<div className="relative"><SemPrevia url="https://www.loja.com.br/p" /></div>);
    expect(r.container.querySelector("[data-sem-previa]")!.textContent).toContain("loja.com.br");
    expect(r.container.querySelector("svg")).toBeTruthy();
  });
});
