import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { normalizarLinks, type LinksDoCliente } from "../../supabase/functions/mcp-server/modulos/links-do-cliente";
import type { LinkDetectado } from "@/features/lab-canvas/opcoes-de-link";

const LINKS = normalizarLinks({
  versao: 1,
  produtos: [{ id: "p1", nome: "Curso X", landing: "https://cursox.com.br", checkout: "https://pay.hotmart.com/abc" }],
  grupos: [{ id: "g1", tipo: "whatsapp_comunidade", nome: "Comunidade X", link: "https://chat.whatsapp.com/AbCdEf123" }],
  redes: [{ id: "r1", rede: "instagram", link: "https://instagram.com/cursox", usuario: "cursox" }],
});
const estado: { links: LinksDoCliente; detectados: LinkDetectado[] } = { links: LINKS, detectados: [] };
const salvar = vi.fn(async (l: unknown) => l);

vi.mock("@/lib/linksDoCliente", () => ({
  useLinksDoCliente: () => ({ links: estado.links, redes: estado.links.redes.map((r) => ({ ...r, origem: "cadastro" })), carregando: false, erro: null, recarregar: () => {} }),
  useSalvarLinks: () => salvar,
}));
vi.mock("@/features/lab-canvas/fontes-de-links", () => ({ useFontesDeLinks: () => ({ detectados: estado.detectados, carregando: false }) }));
vi.mock("@/features/lab-canvas/ganchos-de-captura", () => ({ useCaptura: () => ({ src: null, estado: "falhou" }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import LinksEAtivos from "@/components/clientes/LinksEAtivos";
import SeletorDeLink from "@/features/lab-canvas/telas/SeletorDeLink";
import { escolhaDaEtapa, escolhasComAtivo, nivelComLinksVivos } from "@/features/lab-canvas/ativos";
import { ehAbaDoContexto } from "@/components/mesa/ContextoAutomatico";
import type { EtapaDoMapa, NivelDoMapa } from "@/features/lab-canvas/tipos";

const etapa = (tipo: string, extra: Partial<EtapaDoMapa> = {}) => ({ id: tipo, tipo, titulo: tipo, x: 0, y: 0, ...extra }) as unknown as EtapaDoMapa;
const ALVO = { clienteId: "c1", contaExternaId: null };
const seletor = (tipo: string, onMudar = vi.fn(), onProduto = vi.fn(), extra: Partial<EtapaDoMapa> = {}) =>
  render(<SeletorDeLink etapa={etapa(tipo, extra)} clienteId="c1" alvo={ALVO} ehAceleriq={false} onMudar={onMudar} onProduto={onProduto} />);
const abrir = (c: HTMLElement) => fireEvent.click(c.querySelector("[data-abrir-seletor-de-link]")!);

describe("Links e ativos (leva C) + seletor único (leva D)", () => {
  beforeEach(() => { estado.links = LINKS; estado.detectados = []; salvar.mockClear(); });

  it("o cadastro mostra produtos, grupos e redes em três grupos enxutos", () => {
    const { container } = render(<LinksEAtivos clientId="c1" />);
    expect(container.querySelector('[data-grupo-de-links="produtos"]')).toBeTruthy();
    expect(container.querySelector('[data-grupo-de-links="grupos"]')).toBeTruthy();
    expect(container.querySelector('[data-grupo-de-links="redes"]')).toBeTruthy();
    expect(container.querySelectorAll("[data-link-produto]").length).toBe(1);
    expect(screen.getByText("Curso X")).toBeTruthy();
  });

  it("checkout: escolher o produto da base põe o checkout e avisa o editor (propagação)", () => {
    const onMudar = vi.fn(), onProduto = vi.fn();
    const { container } = seletor("checkout", onMudar, onProduto);
    abrir(container);
    fireEvent.click(container.querySelector('[data-opcao-de-link="base:p1"] button')!);
    const p = onMudar.mock.calls[0][0];
    expect(p.url).toBe("https://pay.hotmart.com/abc");
    expect(p.escolhas).toMatchObject({ ativo_tipo: "produto", ativo_id: "p1", ativo_campo: "checkout" });
    expect(onProduto).toHaveBeenCalledWith({ id: "p1", landing: "https://cursox.com.br/", checkout: "https://pay.hotmart.com/abc" });
  });

  it("grupo puxa a comunidade; Instagram puxa a rede", () => {
    const g = vi.fn();
    const r1 = seletor("whatsapp_grupo", g);
    abrir(r1.container);
    fireEvent.click(r1.container.querySelector('[data-opcao-de-link="base:g1"] button')!);
    expect(g.mock.calls[0][0].url).toBe("https://chat.whatsapp.com/AbCdEf123");
    r1.unmount();
    const i = vi.fn();
    const r2 = seletor("instagram", i);
    abrir(r2.container);
    fireEvent.click(r2.container.querySelector('[data-opcao-de-link="base:r1"] button')!);
    expect(i.mock.calls[0][0].url).toBe("https://instagram.com/cursox");
  });

  it("base vazia com fontes detectadas: mostra as opções (sem 'Nada cadastrado') e salva na base em 1 clique", async () => {
    estado.links = normalizarLinks({});
    estado.detectados = [
      { link: "https://lp.cliente.com.br/oferta", rotulo: "Anúncio oferta", origem: "anuncio", miniatura: "https://img/x.jpg" },
      { link: "https://aceleriq.com", rotulo: "Site da Aceleriq", origem: "aceleriq" },
    ];
    const onMudar = vi.fn();
    const { container } = seletor("pagina_vendas", onMudar);
    expect(container.textContent).not.toMatch(/Nada cadastrado/);
    expect(container.textContent).toMatch(/2 encontrados no painel/);
    abrir(container);
    expect(container.querySelector('[data-origem="anuncio"]')).toBeTruthy();
    expect(container.querySelector('[data-origem="aceleriq"]')).toBeTruthy();
    expect(container.querySelector('[data-origem="aceleriq"] [data-salvar-na-base]')).toBeNull();
    fireEvent.click(container.querySelector('[data-origem="anuncio"] [data-salvar-na-base]')!);
    await waitFor(() => expect(salvar).toHaveBeenCalled());
    const novos = salvar.mock.calls[0][0] as LinksDoCliente;
    expect(novos.produtos[0]).toMatchObject({ nome: "Anúncio oferta", landing: "https://lp.cliente.com.br/oferta" });
    await waitFor(() => expect(onMudar).toHaveBeenCalled());
    expect(onMudar.mock.calls[0][0].escolhas).toMatchObject({ ativo_tipo: "produto", ativo_campo: "landing" });
  });

  it("Site da Aceleriq e colar link moram no mesmo seletor", () => {
    estado.links = normalizarLinks({});
    estado.detectados = [{ link: "https://aceleriq.com", rotulo: "Site da Aceleriq", origem: "aceleriq" }];
    const onMudar = vi.fn();
    const { container } = seletor("pagina_vendas", onMudar);
    abrir(container);
    fireEvent.change(container.querySelector("[data-colar-link]")!, { target: { value: "minhapagina.com.br/x" } });
    fireEvent.click(container.querySelector("[data-usar-link]")!);
    expect(onMudar.mock.calls[0][0]).toMatchObject({ url: "https://minhapagina.com.br/x", escolhas: { link_origem: "colado" } });
  });

  it("estado vazio só quando não há nada; com atalho para cadastrar", () => {
    estado.links = normalizarLinks({});
    const { container } = seletor("pagina_vendas");
    expect(container.textContent).toMatch(/Cole um link ou cadastre na base/);
    const a = screen.getByText("Cadastrar na base") as HTMLAnchorElement;
    expect(a.getAttribute("href")).toBe("/clientes?client=c1&section=links");
  });

  it("mudou na base, muda no Lab (sem gravar o mapa)", () => {
    const e = etapa("pagina_vendas", { url: "https://cursox.com.br", escolhas: escolhasComAtivo({ escolhas: { post: "x" } }, { tipo: "produto", id: "p1", campo: "landing" }) });
    expect(escolhaDaEtapa(e)).toEqual({ tipo: "produto", id: "p1", campo: "landing" });
    const novos = normalizarLinks({ ...LINKS, produtos: [{ ...LINKS.produtos[0], landing: "https://cursox.com.br/nova" }] });
    const n = { etapas: [e], setas: [] } as unknown as NivelDoMapa;
    const visto = nivelComLinksVivos(n, novos, []);
    expect(visto.etapas[0].url).toBe("https://cursox.com.br/nova");
    expect(n.etapas[0].url).toBe("https://cursox.com.br");
    expect(nivelComLinksVivos(n, LINKS, [])).toBe(n);
    expect(escolhasComAtivo(e, null)).toEqual({ post: "x" });
  });

  it("a Mesa tem a aba Links e ativos no Contexto", () => {
    expect(ehAbaDoContexto("ctx-links")).toBe(true);
  });

  it("nó sem link (espera, resultado) não mostra seletor", async () => {
    const r = seletor("espera");
    await waitFor(() => expect(r.container.innerHTML).toBe(""));
  });
});
