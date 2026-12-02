import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createElement as h } from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Hype do Mês: oportunidades registradas (MCP 2.51.0, 02/12/2026, pedido do Radar).
 * Aqui: as regras puras (as mesmas do MCP e da tela), o contrato da SQL (a migration, igual à proposta de docs), o que
 * a visão "Da semana" mostra (inclusive em semana sem leitura gerada) e que o gerador não foi tocado.
 * O registro pelo MCP, a ACL da credencial e a leitura de legado do MCP estão no teste Deno
 * supabase/functions/mcp-server/modulos/hype-oportunidades_test.ts; o banco de verdade, em docs/mesa/HYPE-OPORTUNIDADES-teste*.sql.
 */

const mock = vi.hoisted(() => ({
  invoke: vi.fn(),
  tabelas: {} as Record<string, unknown>,
  erros: {} as Record<string, { code?: string; message?: string }>,
  lidas: [] as string[],
}));

vi.mock("@/integrations/supabase/client", () => {
  const consulta = (tabela: string) => {
    mock.lidas.push(tabela);
    const dados = mock.tabelas[tabela] === undefined ? [] : mock.tabelas[tabela];
    const erro = mock.erros[tabela] || null;
    const b: any = {};
    for (const m of ["select", "eq", "neq", "not", "in", "is", "or", "gte", "ilike", "contains", "order", "limit", "range"]) b[m] = () => b;
    const primeiro = () => ({ data: erro ? null : Array.isArray(dados) ? (dados[0] === undefined ? null : dados[0]) : dados, error: erro });
    b.maybeSingle = () => Promise.resolve(primeiro());
    b.single = () => Promise.resolve(primeiro());
    b.then = (ok: any, falha: any) => Promise.resolve({ data: erro ? null : dados, error: erro }).then(ok, falha);
    return b;
  };
  return {
    supabase: {
      functions: { invoke: mock.invoke },
      rpc: vi.fn(),
      from: (tabela: string) => consulta(tabela),
      storage: { from: () => ({ upload: vi.fn(), createSignedUrl: () => Promise.resolve({ data: { signedUrl: "https://arquivo.test/img.png" }, error: null }) }) },
    },
  };
});
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));

import { MesaProvider, type MesaValor } from "@/components/mesa/MesaContexto";
import HypesDaSemana from "@/components/mesa/HypesDaSemana";
import { hojeIso, segundaDaSemanaIso, somarDiasIso } from "@/components/mesa/mesaV4Api";
import { lerOportunidadesDoHype, oportunidadesDaVisao } from "@/components/mesa/oportunidadesDoHype";
import type { ModeloIa } from "@/lib/mesa/api";
import {
  camposDiferentes,
  conferirFonte,
  conferirOportunidade,
  DESTINOS_DA_OPORTUNIDADE,
  ehSegundaFeira,
  lerOportunidade,
  oportunidadeVencida,
  ROTULO_DO_DESTINO,
  segundaDaSemanaDe,
  type OportunidadeDoHype,
} from "../../supabase/functions/mcp-server/modulos/hype-oportunidades-regras";

const raiz = resolve(__dirname, "../..");
const ler = (rel: string) => readFileSync(resolve(raiz, rel), "utf8");
/** A SQL sem as linhas de comentário (o texto explica o que NÃO faz, e isso não pode contar como comando). */
const semComentarios = (sql: string) => sql.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");

const CLIENTE = "11111111-1111-1111-1111-111111111111";
const OUTRO = "22222222-2222-2222-2222-222222222222";
// 02/12/2026 é quarta; a semana começa na segunda 30/11.
const HOJE = "2026-12-02";
const SEMANA = "2026-11-30";

