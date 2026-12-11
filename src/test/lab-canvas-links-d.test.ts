import { describe, expect, it } from "vitest";
import { normalizarLinks } from "../../supabase/functions/mcp-server/modulos/links-do-cliente";
import { ETAPAS } from "@/features/lab-canvas/catalogo";
import { CAMPOS_DA_ETAPA, SEM_LINK_PORQUE, campoDaEtapa } from "@/features/lab-canvas/campos-de-link";
import { categoriaDoLink, opcoesDoCampo, promoverParaBase } from "@/features/lab-canvas/opcoes-de-link";
import { preencherComProduto, produtoDoMapa, propagarProduto } from "@/features/lab-canvas/ativos";
import type { EtapaDoMapa, NivelDoMapa } from "@/features/lab-canvas/tipos";

const et = (id: string, tipo: string, extra: Partial<EtapaDoMapa> = {}) => ({ id, tipo, titulo: id, coluna: 0, linha: 0, ...extra }) as unknown as EtapaDoMapa;

describe("leva D: cobertura e lógicas dos links do Lab", () => {
  it("todo tipo de nó tem campo de link ou motivo escrito (cobertura 100%)", () => {
    const tipos = Object.keys(ETAPAS);
    expect(tipos.length).toBe(40);
    for (const t of tipos) {
      const c = (CAMPOS_DA_ETAPA as Record<string, unknown>)[t];
      expect(c !== undefined, t).toBe(true);
      if (c === null) expect((SEM_LINK_PORQUE as Record<string, string>)[t], t).toBeTruthy();
    }
    expect(tipos.filter((t) => campoDaEtapa(t)).length).toBe(38);
  });

  it("classifica os links pelo endereço", () => {
    expect(categoriaDoLink("https://chat.whatsapp.com/abc")).toBe("grupo");
    expect(categoriaDoLink("https://wa.me/5511999999999")).toBe("whatsapp");
    expect(categoriaDoLink("https://www.instagram.com/x")).toBe("rede");
    expect(categoriaDoLink("https://pay.kiwify.com.br/abc")).toBe("checkout");
    expect(categoriaDoLink("https://loja.com/checkout/1")).toBe("checkout");
    expect(categoriaDoLink("https://www.bkfunnels.com/oferta")).toBe("pagina");
  });

  it("opções: base primeiro, detectado que serve depois, sem repetir endereço; busca filtra", () => {
    const l = normalizarLinks({ produtos: [{ id: "p1", nome: "Curso", landing: "https://curso.com", checkout: "https://pay.kiwify.com.br/c" }] });
    const det = [
      { link: "https://curso.com/", rotulo: "repetido", origem: "anuncio" as const },
      { link: "https://lp.curso.com/b", rotulo: "LP B", origem: "anuncio" as const },
      { link: "https://wa.me/5511999999999", rotulo: "Whats", origem: "anuncio" as const },
      { link: "https://instagram.com/curso", rotulo: "IG", origem: "perfil" as const },
    ];
    const pag = opcoesDoCampo(campoDaEtapa("pagina_vendas")!, l, [], det);
    expect(pag.daBase.map((o) => o.link)).toEqual(["https://curso.com/"]);
    expect(pag.detectadas.map((o) => o.rotulo)).toEqual(["LP B"]);
    const ck = opcoesDoCampo(campoDaEtapa("checkout")!, l, [], det);
    expect(ck.daBase[0].link).toBe("https://pay.kiwify.com.br/c");
    const wpp = opcoesDoCampo(campoDaEtapa("whatsapp_recuperacao")!, l, [], det);
    expect(wpp.detectadas.map((o) => o.rotulo)).toEqual(["Whats"]);
    const ig = opcoesDoCampo(campoDaEtapa("instagram")!, l, [], det);
    expect(ig.detectadas.map((o) => o.rotulo)).toEqual(["IG"]);
    expect(opcoesDoCampo(campoDaEtapa("pagina_vendas")!, l, [], det, "lp b").detectadas.length).toBe(1);
  });

  it("produto da Aceleriq (página + checkout) serve aos dois campos e vira produto inteiro na base", () => {
    const det = [{ link: "https://aceleriq.com/pulso", rotulo: "Pulso", origem: "produto_aceleriq" as const, par: { landing: "https://aceleriq.com/pulso", checkout: "https://pay.kiwify.com.br/pulso" } }];
    const l = normalizarLinks({});
    expect(opcoesDoCampo(campoDaEtapa("checkout")!, l, [], det).detectadas[0].link).toBe("https://pay.kiwify.com.br/pulso");
    const r = promoverParaBase(l, campoDaEtapa("checkout")!, { link: "https://pay.kiwify.com.br/pulso", rotulo: "Pulso", par: det[0].par })!;
    expect(r.links.produtos[0]).toMatchObject({ nome: "Pulso", landing: "https://aceleriq.com/pulso", checkout: "https://pay.kiwify.com.br/pulso" });
    expect(r.escolha).toMatchObject({ tipo: "produto", campo: "checkout" });
  });

  it("promover: grupo vira grupo, rede vira rede", () => {
    const l = normalizarLinks({});
    expect(promoverParaBase(l, campoDaEtapa("whatsapp_grupo")!, { link: "https://chat.whatsapp.com/abc", rotulo: "VIP" })!.links.grupos[0]).toMatchObject({ tipo: "whatsapp_grupo", nome: "VIP" });
    expect(promoverParaBase(l, campoDaEtapa("instagram")!, { link: "https://instagram.com/loja", rotulo: "IG" })!.links.redes[0]).toMatchObject({ rede: "instagram", usuario: "loja" });
  });

  it("escolher produto preenche página e checkout dos nós ligados vazios (até 2 setas), sem mexer em quem já tem", () => {
    const n = {
      etapas: [et("anuncio", "anuncio"), et("vendas", "pagina_vendas"), et("checkout", "checkout"), et("obrigado", "obrigado"), et("longe", "checkout"), et("cheio", "checkout", { url: "https://outro.com" })],
      setas: [{ id: "1", de: "anuncio", para: "vendas" }, { id: "2", de: "vendas", para: "checkout" }, { id: "3", de: "checkout", para: "obrigado" }, { id: "4", de: "obrigado", para: "longe" }, { id: "5", de: "vendas", para: "cheio" }],
    } as unknown as NivelDoMapa;
    const r = propagarProduto(n, "anuncio", { id: "p1", landing: "https://curso.com", checkout: "https://pay.kiwify.com.br/c" });
    const por = (id: string) => r.etapas.find((e) => e.id === id)!;
    expect(por("vendas").url).toBe("https://curso.com");
    expect(por("checkout").url).toBe("https://pay.kiwify.com.br/c");
    expect(por("checkout").escolhas).toMatchObject({ ativo_id: "p1", ativo_campo: "checkout" });
    expect(por("obrigado").url).toBeUndefined();
    expect(por("longe").url).toBeUndefined();
    expect(por("cheio").url).toBe("https://outro.com");
  });

  it("mesmo endereço em várias fontes: fica o produto (mais forte) e o Site da Aceleriq continua como opção", () => {
    const vazio = normalizarLinks(null);
    const r = opcoesDoCampo({ tipo: "pagina", rotulo: "Página" }, vazio, [], [
      { link: "https://aceleriq.com/pulso", rotulo: "Site do perfil", origem: "perfil" },
      { link: "https://aceleriq.com/pulso", rotulo: "Pulso", origem: "produto_aceleriq", par: { landing: "https://aceleriq.com/pulso", checkout: "https://pay.kiwify.com.br/x" } },
      { link: "https://aceleriq.com/pulso", rotulo: "Site da Aceleriq", origem: "aceleriq" },
    ]);
    expect(r.detectadas.map((o) => o.origem).sort()).toEqual(["aceleriq", "produto_aceleriq"]);
  });

  it("nó novo herda o produto do mapa", () => {
    const n = { etapas: [et("a", "pagina_vendas", { escolhas: { ativo_tipo: "produto", ativo_id: "p9", ativo_campo: "landing" } })], setas: [] } as unknown as NivelDoMapa;
    expect(produtoDoMapa(n)).toBe("p9");
    const novo = preencherComProduto(et("n", "checkout"), { id: "p9", landing: "https://x.com", checkout: "https://pay.kiwify.com.br/x" });
    expect(novo.url).toBe("https://pay.kiwify.com.br/x");
    expect(preencherComProduto(et("n2", "nota"), { id: "p9", landing: "https://x.com", checkout: null }).url).toBeUndefined();
  });
});
