import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { normalizarLinks } from "../../supabase/functions/mcp-server/modulos/links-do-cliente";

const LINKS = normalizarLinks({
  versao: 1,
  produtos: [{ id: "p1", nome: "Curso X", landing: "https://cursox.com.br", checkout: "https://pay.hotmart.com/abc" }],
  grupos: [{ id: "g1", tipo: "whatsapp_comunidade", nome: "Comunidade X", link: "https://chat.whatsapp.com/AbCdEf123" }],
  redes: [{ id: "r1", rede: "instagram", link: "https://instagram.com/cursox", usuario: "cursox" }],
});
const estado = { links: LINKS };
const salvar = vi.fn(async (l: unknown) => l);

vi.mock("@/lib/linksDoCliente", () => ({
  useLinksDoCliente: () => ({ links: estado.links, redes: estado.links.redes.map((r) => ({ ...r, origem: "cadastro" })), carregando: false, erro: null, recarregar: () => {} }),
  useSalvarLinks: () => salvar,
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import LinksEAtivos from "@/components/clientes/LinksEAtivos";
import SeletorDoAtivo from "@/features/lab-canvas/telas/SeletorDoAtivo";
import { escolhaDaEtapa, escolhasComAtivo, nivelComLinksVivos } from "@/features/lab-canvas/ativos";
import { ehAbaDoContexto } from "@/components/mesa/ContextoAutomatico";
import type { EtapaDoMapa, NivelDoMapa } from "@/features/lab-canvas/tipos";

const etapa = (tipo: string, extra: Partial<EtapaDoMapa> = {}) => ({ id: tipo, tipo, titulo: tipo, x: 0, y: 0, ...extra }) as unknown as EtapaDoMapa;

describe("Links e ativos (leva C)", () => {
  beforeEach(() => { estado.links = LINKS; salvar.mockClear(); });

  it("o cadastro mostra produtos, grupos e redes em três grupos enxutos", () => {
    const { container } = render(<LinksEAtivos clientId="c1" />);
    expect(container.querySelector('[data-grupo-de-links="produtos"]')).toBeTruthy();
    expect(container.querySelector('[data-grupo-de-links="grupos"]')).toBeTruthy();
    expect(container.querySelector('[data-grupo-de-links="redes"]')).toBeTruthy();
    expect(container.querySelectorAll("[data-link-produto]").length).toBe(1);
    expect(screen.getByText("Curso X")).toBeTruthy();
  });

  it("o Lab escolhe o produto da base e o link entra sozinho (checkout no nó de checkout)", () => {
    const onMudar = vi.fn();
    const { container } = render(<SeletorDoAtivo etapa={etapa("checkout")} clienteId="c1" onMudar={onMudar} />);
    fireEvent.change(container.querySelector("[data-escolha-do-ativo]")!, { target: { value: "p1" } });
    const p = onMudar.mock.calls[0][0];
    expect(p.url).toBe("https://pay.hotmart.com/abc");
    expect(p.escolhas).toMatchObject({ ativo_tipo: "produto", ativo_id: "p1", ativo_campo: "checkout" });
  });

  it("nó de grupo puxa a comunidade; nó de Instagram puxa a rede", () => {
    const g = vi.fn();
    const r1 = render(<SeletorDoAtivo etapa={etapa("whatsapp_grupo")} clienteId="c1" onMudar={g} />);
    fireEvent.change(r1.container.querySelector("[data-escolha-do-ativo]")!, { target: { value: "g1" } });
    expect(g.mock.calls[0][0].url).toBe("https://chat.whatsapp.com/AbCdEf123");
    r1.unmount();
    const i = vi.fn();
    const r2 = render(<SeletorDoAtivo etapa={etapa("instagram")} clienteId="c1" onMudar={i} />);
    fireEvent.change(r2.container.querySelector("[data-escolha-do-ativo]")!, { target: { value: "r1" } });
    expect(i.mock.calls[0][0].url).toBe("https://instagram.com/cursox");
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

  it("base vazia: o seletor manda cadastrar na base do cliente", () => {
    estado.links = normalizarLinks({});
    render(<SeletorDoAtivo etapa={etapa("pagina_vendas")} clienteId="c1" onMudar={() => {}} />);
    const a = screen.getByText("Cadastrar na base") as HTMLAnchorElement;
    expect(a.getAttribute("href")).toBe("/clientes?client=c1&section=links");
  });

  it("a Mesa tem a aba Links e ativos no Contexto", () => {
    expect(ehAbaDoContexto("ctx-links")).toBe(true);
  });

  it("nó sem ativo não mostra seletor", async () => {
    const { container } = render(<SeletorDoAtivo etapa={etapa("anuncio")} clienteId="c1" onMudar={() => {}} />);
    await waitFor(() => expect(container.innerHTML).toBe(""));
  });
});