const linha = (mais: Partial<OportunidadeDoHype> = {}): OportunidadeDoHype => ({
  id: `op-${Math.random().toString(36).slice(2)}`,
  client_id: CLIENTE,
  semana: SEMANA,
  titulo: "Feriado prolongado na cidade",
  tipo: "hype",
  nota: 8.5,
  fonte: "https://exemplo.test/noticia/feriado",
  data_fonte: "2026-12-01",
  validade: "2026-12-08",
  destino: "orion",
  gancho: "Seu fim de semana começa na quinta",
  criado_em: "2026-12-02T12:00:00Z",
  ...mais,
});

// ───────────────────────────────────────────── regras puras

describe("regras da oportunidade (as mesmas no MCP e na tela)", () => {
  it("a semana começa na segunda-feira; o domingo é da semana que começou seis dias antes", () => {
    expect(segundaDaSemanaDe("2026-12-02")).toBe("2026-11-30");
    expect(segundaDaSemanaDe("2026-12-06")).toBe("2026-11-30");
    expect(segundaDaSemanaDe("2026-12-07")).toBe("2026-12-07");
    expect(ehSegundaFeira("2026-11-30")).toBe(true);
    expect(ehSegundaFeira("2026-12-01")).toBe(false);
    // A mesma conta que a tela já fazia para a semana dos hypes.
    for (const dia of ["2026-11-29", "2026-11-30", "2026-12-02", "2026-12-06", "2027-01-01"]) expect(segundaDaSemanaDe(dia)).toBe(segundaDaSemanaIso(dia));
  });

  it("valida e normaliza a entrada: fonte https, datas reais, destino e tipo da lista, nota de 0 a 10", () => {
    const base = { semana: SEMANA, titulo: " Feriado   prolongado ", tipo: "hype", fonte: "https://Exemplo.test/a#b", data_fonte: "2026-12-01", validade: "2026-12-08", destino: "Vega", gancho: "Um gancho" };
    const ok = conferirOportunidade(base, HOJE);
    expect(ok.ok).toBe(true);
    if (ok.ok === true) expect(ok.valor).toEqual({ ...base, titulo: "Feriado prolongado", fonte: "https://exemplo.test/a", destino: "vega", nota: null });
    for (const [campo, valor] of [["semana", "2026-12-01"], ["fonte", "http://exemplo.test/a"], ["fonte", "https://u:s@exemplo.test/a"], ["destino", "radar"], ["tipo", "viral"], ["validade", "2026-11-29"], ["validade", "2026-02-30"], ["data_fonte", "2026-12-10"], ["titulo", "ab"], ["gancho", ""]] as const) {
      expect(conferirOportunidade({ ...base, [campo]: valor }, HOJE).ok, `${campo}=${valor}`).toBe(false);
    }
    expect(conferirOportunidade({ ...base, nota: 10.4 }, HOJE).ok).toBe(false);
    expect(conferirFonte("javascript:alert(1)").ok).toBe(false);
    expect(DESTINOS_DA_OPORTUNIDADE.map((d) => ROTULO_DO_DESTINO[d])).toEqual(["Orion", "Vega", "Corte", "Gancho", "Trafe", "Prisma"]);
  });

  it("lê a linha do banco com tolerância, sabe quando venceu e o que veio diferente num replay", () => {
    expect(lerOportunidade({ id: "x", semana: "2026-11-30", titulo: "T", nota: "7.5", destino: "TRAFE", tipo: "nicho", validade: "2026-12-01T00:00:00" })).toMatchObject({ nota: 7.5, destino: "trafe", tipo: "nicho", validade: "2026-12-01" });
    expect(lerOportunidade({ semana: "2026-11-30", titulo: "sem id" })).toBeNull();
    expect(lerOportunidade({ id: "x", semana: "nao-e-data", titulo: "T" })).toBeNull();
    expect(lerOportunidade(null)).toBeNull();
    // Vale até o fim do dia da validade.
    expect(oportunidadeVencida({ validade: "2026-12-02" }, HOJE)).toBe(false);
    expect(oportunidadeVencida({ validade: "2026-12-01" }, HOJE)).toBe(true);
    const pedido = conferirOportunidade({ semana: "2026-12-07", titulo: "Feriado prolongado na cidade", tipo: "nicho", fonte: "https://exemplo.test/noticia/feriado", data_fonte: "2026-12-01", validade: "2026-12-13", destino: "trafe", gancho: "Outro gancho", nota: 2 }, HOJE);
    expect(pedido.ok === true && camposDiferentes(pedido.valor, linha()).sort()).toEqual(["destino", "gancho", "nota", "semana", "tipo", "validade"]);
  });

  it("o arquivo de regras não importa nada (o MCP, a tela e os testes leem o mesmo)", () => {
    // Mora na pasta da função (só o mcp-server usa): em _shared ele pesaria na publicação do Lovable.
    expect(existsSync(resolve(raiz, "supabase/functions/_shared/hype-oportunidades.ts"))).toBe(false);
    const fonte = ler("supabase/functions/mcp-server/modulos/hype-oportunidades-regras.ts");
    expect(fonte).not.toMatch(/^import /m);
    expect(fonte).not.toContain("fetch(");
  });
});

