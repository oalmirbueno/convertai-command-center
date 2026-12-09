import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/**
 * INF-28: o Rafael (operador mercurio) marca commercial_leads.produto_slug durante a conversa.
 * Só prévia: a regra (puro), o serviço do MCP (banco falso em memória) e o que o painel mostra.
 * Nada aqui toca o banco real nem o n8n.
 */

type Linha = Record<string, any>;
const banco: Record<string, Linha[]> = {};
let seq = 0;

function consulta(tabela: string) {
  const filtros: Array<(l: Linha) => boolean> = [];
  let modo: "select" | "insert" | "update" | "delete" = "select";
  let carga: Linha | null = null;
  let contar = false;
  let cabeca = false;
  let limite = Infinity;
  let ordem: { col: string; asc: boolean } | null = null;
  const linhas = () => (banco[tabela] = banco[tabela] || []);
  const casa = (l: Linha) => filtros.every((f) => f(l));
  const b: any = {
    select(_c?: string, o?: { count?: string; head?: boolean }) {
      if (o && o.count) contar = true;
      if (o && o.head) cabeca = true;
      return b;
    },
    insert(obj: Linha) { modo = "insert"; carga = obj; return b; },
    update(obj: Linha) { modo = "update"; carga = obj; return b; },
    delete() { modo = "delete"; return b; },
    eq(c: string, v: unknown) { filtros.push((l) => l[c] === v); return b; },
    neq(c: string, v: unknown) { filtros.push((l) => l[c] !== v); return b; },
    is(c: string, v: unknown) { filtros.push((l) => (l[c] ?? null) === v); return b; },
    in(c: string, vs: unknown[]) { filtros.push((l) => vs.indexOf(l[c]) >= 0); return b; },
    not(c: string, _op: string, v: string) { const lista = v.replace(/[()]/g, "").split(","); filtros.push((l) => lista.indexOf(String(l[c])) < 0); return b; },
    gte(c: string, v: string) { filtros.push((l) => String(l[c]) >= v); return b; },
    ilike(c: string, v: string) { filtros.push((l) => String(l[c]).toLowerCase() === v.toLowerCase()); return b; },
    order(c: string, o?: { ascending?: boolean }) { if (!ordem) ordem = { col: c, asc: !o || o.ascending !== false }; return b; },
    limit(n: number) { limite = n; return b; },
    maybeSingle() { return Promise.resolve(exec()).then((r) => ({ ...r, data: Array.isArray(r.data) ? r.data[0] ?? null : r.data })); },
    single() { return Promise.resolve(exec()).then((r) => ({ ...r, data: Array.isArray(r.data) ? r.data[0] ?? null : r.data })); },
    then(ok: any, erro: any) { return Promise.resolve(exec()).then(ok, erro); },
  };
  function exec(): { data: any; error: any; count?: number } {
    if (modo === "insert") {
      const nova: Linha = { id: `id-${++seq}`, created_at: new Date().toISOString(), ...(carga as Linha) };
      if (tabela === "commercial_lead_messages" && nova.id_externo && linhas().some((l) => l.lead_id === nova.lead_id && l.id_externo === nova.id_externo)) {
        return { data: null, error: { message: "duplicate key value violates unique constraint" } };
      }
      linhas().push(nova);
      return { data: [nova], error: null };
    }
    if (modo === "update") {
      const alvo = linhas().filter(casa);
      alvo.forEach((l) => Object.assign(l, carga));
      return { data: alvo, error: null };
    }
    let r = linhas().filter(casa);
    if (ordem) {
      const { col, asc } = ordem;
      r = r.slice().sort((x, y) => (String(x[col]) < String(y[col]) ? (asc ? -1 : 1) : String(x[col]) > String(y[col]) ? (asc ? 1 : -1) : 0));
    }
    const total = r.length;
    r = r.slice(0, limite);
    if (contar && cabeca) return { data: null, error: null, count: total };
    return { data: r, error: null, count: total };
  }
  return b;
}

