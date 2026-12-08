import { describe, expect, it } from "vitest";
import seed from "@/features/funis-vendas/seed/ofertas-icps.json";
import { agruparItens, apagarGrupo, contagens, criarGrupo, criarSugeridos, moverItem, normalizarRegistro, registrarSemente, registroVazio, renomearGrupo, sugeridosQueFaltam } from "@/features/grupos-de-projetos/modelo";
import { GRUPOS_SUGERIDOS, GRUPO_DO_PRODUTO, produtosDoGrupo } from "@/features/grupos-de-projetos/sugeridos";
import { diferencaDoRegistro, registroDasLinhas } from "@/features/grupos-de-projetos/repositorio";
import { mapaRascunhoDoProduto, produtosDoSeed } from "@/features/grupos-de-projetos/semente";

/** INF-26: regras puras dos grupos, grupos sugeridos, mapeamento do seed e o registro dentro do canvas. */

const ok = (r: ReturnType<typeof criarGrupo>) => {
  expect(r.erro).toBeUndefined();
  return r.registro;
};

describe("grupos: criar, renomear, apagar, mover", () => {
  it("cria com nome limpo e recusa vazio, repetido (sem acento/maiúscula) e 'Sem grupo'", () => {
    let r = ok(criarGrupo(registroVazio(), "  Caixa  "));
    expect(r.grupos.map((g) => g.nome)).toEqual(["Caixa"]);
    expect(criarGrupo(r, "").erro).toMatch(/nome/i);
    expect(criarGrupo(r, "caixa").erro).toMatch(/já existe/i);
    expect(criarGrupo(r, "Sem grupo").erro).toMatch(/sem grupo/i);
    r = ok(criarGrupo(r, "Aceleriq de Bolso"));
    expect(criarGrupo(r, "ACELERIQ DE BÓLSO").erro).toMatch(/já existe/i);
    expect(r.grupos.map((g) => g.ordem)).toEqual([0, 1]);
  });

  it("renomeia sem colidir com outro grupo e aceita o próprio nome em outra caixa", () => {
    let r = ok(criarGrupo(registroVazio(), "Caixa", { id: "a" }));
    r = ok(criarGrupo(r, "GATUM", { id: "b" }));
    expect(renomearGrupo(r, "a", "gatum").erro).toMatch(/já existe/i);
    expect(renomearGrupo(r, "zzz", "X").erro).toMatch(/não existe/i);
    expect(renomearGrupo(r, "a", "CAIXA").registro.grupos[0].nome).toBe("CAIXA");
  });

  it("apagar o grupo manda os projetos para Sem grupo e não mexe nos outros", () => {
    let r = ok(criarGrupo(registroVazio(), "Caixa", { id: "a" }));
    r = ok(criarGrupo(r, "GATUM", { id: "b" }));
    r = ok(moverItem(r, "p1", "a"));
    r = ok(moverItem(r, "p2", "a"));
    r = ok(moverItem(r, "p3", "b"));
    const depois = apagarGrupo(r, "a").registro;
    expect(depois.grupos.map((g) => g.id)).toEqual(["b"]);
    expect(depois.atribuicoes).toEqual({ p3: "b" });
    const secoes = agruparItens(depois, [{ id: "p1", nome: "Um" }, { id: "p2", nome: "Dois" }, { id: "p3", nome: "Três" }]);
    expect(secoes.map((s) => [s.grupo?.nome ?? "Sem grupo", s.itens.map((i) => i.id)])).toEqual([["GATUM", ["p3"]], ["Sem grupo", ["p1", "p2"]]]);
  });

  it("mover entre grupos, para Sem grupo, e recusa grupo que não existe", () => {
    let r = ok(criarGrupo(registroVazio(), "Caixa", { id: "a" }));
    r = ok(criarGrupo(r, "GATUM", { id: "b" }));
    r = ok(moverItem(r, "p1", "a"));
    r = ok(moverItem(r, "p1", "b"));
    expect(r.atribuicoes.p1).toBe("b");
    r = ok(moverItem(r, "p1", null));
    expect(r.atribuicoes.p1).toBeUndefined();
    expect(moverItem(r, "p1", "fantasma").erro).toMatch(/não existe/i);
  });
});