// ───────────────────────────────────────────── a SQL proposta

describe("SQL do banco: só acréscimo; a migration é a proposta, linha a linha", () => {
  const MIGRATION = "supabase/migrations/20261202154927_mesa_hype_oportunidades.sql";
  const proposta = ler("docs/mesa/HYPE-OPORTUNIDADES-proposta.sql");
  const migration = ler(MIGRATION);
  // O contrato abaixo é conferido no SQL que o workflow aplica (a migration), não na cópia de docs.
  const sql = semComentarios(migration);
  const rollback = semComentarios(ler("docs/mesa/HYPE-OPORTUNIDADES-rollback.sql"));

  it("uma migration só, igual à proposta do preflight para baixo e declarada nos dois manifestos", () => {
    expect(readdirSync(resolve(raiz, "supabase/migrations")).filter((f) => /hype_oportunidade/i.test(f))).toEqual([MIGRATION.split("/").pop()]);
    const doPreflightParaBaixo = (texto: string) => texto.slice(texto.indexOf("-- ─── Preflight"));
    expect(migration.indexOf("-- ─── Preflight")).toBeGreaterThan(0);
    expect(doPreflightParaBaixo(migration)).toBe(doPreflightParaBaixo(proposta));
    // O arquivo de docs segue sendo só a proposta comentada: quem é aplicada é a migration.
    expect(proposta).toContain("ESTE ARQUIVO NÃO É UMA MIGRATION");
    // Os hashes são conferidos por migration-integrity e production-migration-view; aqui, só que ela consta.
    expect(ler("supabase/migration-manifest.sha256")).toMatch(new RegExp(`^[0-9a-f]{64}  ${MIGRATION}$`, "m"));
    const declaradas = JSON.parse(ler("supabase/production-migration-baseline.json")).forward_migrations as Array<Record<string, string>>;
    expect(declaradas.filter((m) => m.path === MIGRATION)).toMatchObject([{ version: "20261202154927", remote_name: "mesa_hype_oportunidades", remote_hash_mode: "supabase_cli_split" }]);
  });

  it("sem DROP nem TRUNCATE, na proposta e no rollback; e nada muda em mesa_hypes", () => {
    for (const texto of [sql, rollback]) expect(texto).not.toMatch(/\b(DROP|TRUNCATE)\b/i);
    expect(sql).not.toMatch(/(ALTER TABLE|INSERT INTO|UPDATE|DELETE FROM|POLICY[^;]*ON|TRIGGER[^;]*ON)\s+public\.mesa_hypes\b/i);
    expect(sql).not.toMatch(/CREATE OR REPLACE/i);
    expect(sql).toContain("to_regclass('public.mesa_hype_oportunidades') IS NOT NULL");
  });

  it("idempotência do banco por (client_id, fonte, titulo), sem a semana, decidida no INSERT e sem sobrescrever", () => {
    expect(sql).toContain("CONSTRAINT mesa_hype_oportunidades_unica UNIQUE (client_id, fonte, titulo)");
    expect(sql).toContain("ON CONFLICT ON CONSTRAINT mesa_hype_oportunidades_unica DO NOTHING");
    expect(sql).not.toMatch(/DO UPDATE/i);
    expect(sql).not.toMatch(/\bUPDATE\s+public\./i);
    expect(sql).not.toMatch(/DELETE\s+FROM/i);
    // Nenhum papel da API escreve direto na tabela: só SELECT.
    expect(sql).not.toMatch(/GRANT[^;]*\b(INSERT|UPDATE|DELETE|ALL)\b[^;]*mesa_hype_oportunidades/i);
    expect(sql).toContain("REVOKE ALL ON TABLE public.mesa_hype_oportunidades FROM PUBLIC, anon, authenticated, service_role;");
    expect(sql).toContain("GRANT SELECT ON public.mesa_hype_oportunidades TO authenticated;");
    expect(sql).toContain("GRANT SELECT ON public.mesa_hype_oportunidades TO service_role;");
  });

  it("semana na segunda-feira, fonte https, destino e tipo fechados, validade coerente", () => {
    expect(sql).toContain("CHECK (extract(isodow FROM semana) = 1)");
    expect(sql).toContain("fonte ~ '^https://[!-~]+$'");
    expect(sql).toContain("CHECK (tipo IN ('hype', 'nicho'))");
    expect(sql).toContain("CHECK (destino IN ('orion', 'vega', 'corte', 'gancho', 'trafe', 'prisma'))");
    expect(sql).toContain("CHECK (validade >= data_fonte AND validade >= semana)");
    expect(sql).toContain("CHECK (nota IS NULL OR (nota >= 0 AND nota <= 10))");
    expect(proposta).toContain("SEGUNDA-FEIRA da semana (segunda a domingo, fuso America/Sao_Paulo)");
  });

  it("ACL: a função roda como a pessoa, exige equipe com acesso ao cliente e não aceita autor por parâmetro", () => {
    const funcao = sql.slice(sql.indexOf("CREATE FUNCTION public.mesa_hype_registrar_oportunidade("));
    const assinatura = funcao.slice(0, funcao.indexOf("RETURNS jsonb"));
    expect(assinatura).not.toMatch(/operador|operator|slug|autor|criado_por|ator/i);
    expect(funcao).toContain("SECURITY DEFINER");
    expect(funcao).toContain("SET search_path TO ''");
    expect(funcao).toContain("_ator uuid := auth.uid();");
    expect(funcao).toContain("IF _ator IS NULL OR NOT public.is_staff(_ator) THEN");
    expect(funcao).toContain("IF p_client_id IS NULL OR NOT public.can_access_client(p_client_id) THEN");
    // A chave de serviço e o anônimo não executam: só a sessão de uma pessoa.
    expect(funcao).toMatch(/REVOKE ALL ON FUNCTION public\.mesa_hype_registrar_oportunidade\([^)]*\) FROM PUBLIC, anon, service_role;/);
    expect(funcao).toMatch(/GRANT EXECUTE ON FUNCTION public\.mesa_hype_registrar_oportunidade\([^)]*\) TO authenticated;/);
    expect(sql).toContain("ALTER TABLE public.mesa_hype_oportunidades ENABLE ROW LEVEL SECURITY;");
    expect(sql).toContain("USING (public.is_staff((select auth.uid())) AND public.can_access_client(client_id));");
    // A função não dispara nada: sem rede, sem fila, sem aviso.
    expect(funcao).not.toMatch(/net\.http|pg_net|pg_notify|cron\.|notifications|tasks\b/i);
  });
});