vi.mock("../../supabase/functions/mcp-server/modulos/aceleriq-read-services.ts", () => ({
  db: () => ({ from: (t: string) => consulta(t) }),
  isUuid: (v: unknown) => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v),
  READ_LIMITS: { queryTimeoutMs: 5000 },
}));


import { comercialRegistrarMensagem } from "../../supabase/functions/mcp-server/modulos/aceleriq-commercial-services";
import { PRODUTOS_DO_LEAD, decidirProduto, normalizarProduto } from "../../supabase/functions/mcp-server/modulos/produto-do-lead";
import { ROTULO_DO_PRODUTO, rotuloDoProduto } from "@/lib/comercial/produto";
import funis from "./fixtures/funis-ids-inf28.json";

const ctx = { dataScope: { unrestricted: true }, keyName: "rafael", scopes: ["admin"] } as any;
const LEAD = "11111111-1111-4111-8111-111111111111";
const LEAD2 = "22222222-2222-4222-8222-222222222222";

function limpar() {
  for (const k of Object.keys(banco)) delete banco[k];
  banco.commercial_agente_config = [{ slug: "mercurio", ativo: true, limite_primeiros_contatos_dia: 5, horario_inicio: "09:00:00", horario_fim: "18:00:00", orientacoes: "" }];
  banco.commercial_leads = [
    { id: LEAD, name: "Ana", company: "Clínica Sorriso", whatsapp: "+55 41 99999-0000", stage: "contato", origin: "whatsapp", qualificacao: {}, agente_slug: "mercurio", archived_at: null, produto_slug: null, updated_at: "2026-12-08T10:00:00Z" },
    { id: LEAD2, name: "Bruno", company: "Pet Feliz", whatsapp: "+55 41 98888-0000", stage: "contato", origin: "whatsapp", qualificacao: {}, agente_slug: "mercurio", archived_at: null, produto_slug: "google-meu-negocio", updated_at: "2026-12-08T09:00:00Z" },
  ];
}
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-08T15:00:00Z")); limpar(); });
afterEach(() => vi.useRealTimers());

const eventos = () => (banco.commercial_lead_events || []).filter((e) => e.kind === "agente");

describe("1. os ids são os do banco e do funis-completos.json (um produto, um código)", () => {
  const sql = readFileSync(resolve(__dirname, "../../supabase/migrations/20261208222631_funil_conexoes.sql"), "utf8");
  const doCheck = (sql.match(/commercial_leads_produto_slug_check check \(([\s\S]*?)\n\);/) || [])[1] || "";
  const idsDoSql = Array.from(doCheck.matchAll(/'([a-z0-9-]+)'/g)).map((m) => m[1]);

  it("a lista da regra = o check constraint real (21 ids) = ids do funis-completos.json = rótulos do painel", () => {
    expect(idsDoSql).toHaveLength(21);
    expect([...PRODUTOS_DO_LEAD].sort()).toEqual([...idsDoSql].sort());
    expect(funis.map((f) => f.id).sort()).toEqual([...PRODUTOS_DO_LEAD].sort());
    expect(Object.keys(ROTULO_DO_PRODUTO).sort()).toEqual([...PRODUTOS_DO_LEAD].sort());
  });

  it("os apelidos curtos (slug_painel) não valem; só o id exato", () => {
    for (const f of funis) if (f.slug_painel !== f.id) expect(normalizarProduto(f.slug_painel)).toBeNull();
    expect(normalizarProduto("gmn")).toBeNull();
    expect(normalizarProduto("  Automacao-Sob-Medida ")).toBe("automacao-sob-medida");
    expect(normalizarProduto(null)).toBeNull();
    expect(normalizarProduto(42)).toBeNull();
  });
});

