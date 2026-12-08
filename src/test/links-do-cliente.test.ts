import { describe, expect, it } from "vitest";
import {
  ativoDaEtapa, juntarRedes, linkDaEscolha, linkDaRede, linksDoCadastro, linksParaPrompt, normalizarLinks,
  problemaDoLink, servicesConfigComLinks, tipoDoGrupoPeloLink, urlValida,
} from "../../supabase/functions/mcp-server/modulos/links-do-cliente";

describe("links do cliente (leva C)", () => {
  it("valida e completa URL; recusa local, esquema estranho e texto solto", () => {
    expect(urlValida("aceleriq.com/curso")).toBe("https://aceleriq.com/curso");
    expect(urlValida("https://pay.kiwify.com.br/abc?x=1")).toBe("https://pay.kiwify.com.br/abc?x=1");
    expect(urlValida("javascript:alert(1)")).toBeNull();
    expect(urlValida("http://localhost:3000")).toBeNull();
    expect(urlValida("http://192.168.0.1/x")).toBeNull();
    expect(urlValida("meu site")).toBeNull();
    expect(urlValida("semponto")).toBeNull();
    expect(problemaDoLink("")).toBeNull();
    expect(problemaDoLink("abc")).toMatch(/inválido/);
  });

  it("@ da rede vira link completo; link inteiro é aceito", () => {
    expect(linkDaRede("instagram", "@joao.silva")).toEqual({ link: "https://www.instagram.com/joao.silva/", usuario: "joao.silva" });
    expect(linkDaRede("tiktok", "marca")?.link).toBe("https://www.tiktok.com/@marca");
    expect(linkDaRede("instagram", "https://instagram.com/marca")).toEqual({ link: "https://instagram.com/marca", usuario: "marca" });
    expect(linkDaRede("site", "marca.com.br")?.link).toBe("https://marca.com.br/");
  });

  it("descobre o tipo do grupo pelo link", () => {
    expect(tipoDoGrupoPeloLink("https://chat.whatsapp.com/AbC")).toBe("whatsapp_grupo");
    expect(tipoDoGrupoPeloLink("https://whatsapp.com/channel/0029")).toBe("whatsapp_canal");
    expect(tipoDoGrupoPeloLink("https://t.me/grupo")).toBe("telegram");
  });

  it("normaliza o gravado e preserva o resto do services_config", () => {
    const sc = { social: true, cobranca: { dia: 5 }, links: { produtos: [{ id: "p1", nome: "Curso", landing: "curso.com", checkout: "javascript:x" }, { nome: "" }], grupos: [{ link: "chat.whatsapp.com/abc" }, { link: "x" }], redes: [{ rede: "instagram", link: "instagram.com/marca" }] } };
    const l = linksDoCadastro(sc);
    expect(l.produtos).toEqual([{ id: "p1", nome: "Curso", landing: "https://curso.com/", checkout: null, preco: null }]);
    expect(l.grupos).toHaveLength(1);
    expect(l.grupos[0].tipo).toBe("whatsapp_grupo");
    expect(l.redes[0]).toMatchObject({ rede: "instagram", usuario: "marca" });
    const novo = servicesConfigComLinks(sc, l, new Date("2026-12-08T15:00:00Z"));
    expect(novo.social).toBe(true);
    expect(novo.cobranca).toEqual({ dia: 5 });
    expect((novo.links as { atualizado_em: string }).atualizado_em).toBe("2026-12-08T15:00:00.000Z");
  });

  it("junta redes da conexão sem repetir e monta o bloco da Mesa", () => {
    const l = normalizarLinks({ redes: [{ id: "r1", rede: "instagram", link: "https://www.instagram.com/marca/" }], produtos: [{ id: "p", nome: "Mentoria", landing: "https://m.com", preco: "R$ 997" }], grupos: [{ id: "g", tipo: "whatsapp_comunidade", nome: "Alunos", link: "https://chat.whatsapp.com/x" }] });
    const rs = juntarRedes(l, [{ id: "a", rede: "google", endereco: "https://g.page/marca" }], [{ platform: "instagram", handle: "marca" }, { platform: "facebook", handle: "marcafb" }]);
    expect(rs.map((r) => r.rede)).toEqual(["instagram", "google", "facebook"]);
    expect(rs[1].origem).toBe("conexao");
    const t = linksParaPrompt(l, rs);
    expect(t).toContain("Mentoria (R$ 997): página https://m.com/");
    expect(t).toContain("Comunidade de WhatsApp: Alunos https://chat.whatsapp.com/x");
    expect(t).toContain("Instagram @marca");
  });

  it("Lab: cada etapa sabe que ativo puxa; mudou na base, muda o link", () => {
    expect(ativoDaEtapa("pagina_vendas")).toEqual({ tipo: "produto", campo: "landing" });
    expect(ativoDaEtapa("checkout")).toEqual({ tipo: "produto", campo: "checkout" });
    expect(ativoDaEtapa("whatsapp_grupo")).toEqual({ tipo: "grupo" });
    expect(ativoDaEtapa("instagram")).toMatchObject({ tipo: "rede", rede: "instagram" });
    expect(ativoDaEtapa("pixel")).toBeNull();
    const antes = normalizarLinks({ produtos: [{ id: "p", nome: "Curso", landing: "https://a.com", checkout: "https://pay.com/a" }] });
    expect(linkDaEscolha({ tipo: "produto", id: "p", campo: "checkout" }, antes)?.link).toBe("https://pay.com/a");
    const depois = normalizarLinks({ produtos: [{ id: "p", nome: "Curso", landing: "https://b.com" }] });
    expect(linkDaEscolha({ tipo: "produto", id: "p", campo: "landing" }, depois)?.link).toBe("https://b.com/");
    expect(linkDaEscolha({ tipo: "produto", id: "p", campo: "checkout" }, depois)?.link).toBe("https://b.com/");
    expect(linkDaEscolha({ tipo: "grupo", id: "x" }, depois)).toBeNull();
  });
});

import { itensUsados, montarBlocoDoPacote, pacoteVazio } from "../../supabase/functions/_shared/contexto-completo-regras";
import { linksDoCadastro as _ldc, linksParaPrompt as _lpp } from "../../supabase/functions/mcp-server/modulos/links-do-cliente";

describe("links no contexto completo da marca (Mesa e agentes)", () => {
  it("o bloco leva os links do cadastro e a linha Usando diz", () => {
    const links = _ldc({ links: { versao: 1, produtos: [{ id: "p1", nome: "Curso X", landing: "https://cursox.com.br", checkout: "https://pay.hotmart.com/abc" }], grupos: [], redes: [] } });
    const p = { ...pacoteVazio("c1", "Cliente"), links: _lpp(links, [], 1500) };
    const bloco = montarBlocoDoPacote(p, { teto: 6000 } as never);
    expect(bloco).toContain("LINKS E ATIVOS DO CLIENTE");
    expect(bloco).toContain("https://cursox.com.br");
    expect(bloco).toContain("https://pay.hotmart.com/abc");
    expect(itensUsados(p).map((i) => i.rotulo)).toContain("links do cadastro");
  });
  it("sem links nada muda", () => {
    const p = pacoteVazio("c1", "Cliente");
    expect(montarBlocoDoPacote(p, { teto: 6000 } as never)).not.toContain("LINKS E ATIVOS");
  });
});