describe("grupos: filtro, busca e contagem", () => {
  const itens = [{ id: "p1", nome: "Funil Café", busca: "Acerbi" }, { id: "p2", nome: "Tripwire" }, { id: "p3", nome: "Quiz" }];
  let r = criarGrupo(registroVazio(), "Caixa", { id: "a" }).registro;
  r = criarGrupo(r, "GATUM", { id: "b" }).registro;
  r = moverItem(r, "p1", "a").registro;
  r = moverItem(r, "p2", "b").registro;

  it("conta Todos, cada grupo e Sem grupo", () => {
    expect(contagens(r, itens).map((c) => [c.id, c.total])).toEqual([["todos", 3], ["a", 1], ["b", 1], ["sem-grupo", 1]]);
  });
  it("filtra por grupo e por Sem grupo", () => {
    expect(agruparItens(r, itens, "a").map((s) => s.itens.map((i) => i.id))).toEqual([["p1"]]);
    expect(agruparItens(r, itens, "sem-grupo").map((s) => s.itens.map((i) => i.id))).toEqual([["p3"]]);
  });
  it("busca sem acento, pelo nome ou pelo texto extra (cliente), mantendo os grupos vazios visíveis", () => {
    expect(agruparItens(r, itens, "todos", "cafe").map((s) => s.itens.length)).toEqual([1, 0, 0]);
    expect(agruparItens(r, itens, "todos", "acerbi").map((s) => s.itens.length)).toEqual([1, 0, 0]);
  });
  it("sem nenhum grupo criado a lista é uma seção só (como antes)", () => {
    const s = agruparItens(registroVazio(), itens);
    expect(s).toHaveLength(1);
    expect(s[0].grupo).toBeNull();
    expect(s[0].itens).toHaveLength(3);
  });
  it("atribuição para grupo que sumiu cai em Sem grupo", () => {
    const sujo = { ...r, atribuicoes: { ...r.atribuicoes, p3: "fantasma" } };
    expect(contagens(sujo, itens).find((c) => c.id === "sem-grupo")!.total).toBe(1);
  });
});

describe("grupos sugeridos", () => {
  it("são os cinco pedidos, criados só quando faltam, sem duplicar", () => {
    expect(GRUPOS_SUGERIDOS.map((g) => g.nome)).toEqual(["Caixa", "Produtos próprios", "Aceleriq de Bolso", "GATUM", "Modelos"]);
    const um = criarSugeridos(registroVazio(), GRUPOS_SUGERIDOS);
    expect(um.grupos).toHaveLength(5);
    expect(sugeridosQueFaltam(um, GRUPOS_SUGERIDOS)).toHaveLength(0);
    const outra = criarGrupo(registroVazio(), "caixa").registro;
    const dois = criarSugeridos(outra, GRUPOS_SUGERIDOS);
    expect(dois.grupos.map((g) => g.nome)).toEqual(["caixa", "Produtos próprios", "Aceleriq de Bolso", "GATUM", "Modelos"]);
    expect(new Set(um.grupos.map((g) => g.id)).size).toBe(5);
  });
});