describe("2. a regra de quando marcar", () => {
  const E = "o lead disse: quero automatizar meu atendimento";
  it("lead sem produto + id válido + evidência = marca", () => {
    expect(decidirProduto({ atual: null, sugerido: "automacao-sob-medida", evidencia: E })).toMatchObject({ acao: "marcar", produto: "automacao-sob-medida", codigo: "lead_sem_produto" });
    expect(decidirProduto({ atual: "", sugerido: "gatum", evidencia: E }).acao).toBe("marcar");
  });
  it("sem produto informado = ignora; id inexistente ou apelido = recusa", () => {
    expect(decidirProduto({ atual: null, sugerido: undefined, evidencia: E }).acao).toBe("ignorar");
    expect(decidirProduto({ atual: null, sugerido: "   ", evidencia: E }).acao).toBe("ignorar");
    expect(decidirProduto({ atual: null, sugerido: "gmn", evidencia: E })).toMatchObject({ acao: "recusar", codigo: "produto_invalido" });
    expect(decidirProduto({ atual: null, sugerido: "qualquer-coisa", evidencia: E }).codigo).toBe("produto_invalido");
  });
  it("sem evidência (ou curta) = recusa", () => {
    expect(decidirProduto({ atual: null, sugerido: "crm" })).toMatchObject({ acao: "recusar", codigo: "sem_evidencia" });
    expect(decidirProduto({ atual: null, sugerido: "crm", evidencia: "sim" }).codigo).toBe("sem_evidencia");
  });
  it("mesmo produto = mantém; outro produto sem motivo = recusa; com motivo = troca", () => {
    expect(decidirProduto({ atual: "crm", sugerido: "crm", evidencia: E }).acao).toBe("manter");
    expect(decidirProduto({ atual: "crm", sugerido: "gatum", evidencia: E })).toMatchObject({ acao: "recusar", codigo: "ja_marcado_sem_motivo" });
    expect(decidirProduto({ atual: "crm", sugerido: "gatum", evidencia: E, motivoDaTroca: "curto" }).acao).toBe("recusar");
    expect(decidirProduto({ atual: "crm", sugerido: "gatum", evidencia: E, motivoDaTroca: "o lead esclareceu que queria o GATUM, não o CRM" })).toMatchObject({ acao: "trocar", produto: "gatum" });
  });
});

