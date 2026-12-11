import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import QuadroDoMapa from "@/features/lab-canvas/telas/QuadroDoMapa";
import SeletorDeLink from "@/features/lab-canvas/telas/SeletorDeLink";
import { subirCapa } from "@/features/lab-canvas/subir-capa";
import type { EtapaDoMapa } from "@/features/lab-canvas/tipos";

vi.mock("@/lib/linksDoCliente", () => ({
  useLinksDoCliente: () => ({ links: { produtos: [{ id: "produto", nome: "Curso", landing: "https://curso.com.br", checkout: "https://pay.kiwify.com.br/curso" }], grupos: [], redes: [] }, redes: [], carregando: false }),
  useSalvarLinks: () => vi.fn(),
}));
vi.mock("@/features/lab-canvas/fontes-de-links", () => ({
  useFontesDeLinks: () => ({ detectados: [{ link: "https://aceleriq.com/produto", rotulo: "Produto Aceleriq", origem: "produto_aceleriq", par: { landing: "https://aceleriq.com/produto", checkout: null } }], carregando: false }),
}));
vi.mock("@/features/lab-canvas/subir-capa", () => ({ subirCapa: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/features/lab-canvas/ganchos-de-captura", () => ({ usePertoDaTela: () => false, useCaptura: () => ({ src: null }) }));
vi.mock("@/features/lab-canvas/telas/PaginaAoVivo", () => ({ default: () => <div /> }));
class RO { observe() {} disconnect() {} unobserve() {} }
globalThis.ResizeObserver = globalThis.ResizeObserver || RO;
afterEach(() => { cleanup(); vi.clearAllMocks(); });
const etapa: EtapaDoMapa = { id: "pagina", tipo: "pagina_vendas", titulo: "Página", coluna: 0, linha: 0 };
const contexto = { clienteId: "cliente", alvo: { clienteId: "cliente", contaExternaId: null }, ehAceleriq: false, projetoId: "projeto" };
const el = (seletor: string) => document.querySelector<HTMLElement>(seletor)!;
const pointer = (alvo: EventTarget, tipo: string) => act(() => {
  const ev = new MouseEvent(tipo, { bubbles: true, cancelable: true, button: 0 });
  Object.defineProperty(ev, "pointerType", { value: "mouse" });
  alvo.dispatchEvent(ev);
});
function montar(patch: Partial<EtapaDoMapa> = {}, comContexto = true) {
  const onClicar = vi.fn(), onMudarEtapas = vi.fn(), onAbrirCanvas = vi.fn(), onMover = vi.fn();
  render(<QuadroDoMapa nivel={{ id: "raiz", titulo: "Mapa", etapas: [{ ...etapa, ...patch }, { ...etapa, id: "outra", coluna: 1 }], setas: [] }}
    contextoDoLink={comContexto ? contexto : undefined} selecionada={null} onClicar={onClicar} onMudarEtapas={onMudarEtapas}
    onAbrirCanvas={onAbrirCanvas} onFundo={() => {}} onMover={onMover} chaveDoAjuste="raiz" />);
  const abrir = () => {
    const chip = el('[data-ligar-pagina="pagina"], [data-trocar-pagina="pagina"]');
    pointer(chip, "pointerdown"); pointer(window, "pointerup"); fireEvent.click(chip);
  };
  return { abrir, onClicar, onMudarEtapas, onAbrirCanvas, onMover };
}

describe("INF-35 Ligar página R13", () => {
  it("chip abre popover sem abrir etapa, canvas filho ou arrasto", () => {
    const r = montar(); r.abrir();
    expect(el('[data-popover-ligar="pagina"]')).toBeTruthy();
    expect(el("[data-painel-da-etapa]")).toBeNull();
    expect(r.onClicar).not.toHaveBeenCalled(); expect(r.onAbrirCanvas).not.toHaveBeenCalled(); expect(r.onMover).not.toHaveBeenCalled();
  });
  it.each(["botão", "Enter"])("colar link com %s salva só esta etapa e fecha, mesmo sem contexto", modo => {
    const r = montar({}, false); r.abrir();
    fireEvent.change(el("[data-pop-colar]"), { target: { value: "https://exemplo.test/pagina" } });
    if (modo === "Enter") fireEvent.keyDown(el("[data-pop-colar]"), { key: "Enter" });
    else fireEvent.click(el("[data-pop-usar]"));
    expect(r.onMudarEtapas).toHaveBeenCalledExactlyOnceWith(["pagina"], expect.objectContaining({ url: "https://exemplo.test/pagina" }));
    expect(el("[data-popover-ligar]")).toBeNull(); expect(r.onClicar).not.toHaveBeenCalled();
  });
  it("opção da base grava URL e escolhas sem propagar produto", () => {
    const r = montar(); r.abrir();
    const op = Array.from(document.querySelectorAll<HTMLElement>("[data-pop-opcao]")).find(x => x.textContent?.includes("Curso"))!;
    expect(op).toBeTruthy(); fireEvent.click(op);
    expect(r.onMudarEtapas).toHaveBeenCalledExactlyOnceWith(["pagina"], expect.objectContaining({ url: "https://curso.com.br", escolhas: { ativo_tipo: "produto", ativo_id: "produto", ativo_campo: "landing" } }));
  });
  it("opção detectada usa as mesmas fontes do painel", () => {
    const r = montar(); r.abrir();
    const op = Array.from(document.querySelectorAll<HTMLElement>("[data-pop-opcao]")).find(x => x.textContent?.includes("Produto Aceleriq"))!;
    fireEvent.click(op);
    expect(r.onMudarEtapas).toHaveBeenCalledExactlyOnceWith(["pagina"], expect.objectContaining({ url: "https://aceleriq.com/produto", escolhas: { link_origem: "produto_aceleriq" } }));
  });
  it("imagem usa upload isolado mockado e salva URL pública", async () => {
    vi.mocked(subirCapa).mockResolvedValue("https://storage.test/capa.png");
    const r = montar(); r.abrir();
    const file = new File(["imagem"], "capa.png", { type: "image/png" });
    fireEvent.change(el("[data-pop-imagem]"), { target: { files: [file] } });
    await waitFor(() => expect(r.onMudarEtapas).toHaveBeenCalledExactlyOnceWith(["pagina"], { imagem: "https://storage.test/capa.png", escolhas: { imagem_subida: "1" } }));
    expect(subirCapa).toHaveBeenCalledWith({}, file, "projeto", "pagina");
    expect(el("[data-popover-ligar]")).toBeNull();
  });
  it("upload concluído depois de fechar não altera a etapa", async () => {
    let concluir!: (url: string) => void;
    vi.mocked(subirCapa).mockReturnValue(new Promise(resolve => { concluir = resolve; }));
    const r = montar(); r.abrir();
    fireEvent.change(el("[data-pop-imagem]"), { target: { files: [new File(["imagem"], "capa.png", { type: "image/png" })] } });
    fireEvent.keyDown(el("[data-pop-colar]"), { key: "Escape" });
    await act(async () => { concluir("https://storage.test/tardia.png"); });
    expect(r.onMudarEtapas).not.toHaveBeenCalled();
  });
  it("remove também o link herdado de arquivo", () => {
    const r = montar({ escolhas: { link_do_arquivo: "https://arquivo.test" } }); r.abrir();
    fireEvent.click(el("[data-pop-remover]"));
    expect(r.onMudarEtapas).toHaveBeenCalledExactlyOnceWith(["pagina"], { url: "", imagem: null, escolhas: {} });
  });
  it("remover limpa link, imagem e vínculo do ativo preservando outras escolhas", () => {
    const r = montar({ url: "https://curso.com.br", imagem: "https://storage.test/capa.png", escolhas: { ativo_tipo: "produto", ativo_id: "produto", ativo_campo: "landing", link_origem: "base", outra: "preservada" } }); r.abrir();
    fireEvent.click(el("[data-pop-remover]"));
    expect(r.onMudarEtapas).toHaveBeenCalledExactlyOnceWith(["pagina"], { url: "", imagem: null, escolhas: { outra: "preservada" } });
  });
  it("teclado e duplo clique nos gatilhos não abrem a etapa nem canvas filho", () => {
    const r = montar();
    const chip = el('[data-ligar-pagina="pagina"]');
    fireEvent.keyDown(chip, { key: "Enter" });
    fireEvent.keyDown(chip, { key: " " });
    fireEvent.doubleClick(chip);
    expect(r.onClicar).not.toHaveBeenCalled(); expect(r.onAbrirCanvas).not.toHaveBeenCalled();
  });
  it("corpo do cartão continua abrindo etapa", () => {
    const r = montar(); pointer(el('[data-etapa="pagina"]'), "pointerdown"); pointer(window, "pointerup");
    expect(r.onClicar).toHaveBeenCalledExactlyOnceWith("pagina");
  });
  it("Esc e clique fora fecham; eventos internos não movem o quadro", () => {
    const r = montar(); r.abrir();
    const quadro = el("[data-quadro-do-mapa]"); const antes = quadro.style.backgroundPosition;
    pointer(el("[data-pop-colar]"), "pointerdown"); pointer(window, "pointerup");
    fireEvent.wheel(el("[data-popover-ligar]"), { deltaY: 100 });
    expect(quadro.style.backgroundPosition).toBe(antes); expect(r.onClicar).not.toHaveBeenCalled();
    fireEvent.keyDown(el("[data-pop-colar]"), { key: "Escape" }); expect(el("[data-popover-ligar]")).toBeNull();
    r.abrir(); pointer(document.body, "pointerdown"); expect(el("[data-popover-ligar]")).toBeNull();
  });
  it("arrastar começando no chip move o cartão (não abre popover nem etapa)", () => {
    const r = montar();
    const chip = el('[data-ligar-pagina="pagina"]');
    const ev = (tipo: string, x: number, y: number, alvo: EventTarget) => act(() => {
      const e = new MouseEvent(tipo, { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y });
      Object.defineProperty(e, "pointerType", { value: "mouse" });
      alvo.dispatchEvent(e);
    });
    ev("pointerdown", 100, 100, chip); ev("pointermove", 130, 160, window); ev("pointerup", 130, 160, window);
    expect(r.onMover).toHaveBeenCalled();
    expect(r.onClicar).not.toHaveBeenCalled();
    expect(el("[data-popover-ligar]")).toBeNull();
  });
  it("clique (pointerdown) em outro cartão fecha o popover", () => {
    const r = montar(); r.abrir();
    pointer(el('[data-etapa="outra"]'), "pointerdown"); pointer(window, "pointerup");
    expect(el("[data-popover-ligar]")).toBeNull();
    expect(r.onMudarEtapas).not.toHaveBeenCalled();
  });
  it("cadastro da base abre em nova aba", () => {
    render(<SeletorDeLink etapa={etapa} {...contexto} onMudar={vi.fn()} />);
    expect(el("[data-cadastrar-na-base]").getAttribute("target")).toBe("_blank");
    expect(el("[data-cadastrar-na-base]").getAttribute("rel")).toBe("noopener noreferrer");
  });
});