describe("seed de ofertas: 20 produtos, cada um em um grupo sugerido", () => {
  const produtos = produtosDoSeed();
  it("o seed tem 20 produtos com slug_painel e todos têm grupo", () => {
    expect(produtos).toHaveLength(20);
    expect((seed as any).produtos.every((p: any) => p.slug_painel)).toBe(true);
    for (const p of produtos) expect(GRUPO_DO_PRODUTO[p.id], p.id).toBeTruthy();
    expect(Object.keys(GRUPO_DO_PRODUTO).sort()).toEqual(produtos.map((p) => p.id).sort());
  });
  it("só usa nomes de grupos sugeridos, e cada produto cai em exatamente um", () => {
    const nomes = new Set(GRUPOS_SUGERIDOS.map((g) => g.nome));
    for (const n of Object.values(GRUPO_DO_PRODUTO)) expect(nomes.has(n)).toBe(true);
    const por = GRUPOS_SUGERIDOS.map((g) => produtosDoGrupo(g.nome, produtos).length);
    expect(por).toEqual([10, 8, 1, 1, 0]);
    expect(por.reduce((a, b) => a + b, 0)).toBe(20);
  });
  it("os produtos citados no pedido ficam onde foi dito", () => {
    const g = (id: string) => GRUPO_DO_PRODUTO[id];
    expect(["sitebolt", "sites-cinematograficos", "trafego-pago"].map(g)).toEqual(["Caixa", "Caixa", "Caixa"]);
    expect(["aceleriq-os", "ja-limpo", "atrai", "cliente-de-volta", "crm"].map(g)).toEqual(Array(5).fill("Produtos próprios"));
    expect(g("aceleriq-de-bolso")).toBe("Aceleriq de Bolso");
    expect(g("gatum")).toBe("GATUM");
  });
  it("o rascunho de cada produto é um mapa lab-canvas-v1 da Aceleriq, com o preço do seed e sem inventar nada", () => {
    for (const p of produtos) {
      const m = mapaRascunhoDoProduto(p.id)!;
      expect(m, p.id).toBeTruthy();
      expect(m.formato).toBe("lab-canvas-v1");
      expect(m.nome.startsWith("Rascunho · ")).toBe(true);
      expect(m.dono).toEqual({ tipo: "aceleriq", produtoId: p.id });
      expect(m.raiz.etapas.length).toBeGreaterThan(2);
      expect(m.respostas?.slug_painel).toBe(p.slug);
    }
    expect(mapaRascunhoDoProduto("nao-existe")).toBeNull();
  });
  it("registrar a semente guarda produto → projeto", () => {
    expect(registrarSemente(registroVazio(), "sitebolt", "proj-1").sementes).toEqual({ sitebolt: "proj-1" });
  });
});

describe("registro nas tabelas lab_grupos / lab_grupo_itens / lab_grupo_sementes", () => {
  it("linhas viram registro e a diferença grava só o que mudou", () => {
    const r0 = registroDasLinhas([{ id: "a", nome: "Caixa", cor: "#00A500", ordem: 0 }], [{ item: "p1", grupo_id: "a" }], [{ produto_id: "sitebolt", projeto_id: "p9" }]);
    expect(r0.grupos).toEqual([{ id: "a", nome: "Caixa", cor: "#00A500", ordem: 0 }]);
    expect(r0.atribuicoes).toEqual({ p1: "a" });
    expect(r0.sementes).toEqual({ sitebolt: "p9" });
    expect(diferencaDoRegistro(r0, r0)).toEqual({ gruposGravar: [], gruposApagar: [], itensGravar: [], itensSoltar: [], sementesGravar: [], sementesApagar: [] });
    let r1 = criarGrupo(r0, "GATUM", { id: "b" }).registro;
    r1 = moverItem(r1, "p2", "b").registro;
    r1 = moverItem(r1, "p1", null).registro;
    r1 = registrarSemente(r1, "gatum", "p10");
    const d = diferencaDoRegistro(r0, r1);
    expect(d.gruposGravar.map((g) => g.id)).toEqual(["b"]);
    expect(d.itensGravar).toEqual([{ item: "p2", grupo_id: "b" }]);
    expect(d.itensSoltar).toEqual(["p1"]);
    expect(d.sementesGravar).toEqual([{ produto_id: "gatum", projeto_id: "p10" }]);
    // apagar o grupo: só o delete do grupo (os itens saem pelo cascade)
    const r2 = apagarGrupo(r1, "b").registro;
    const d2 = diferencaDoRegistro(r1, r2);
    expect(d2.gruposApagar).toEqual(["b"]);
    expect(d2.itensSoltar).toEqual([]);
  });
  it("normalizar descarta lixo: cor inválida, atribuição para grupo inexistente, grupo repetido", () => {
    const r = normalizarRegistro({ grupos: [{ id: "a", nome: "A", cor: "verde" }, { id: "a", nome: "Repetido" }, { id: "", nome: "x" }], atribuicoes: { p1: "a", p2: "zz" }, sementes: { s: 1, t: "u" } });
    expect(r.grupos).toEqual([{ id: "a", nome: "A", cor: null, ordem: 0 }]);
    expect(r.atribuicoes).toEqual({ p1: "a" });
    expect(r.sementes).toEqual({ t: "u" });
  });
});