describe("3. o serviço do MCP (registrar mensagem) marca o produto sem derrubar a conversa", () => {
  it("entrada do lead: marca com o próprio texto como evidência e deixa o rastro no histórico do agente", async () => {
    const r: any = await comercialRegistrarMensagem({ lead_id: LEAD, direcao: "entrada", texto: "Oi! Vi o anúncio da automação com IA, quanto custa?", produto: "automacao-sob-medida" }, ctx);
    expect(r.registrada).toBe(true);
    expect(r.produto).toMatchObject({ acao: "marcar", produto: "automacao-sob-medida", marcado: true });
    expect(banco.commercial_leads[0].produto_slug).toBe("automacao-sob-medida");
    expect(eventos()).toHaveLength(1);
    expect(eventos()[0].note).toMatch(/marcou o produto automacao-sob-medida \(evidencia: Oi! Vi o anúncio/);
    expect(banco.commercial_lead_messages).toHaveLength(1);
  });

  it("saída do Rafael sem evidência não marca (a mensagem sai igual)", async () => {
    const r: any = await comercialRegistrarMensagem({ lead_id: LEAD, direcao: "saida", texto: "Posso te falar da automação?", produto: "automacao-sob-medida" }, ctx);
    expect(r.registrada).toBe(true);
    expect(r.produto).toMatchObject({ acao: "recusar", codigo: "sem_evidencia", marcado: false });
    expect(banco.commercial_leads[0].produto_slug).toBeNull();
    expect(eventos()).toHaveLength(0);
  });

  it("saída com evidência explícita marca", async () => {
    const r: any = await comercialRegistrarMensagem({ lead_id: LEAD, direcao: "saida", texto: "Combinado, falo da automação.", produto: "automacao-sob-medida", produto_evidencia: "lead veio do anúncio 'Automação com IA sob medida' (utm_campaign)" }, ctx);
    expect(r.produto.marcado).toBe(true);
    expect(banco.commercial_leads[0].produto_slug).toBe("automacao-sob-medida");
  });

  it("nunca sobrescreve produto já marcado sem motivo; com motivo troca e registra o motivo", async () => {
    const r1: any = await comercialRegistrarMensagem({ lead_id: LEAD2, direcao: "entrada", texto: "Na verdade quero um aplicativo, não o Google", produto: "aplicativos" }, ctx);
    expect(r1.produto).toMatchObject({ acao: "recusar", codigo: "ja_marcado_sem_motivo", marcado: false });
    expect(banco.commercial_leads[1].produto_slug).toBe("google-meu-negocio");
    expect(eventos()).toHaveLength(0);
    const r2: any = await comercialRegistrarMensagem({ lead_id: LEAD2, direcao: "entrada", texto: "Quero um aplicativo mesmo", produto: "aplicativos", produto_motivo_troca: "o lead disse que o interesse é app, não o Perfil Google" }, ctx);
    expect(r2.produto).toMatchObject({ acao: "trocar", marcado: true });
    expect(banco.commercial_leads[1].produto_slug).toBe("aplicativos");
    expect(eventos()[0].note).toMatch(/trocou o produto de google-meu-negocio para aplicativos\. Motivo: o lead disse/);
  });

  it("mesmo produto de novo não grava nem gera evento; id inválido não grava", async () => {
    const r1: any = await comercialRegistrarMensagem({ lead_id: LEAD2, direcao: "entrada", texto: "Quero melhorar meu Google Meu Negócio", produto: "google-meu-negocio" }, ctx);
    expect(r1.produto).toMatchObject({ acao: "manter", marcado: false });
    const r2: any = await comercialRegistrarMensagem({ lead_id: LEAD, direcao: "entrada", texto: "Quero melhorar meu Google Meu Negócio", produto: "gmn" }, ctx);
    expect(r2.produto).toMatchObject({ acao: "recusar", codigo: "produto_invalido" });
    expect(banco.commercial_leads[0].produto_slug).toBeNull();
    expect(eventos()).toHaveLength(0);
  });

  it("sem o campo produto, tudo igual a antes (nenhuma chave nova na resposta)", async () => {
    const r: any = await comercialRegistrarMensagem({ lead_id: LEAD, direcao: "entrada", texto: "Oi, tudo bem?" }, ctx);
    expect(r.produto).toBeUndefined();
    expect(banco.commercial_leads[0].produto_slug).toBeNull();
  });

  it("duas conversas ao mesmo tempo: quem chegou depois não sobrescreve (a gravação só vale se o lead ainda está como lido)", async () => {
    const quase: any = banco.commercial_leads[0];
    const p1 = comercialRegistrarMensagem({ lead_id: LEAD, direcao: "entrada", texto: "Quero um CRM para a clínica", produto: "crm" }, ctx);
    quase.produto_slug = "gatum"; // outra execução gravou no meio
    const r: any = await p1;
    expect(r.registrada).toBe(true);
    expect(quase.produto_slug).toBe("gatum");
    expect(r.produto.marcado).toBe(false);
  });

  it("o tool do MCP expõe os três campos novos e a regra no texto", () => {
    const tools = readFileSync(resolve(__dirname, "../../supabase/functions/_shared/mcp-tools.ts"), "utf8");
    for (const c of ["produto: z.string()", "produto_evidencia", "produto_motivo_troca", "nunca o apelido curto"]) expect(tools).toContain(c);
  });
});

describe("4. o que o painel mostra", () => {
  it("rótulos: sem produto = nada; id conhecido = nome; id desconhecido aparece como veio", () => {
    expect(rotuloDoProduto(null)).toBeNull();
    expect(rotuloDoProduto("  ")).toBeNull();
    expect(rotuloDoProduto("automacao-sob-medida")).toBe("Automação sob medida");
    expect(rotuloDoProduto("novo-produto")).toBe("novo-produto");
  });

  it("lead no painel: 'Produto: Automação sob medida' ou o aviso de que ainda não tem", async () => {
    vi.doMock("@/lib/comercial", async (original) => ({
      ...(await original<typeof import("@/lib/comercial")>()),
      listarFatos: async () => [],
      historiaDoAgente: async () => [],
    }));
    vi.resetModules();
    const { default: AgenteDoLead } = await import("@/components/comercial/AgenteDoLead");
    const base: any = { id: LEAD, name: "Ana", organization_id: null, agente_slug: "mercurio", agente_desde: null };
    const { unmount } = render(<QueryClientProvider client={new QueryClient()}><AgenteDoLead lead={{ ...base, produto_slug: "automacao-sob-medida" }} aoMudar={() => {}} /></QueryClientProvider>);
    expect(document.querySelector("[data-produto-do-lead]")!.textContent).toBe("Produto: Automação sob medida");
    unmount();
    render(<QueryClientProvider client={new QueryClient()}><AgenteDoLead lead={{ ...base, produto_slug: null }} aoMudar={() => {}} /></QueryClientProvider>);
    expect(screen.getByText(/ainda sem produto/)).toBeTruthy();
    vi.doUnmock("@/lib/comercial");
  });
});

describe("5. a proposta do nó n8n (arquivo, não importado) faz o que o desenho diz", () => {
  const arq = JSON.parse(readFileSync(resolve(__dirname, "../../docs/comercial/rafael-produto/n8n-no-marcar-produto.json"), "utf8"));
  const codigo: string = arq.nodes[0].parameters.jsCode;
  const rodar = (itens: any[]) => new Function("$input", codigo)({ all: () => itens }) as any[];
  const entrada = (texto: string, extra: any = {}) => ({ json: { ferramenta: "aceleriq_comercial_registrar_mensagem", argumentos: { lead_id: LEAD, direcao: "entrada", texto, ...extra } }, pairedItem: { item: 0 } });

  it("uma mensagem que cita um produto leva produto + evidência", () => {
    const [o] = rodar([entrada("Oi, queria saber do Google Meu Negócio da minha clínica")]);
    expect(o.json.argumentos.produto).toBe("google-meu-negocio");
    expect(o.json.argumentos.produto_evidencia).toMatch(/google meu negocio/);
    expect(o.pairedItem).toEqual({ item: 0 });
  });
  it("todo id que o nó propõe existe no check do banco", () => {
    const ids = Array.from(codigo.matchAll(/^\s+'([a-z0-9-]+)': \//gm)).map((m) => m[1]);
    expect(ids.length).toBeGreaterThan(15);
    for (const id of ids) expect(PRODUTOS_DO_LEAD).toContain(id);
    expect(ids).not.toContain("modelo-funil-generico");
  });
  it("dois produtos citados, nenhum, saída ou outra ferramenta: devolve igual, sem produto", () => {
    expect(rodar([entrada("Quero um CRM e também um aplicativo")])[0].json.argumentos.produto).toBeUndefined();
    expect(rodar([entrada("Bom dia, tudo bem?")])[0].json.argumentos.produto).toBeUndefined();
    const saida = { json: { ferramenta: "aceleriq_comercial_registrar_mensagem", argumentos: { direcao: "saida", texto: "Posso falar do CRM?" } } };
    expect(rodar([saida])[0]).toBe(saida);
    const outra = { json: { ferramenta: "nenhuma", argumentos: {} } };
    expect(rodar([outra])[0]).toBe(outra);
  });
  it("o que o nó propõe é aceito pela regra do MCP", () => {
    const [o] = rodar([entrada("Tenho interesse na automação com IA")]);
    expect(decidirProduto({ atual: null, sugerido: o.json.argumentos.produto, evidencia: o.json.argumentos.produto_evidencia }).acao).toBe("marcar");
  });
});