// ───────────────────────────────────────────── o gerador e o MCP

describe("o gerador segue como era; a ferramenta só registra", () => {
  it("buscar_hypes continua com o mesmo upsert por cliente e semana e não conhece as oportunidades", () => {
    const calendario = ler("supabase/functions/agente-calendario/index.ts");
    expect(calendario).toContain('.upsert({ client_id: clientId, semana, itens: hypes, resumo: texto(r.resumo, 600) || null, custo_usd: custo, criado_por: chamador.userId, criado_em: new Date().toISOString() }, { onConflict: "client_id,semana" })');
    expect(calendario).not.toContain("mesa_hype_oportunidades");
    expect(ler("supabase/migrations/20260923171454_mesa_campanhas_e_hypes.sql")).toContain("CONSTRAINT mesa_hypes_cliente_semana_unica UNIQUE (client_id, semana)");
  });

  it("a ferramenta chama só a RPC como a pessoa: sem mesa, sem rede própria e sem campo de operador", () => {
    const modulo = ler("supabase/functions/mcp-server/modulos/hype-oportunidades.ts");
    expect(modulo).toContain("import { conferirCliente, rpcComoPessoa } from './mcp-mesas-acoes.ts';");
    expect(modulo).not.toMatch(/chamarMesa|fetch\(|functions\/v1|auditLog|\bdb\(\)/);
    expect(modulo).toContain("name: NOME_REGISTRAR_OPORTUNIDADE,");
    expect(modulo).toContain("scopes: ['mesas:write'],");
    expect(modulo).toContain("}).strict();");
    const esquema = modulo.slice(modulo.indexOf("export const registrarOportunidadeSchema"), modulo.indexOf("}).strict();"));
    expect(esquema).not.toMatch(/operator|operador|slug|idempotency_key/);
    const tools = ler("supabase/functions/_shared/mcp-tools.ts");
    expect(tools).toContain("aceleriq_mesa_hype_registrar_oportunidade: 'mesas:write'");
    expect(tools).toContain("\n  ...FERRAMENTAS_DO_HYPE,\n");
    // Fora da lista de credenciais restritas a cliente, como as outras ações da Mesa: nenhum escopo foi alargado.
    const seguranca = ler("supabase/functions/_shared/mcp-security.ts");
    expect(seguranca).not.toContain("aceleriq_mesa_hype");
    expect(ler("supabase/functions/mcp-server/modulos/mcp-mesas-ponte.ts")).toContain("'mesa_hype_registrar_oportunidade',");
  });
});

// ───────────────────────────────────────────── a tela

describe("o que aparece na visão Da semana", () => {
  it("as da semana atual em diante e as da semana da leitura na tela; nunca as de outro cliente", () => {
    const atual = linha({ id: "atual" });
    const vencidaComNota = linha({ id: "vencida", validade: "2026-12-01", nota: 10 });
    const proxima = linha({ id: "proxima", semana: "2026-12-07" });
    const daLeitura = linha({ id: "da-leitura", semana: "2026-11-16" });
    const antiga = linha({ id: "antiga", semana: "2026-11-09" });
    const deOutro = linha({ id: "de-outro", client_id: OUTRO });
    const todas = [antiga, proxima, deOutro, vencidaComNota, daLeitura, atual];
    // Semana atual primeiro (a que vale antes da vencida), depois a próxima, e por último a semana antiga da leitura.
    expect(oportunidadesDaVisao(todas, CLIENTE, SEMANA, "2026-11-16", HOJE).map((o) => o.id)).toEqual(["atual", "vencida", "proxima", "da-leitura"]);
    // Sem leitura gerada nenhuma: a semana atual e as próximas aparecem do mesmo jeito.
    expect(oportunidadesDaVisao(todas, CLIENTE, SEMANA, null, HOJE).map((o) => o.id)).toEqual(["atual", "vencida", "proxima"]);
    expect(oportunidadesDaVisao(undefined, CLIENTE, SEMANA, null, HOJE)).toEqual([]);
  });

  it("a leitura da tela trata tabela ausente e falta de permissão como lista vazia, e outro erro sobe", async () => {
    for (const erro of [{ code: "PGRST205", message: "Could not find the table 'public.mesa_hype_oportunidades' in the schema cache" }, { code: "42P01", message: "relation does not exist" }, { code: "42501", message: "permission denied for table mesa_hype_oportunidades" }]) {
      mock.erros = { mesa_hype_oportunidades: erro };
      await expect(lerOportunidadesDoHype(CLIENTE)).resolves.toEqual([]);
    }
    mock.erros = { mesa_hype_oportunidades: { code: "57014", message: "canceling statement due to statement timeout" } };
    await expect(lerOportunidadesDoHype(CLIENTE)).rejects.toMatchObject({ code: "57014" });
    mock.erros = {};
    mock.tabelas = { mesa_hype_oportunidades: [linha({ id: "a" }), { id: "sem-titulo", semana: SEMANA }] };
    expect((await lerOportunidadesDoHype(CLIENTE)).map((o) => o.id)).toEqual(["a"]);
  });
});

// O mesmo catálogo mínimo de src/test/mesa-agente-hypes-campanhas-ui.test.tsx (o botão de buscar mostra o custo).
const catalogo: ModeloIa[] = [
  {
    id: "openai:gpt-texto", provedor: "openai", modelo_api: "gpt-texto", tipo: "texto", rotulo: "Texto",
    preco_entrada_1m: 1, preco_saida_1m: 2, preco_cache_1m: null, preco_imagem: null,
    raciocinio: ["low", "medium"], padrao_para: ["estrategista"], ativo: true,
  },
];

const valorDaMesa = (): MesaValor => ({
  clientId: CLIENTE,
  clientName: "Cliente sintético",
  userId: "u-1",
  isAdmin: true,
  podeRecarregar: true,
  saldoUsd: 50,
  catalogo,
  catalogoCarregando: false,
  atualizarCusto: vi.fn(),
  abrirRecarga: vi.fn(),
  abrirChaves: vi.fn(),
  abrirModelos: vi.fn(),
});

function montar() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(h(QueryClientProvider, { client: qc }, h(MesaProvider, { valor: valorDaMesa(), children: h(HypesDaSemana, { onCriarCampanha: vi.fn() }) })));
}

const acoesDoAgente = () => mock.invoke.mock.calls.filter((c) => c[1] && c[1].body && ["buscar_hypes", "pedido_livre", "campanha_criar"].includes(c[1].body.acao));

describe("aba Mês > Radar do nicho > Da semana", () => {
  const hoje = hojeIso();
  const semanaAtual = segundaDaSemanaIso(hoje);
  const hypeGerado = { titulo: "Dia das Crianças", o_que_e: "Data comemorativa", janela: "proximas_semanas", como_usar: "Kit presente", formato: "carrossel", nota: 8.5, fonte: "https://exemplo.com/x" };

  beforeEach(() => {
    mock.invoke.mockReset().mockResolvedValue({ data: {}, error: null });
    mock.tabelas = {};
    mock.erros = {};
    mock.lidas = [];
    try { window.localStorage.clear(); } catch { /* sem armazenamento */ }
  });

  it("semana SEM leitura gerada: a oportunidade registrada aparece, com fonte, destino, gancho e validade", async () => {
    mock.tabelas.mesa_hype_oportunidades = [
      linha({ id: "op-1", semana: semanaAtual, data_fonte: somarDiasIso(hoje, -1), validade: somarDiasIso(hoje, 5) }),
      linha({ id: "op-2", semana: semanaAtual, titulo: "Já passou do ponto", destino: "trafe", nota: null, fonte: "https://exemplo.test/passou", validade: somarDiasIso(hoje, -1) }),
      linha({ id: "op-3", client_id: OUTRO, titulo: "De outro cliente" }),
    ];
    montar();
    expect(await screen.findByText("Oportunidades registradas")).toBeTruthy();
    // A tela continua dizendo que não há leitura gerada, e o botão de buscar segue lá.
    expect(screen.getByText("Nenhuma leitura da semana ainda.")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Buscar o que está em alta agora/ })).toBeTruthy();

    const cartao = screen.getByText("Feriado prolongado na cidade").closest("article") as HTMLElement;
    expect(cartao.getAttribute("data-oportunidade")).toBe("op-1");
    expect(within(cartao).getByText(/hype do momento · para Orion/)).toBeTruthy();
    expect(within(cartao).getByText("Seu fim de semana começa na quinta")).toBeTruthy();
    expect(within(cartao).getByText(/vale até \d{2}\/\d{2}/)).toBeTruthy();
    const link = within(cartao).getByRole("link", { name: "Ver fonte de Feriado prolongado na cidade" });
    expect(link.getAttribute("href")).toBe("https://exemplo.test/noticia/feriado");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    // Só leitura: o cartão não tem botão de gerar, agendar nem publicar.
    expect(within(cartao).queryByRole("button")).toBeNull();

    const vencida = screen.getByText("Já passou do ponto").closest("article") as HTMLElement;
    expect(vencida.hasAttribute("data-vencida")).toBe(true);
    expect(within(vencida).getByText(/venceu em \d{2}\/\d{2}/)).toBeTruthy();
    expect(within(vencida).getByText(/para Trafe/)).toBeTruthy();
    expect(screen.queryByText("De outro cliente")).toBeNull();

    expect(mock.lidas).toContain("mesa_hype_oportunidades");
    expect(acoesDoAgente()).toEqual([]);
  });

  it("semana COM leitura gerada: os cartões gerados seguem iguais e as oportunidades entram à parte", async () => {
    mock.tabelas.mesa_hypes = [{ client_id: CLIENTE, semana: semanaAtual, itens: [hypeGerado], resumo: "Semana de datas", criado_em: new Date().toISOString() }];
    mock.tabelas.mesa_hype_oportunidades = [linha({ id: "op-1", semana: semanaAtual, validade: somarDiasIso(hoje, 5) })];
    montar();
    const gerado = (await screen.findByText("Dia das Crianças")).closest("article") as HTMLElement;
    expect(gerado.hasAttribute("data-cartao-da-semana")).toBe(true);
    expect(within(gerado).getByRole("button", { name: "Criar conteúdo" })).toBeTruthy();
    expect(screen.getByText("Semana de datas")).toBeTruthy();
    const area = (await screen.findByText("Oportunidades registradas")).closest("[data-area='oportunidades']") as HTMLElement;
    expect(within(area).getByText("Feriado prolongado na cidade")).toBeTruthy();
    expect(within(area).queryByText("Dia das Crianças")).toBeNull();
    expect(screen.queryByText("Nenhuma leitura da semana ainda.")).toBeNull();
    expect(acoesDoAgente()).toEqual([]);
  });

  it("legado: sem a tabela (migração pendente) ou sem oportunidade, a aba é a de antes", async () => {
    mock.tabelas.mesa_hypes = [{ client_id: CLIENTE, semana: semanaAtual, itens: [hypeGerado], resumo: null, criado_em: new Date().toISOString() }];
    mock.erros = { mesa_hype_oportunidades: { code: "PGRST205", message: "Could not find the table 'public.mesa_hype_oportunidades' in the schema cache" } };
    const primeira = montar();
    expect(await screen.findByText("Dia das Crianças")).toBeTruthy();
    await waitFor(() => expect(mock.lidas).toContain("mesa_hype_oportunidades"));
    expect(screen.queryByText("Oportunidades registradas")).toBeNull();
    primeira.unmount();

    mock.tabelas = {};
    mock.erros = {};
    montar();
    expect(await screen.findByText("Nenhuma leitura da semana ainda.")).toBeTruthy();
    expect(screen.queryByText("Oportunidades registradas")).toBeNull();
  });
});
