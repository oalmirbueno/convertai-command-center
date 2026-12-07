/**
 * INF-22 (07/12/2026): teste de ponta a ponta LOCAL (PGlite, sem credencial, sem projeto Supabase).
 * As 3 migrations reais + o código real da Mesa Ads (executarNaMeta, desfazerNaMeta, ativarMontagem
 * com a trava) + as ferramentas reais do MCP da garantia, falando com o banco por um cliente falso
 * no formato do supabase-js. A Meta é um grafo falso em memória.
 *
 *   PGLITE_DIR=/caminho/com/node_modules deno run -A supabase/testes/inf22_integracao_runner.ts
 *
 * A trava é ligada SÓ dentro deste banco em memória, para provar que ela barra; nada sai daqui.
 */
import {
  ativarMontagem, desfazerNaMeta, executarNaMeta, type GrafoMeta, type ItemDaAcaoNaConta, MOTIVO_DA_TRAVA,
} from "../functions/mesa-ads/acoes-conta.ts";
import { travaDaGarantia } from "../functions/mesa-ads/trava-aprovacao.ts";
import {
  anularEventoDaGarantia, lerEventosDaGarantia, lerSombraDaGarantia, registrarEventoDaGarantia, registrarOkDoCliente,
  registrarEventoSchema, registrarOkSchema, revogarOkDoCliente, verificarTravaPeloMcp, type BancoDaGarantia,
} from "../functions/mcp-server/modulos/garantia.ts";
import { registrarAtivoNaGarantia } from "../functions/mcp-server/modulos/anuncios-registro.ts";

const dir = Deno.env.get("PGLITE_DIR") ?? "/workspace/atrai";
const { PGlite } = await import(`file://${dir}/node_modules/@electric-sql/pglite/dist/index.js`);
const pg = new PGlite();
const ler = (p: string) => Deno.readTextFileSync(p);
await pg.exec(ler("supabase/testes/inf22_pglite_base.sql"));
for (const m of ["20261207110000_inf22_garantia_eventos", "20261207110100_inf22_trava_aprovacao_anuncio", "20261207110200_inf22_motor_credito_sombra"]) {
  await pg.exec(ler(`supabase/migrations/${m}.sql`));
}

const X = "00000000-0000-0000-0000-0000000000e1";
const Y = "00000000-0000-0000-0000-0000000000e2";
const ADMIN = "00000000-0000-0000-0000-00000000000a";
await pg.exec(`INSERT INTO public.profiles(id) VALUES ('${X}'), ('${Y}');
  INSERT INTO public.user_roles(user_id, role) VALUES ('${ADMIN}', 'admin');`);

// ─── Cliente falso no formato do supabase-js (rpc + from), sempre como service_role ───
type Erro = { code?: string; message?: string } | null;
async function comoServico<T>(fn: () => Promise<T>): Promise<T> {
  await pg.exec(`SELECT set_config('request.jwt.claim.role','service_role',false); SELECT set_config('request.jwt.claim.sub','',false); SET ROLE service_role;`);
  try { return await fn(); } finally { await pg.exec("RESET ROLE;"); }
}
const erroDe = (e: unknown): Erro => ({ code: (e as { code?: string }).code, message: (e as Error).message });

const banco: BancoDaGarantia = {
  async rpc(fn: string, args: Record<string, unknown>) {
    const nomes = Object.keys(args);
    const valores = nomes.map((k) => (args[k] !== null && typeof args[k] === "object" ? JSON.stringify(args[k]) : args[k]));
    const sql = `SELECT * FROM public.${fn}(${nomes.map((k, i) => `${k} => $${i + 1}`).join(", ")})`;
    try {
      const r = await comoServico(() => pg.query(sql, valores));
      const cols = r.fields.map((f: { name: string }) => f.name);
      const escalar = cols.length === 1 && cols[0] === fn;
      return { data: escalar ? (r.rows[0] ? r.rows[0][fn] : null) : r.rows, error: null };
    } catch (e) {
      return { data: null, error: erroDe(e) };
    }
  },
  from(tabela: string) {
    const filtros: string[] = [];
    const valores: unknown[] = [];
    let cols = "*", ordem = "", limite = "";
    const q = {
      select(c: string) { cols = c; return q; },
      eq(k: string, v: unknown) { valores.push(v); filtros.push(`${k} = $${valores.length}`); return q; },
      gte(k: string, v: unknown) { valores.push(v); filtros.push(`${k} >= $${valores.length}`); return q; },
      lte(k: string, v: unknown) { valores.push(v); filtros.push(`${k} <= $${valores.length}`); return q; },
      order(k: string, o?: { ascending?: boolean }) { ordem = ` ORDER BY ${k} ${o && o.ascending === false ? "DESC" : "ASC"}`; return q; },
      limit(n: number) { limite = ` LIMIT ${Number(n)}`; return q; },
      async executar() {
        const sql = `SELECT ${cols} FROM public.${tabela}${filtros.length ? ` WHERE ${filtros.join(" AND ")}` : ""}${ordem}${limite}`;
        try { return { data: (await comoServico(() => pg.query(sql, valores))).rows, error: null }; } catch (e) { return { data: null, error: erroDe(e) }; }
      },
      async maybeSingle() { const r = await q.executar(); return { data: r.data ? r.data[0] ?? null : null, error: r.error }; },
      then(ok: (v: unknown) => unknown, falha?: (e: unknown) => unknown) { return q.executar().then(ok, falha); },
    };
    return q;
  },
};

async function sql<T = Record<string, unknown>>(texto: string, v: unknown[] = []): Promise<T[]> {
  return (await pg.query(texto, v)).rows as T[];
}

// ─── Meta falsa ───
function grafoFalso(estado: Record<string, Record<string, unknown>>) {
  const escritas: { caminho: string; params: Record<string, string> }[] = [];
  const g: GrafoMeta = {
    async ler(caminho) { return estado[caminho] ? { id: caminho, ...estado[caminho] } : null; },
    async escrever(caminho, params) {
      escritas.push({ caminho, params });
      if (estado[caminho] && params.status) estado[caminho].status = params.status;
      return { success: true };
    },
  };
  return { g, escritas };
}
const conta = new Set(["9001"]);
const anuncio = (id: string, campanha: string, conjunto: string, status = "PAUSED") =>
  ({ name: `Anúncio ${id}`, status, effective_status: status, account_id: "act_9001", campaign_id: campanha, adset_id: conjunto });
const itemAtivar = (id: string, metaId: string): ItemDaAcaoNaConta => ({
  id, tipo: "ativar", na_meta: true, alvo: { ref: "n1", nivel: "anuncio", meta_id: metaId, nome: `Anúncio ${metaId}` }, criativo: null, texto: null,
  variacao_pct: null, motivo: "teste", de: { status: "PAUSED", efetivo: "PAUSED", orcamento_diario_brl: null, nome: `Anúncio ${metaId}` },
  para: { status: "ACTIVE" }, limitado: false, indisponivel: null,
});
const trava = (clientId: string, origem: "equipe" | "rotina", prefixo: string) => travaDaGarantia(banco.rpc, {
  clientId, origem, prefixo,
  lerTravaLigada: async () => ((await sql<{ t: boolean }>("SELECT trava_ligada AS t FROM public.garantia_config"))[0]?.t ?? null),
  aoFalhar: () => {},
});
const ctxLivre = { keyId: "teste", origin: null, dataScope: null } as never;
const ctxSoY = { keyId: "teste", origin: null, dataScope: { unrestricted: false, clientIds: [Y] } } as never;

// ─── Cenários ───
const res: { n: number; t: string; ok: boolean; d?: string }[] = [];
const ok = (t: string, cond: boolean, d?: unknown) => res.push({ n: res.length + 1, t, ok: !!cond, d: d === undefined ? undefined : JSON.stringify(d).slice(0, 400) });
async function falha(fn: () => Promise<unknown>): Promise<string | null> { try { await fn(); return null; } catch (e) { return e instanceof Error ? e.message : String(e); } }

// Fatos de dezembro do cliente X (pagamento pelo sistema; abertura pelo MCP).
await comoServico(() => pg.query(`SELECT public.garantia_registrar_evento('${X}','pagamento_confirmado','2026-12-01 10:00-03','sistema','int:x:pag')`));
const abertura = await registrarEventoDaGarantia(registrarEventoSchema.parse({ client_id: X, tipo: "operacao_iniciada", ocorreu_em: "2026-12-02T15:00:00-03:00", chave: "abertura-x-1" }), ctxLivre, banco);
const abertura2 = await registrarEventoDaGarantia(registrarEventoSchema.parse({ client_id: X, tipo: "operacao_iniciada", ocorreu_em: "2026-12-02T15:00:00-03:00", chave: "abertura-x-1" }), ctxLivre, banco);
ok("MCP registra a abertura e a mesma chave devolve o mesmo evento", abertura.evento_id && abertura.evento_id === abertura2.evento_id, abertura);
const ev = (await sql<{ origem: string; registrado_em: string }>("SELECT origem, registrado_em FROM public.garantia_eventos WHERE id = $1", [abertura.evento_id]))[0];
ok("evento do MCP fica com origem mcp e carimbo do servidor", ev?.origem === "mcp" && !!ev.registrado_em, ev);
ok("relatório de segunda sem referencia_id é recusado na entrada", !registrarEventoSchema.safeParse({ client_id: X, tipo: "relatorio_segunda_publicado", chave: "rel-x-0001" }).success);
ok("chave usada para outro cliente é recusada", /outro cliente/.test(await falha(() => registrarEventoDaGarantia(registrarEventoSchema.parse({ client_id: Y, tipo: "operacao_iniciada", ocorreu_em: "2026-12-02T15:00:00-03:00", chave: "abertura-x-1" }), ctxLivre, banco)) ?? ""));
ok("credencial restrita ao cliente Y não grava para X", /data scope/.test(await falha(() => registrarEventoDaGarantia(registrarEventoSchema.parse({ client_id: X, tipo: "criativo_entregue", chave: "cri-x-0001" }), ctxSoY, banco)) ?? ""));
await registrarEventoDaGarantia(registrarEventoSchema.parse({ client_id: X, tipo: "relatorio_segunda_publicado", ocorreu_em: new Date(Date.now() - 60_000).toISOString(), chave: "rel-x-0712", referencia_id: "ritual-0712",
  relatorio: { conversas: 14, custo_por_conversa: 19.9, decisoes: [{ o_que: "reforçou o conjunto de remarketing", porque: "custo 30% menor" }] } }), ctxLivre, banco);

// OK da campanha 555000 (portal) em 03/12.
const okC = await registrarOkDoCliente(registrarOkSchema.parse({ client_id: X, escopo: "campanha", campanha_id: "555000", aprovado_em: "2026-12-03T10:00:00-03:00", canal: "portal", chave: "ok-x-555000" }), ctxLivre, banco);
ok("MCP registra o OK da campanha", !!okC.aprovacao_id, okC);
ok("OK por WhatsApp sem prova é recusado na entrada", !registrarOkSchema.safeParse({ client_id: X, escopo: "campanha", campanha_id: "555000", aprovado_em: "2026-12-03T10:00:00-03:00", canal: "whatsapp", chave: "ok-x-sem-prova" }).success);

// Mesa Ads (equipe), trava DESLIGADA.
const estado: Record<string, Record<string, unknown>> = {
  "777001": anuncio("777001", "555000", "666000"),
  "777002": anuncio("777002", "555999", "666999"),
};
let f = grafoFalso(estado);
const r1 = await executarNaMeta(itemAtivar("a1", "777001"), f.g, null, conta, trava(X, "equipe", "mesa:m1"));
ok("equipe ativa anúncio da campanha com OK: escreve ACTIVE", r1.ok && estado["777001"].status === "ACTIVE", r1);
const r2 = await executarNaMeta(itemAtivar("a2", "777002"), f.g, null, conta, trava(X, "equipe", "mesa:m1"));
ok("trava desligada: anúncio sem OK também ativa (como hoje)", r2.ok && estado["777002"].status === "ACTIVE", r2);
const dec = await sql<{ meta_ad_id: string; permitido: boolean; teria_bloqueado: boolean; motivo: string; origem: string; meta_campaign_id: string; meta_adset_id: string }>(
  "SELECT meta_ad_id, permitido, teria_bloqueado, motivo, origem, meta_campaign_id, meta_adset_id FROM public.ads_trava_decisoes ORDER BY decidido_em, meta_ad_id");
ok("cada ativação deixou uma decisão, com campanha e conjunto lidos da Meta",
  dec.length === 2 && dec.every((d) => d.origem === "equipe" && d.permitido) && dec.find((d) => d.meta_ad_id === "777001")?.motivo === "ok_do_cliente"
  && dec.find((d) => d.meta_ad_id === "777002")?.teria_bloqueado === true && dec.find((d) => d.meta_ad_id === "777001")?.meta_adset_id === "666000", dec);
const ativos = await sql<{ meta_ad_id: string; origem: string }>("SELECT meta_ad_id, origem FROM public.garantia_eventos WHERE tipo = 'anuncio_ativo' ORDER BY meta_ad_id");
ok("cada ACTIVE virou o fato anuncio_ativo (origem mesa_ads)", ativos.length === 2 && ativos.every((a) => a.origem === "mesa_ads"), ativos);

// Desfazer uma pausa (reativar) pela rotina: o que já teve OK não pede OK novo.
estado["777001"].status = "PAUSED";
const pausa: ItemDaAcaoNaConta = { ...itemAtivar("p1", "777001"), tipo: "pausar", de: { status: "ACTIVE", efetivo: "ACTIVE", orcamento_diario_brl: null, nome: "x" }, para: { status: "PAUSED" }, resultado: { ok: true } };
const d1 = await desfazerNaMeta(pausa, f.g, conta, trava(X, "rotina", "rotina:r1"));
const reat = (await sql<{ acao: string; origem: string; teria_bloqueado: boolean }>("SELECT acao, origem, teria_bloqueado FROM public.ads_trava_decisoes WHERE acao = 'reativar'"))[0];
ok("desfazer a pausa reativa pela trava (rotina) e não pede OK novo", d1.ok && estado["777001"].status === "ACTIVE" && reat?.origem === "rotina" && reat.teria_bloqueado === false, { d1, reat });

// MCP: perguntar à trava antes de ativar fora do painel.
const tv = await verificarTravaPeloMcp({ client_id: X, acao: "ativar", nivel: "anuncio", campanha_id: "555999", conjunto_id: "666999", anuncio_id: "777003", chave: "tv-x-777003" }, ctxLivre, banco);
ok("MCP: trava desligada permite, marca teria_bloqueado e explica", tv.permitido === true && tv.teria_bloqueado === true && /OK do cliente/.test(String(tv.o_que_fazer)), tv);
const ra = await registrarAtivoNaGarantia({ client_id: X, conta_id: "act_9001", alvo_tipo: "anuncio", alvo_id: "777004", alvo_nome: "x", acao: "ativar", motivo: "teste", operator: "hermes", campanha_id: "555000", conjunto_id: "666000" }, "11111111-1111-1111-1111-111111111111", ctxLivre, banco as never);
ok("aceleriq_ads_registrar_acao ativar grava anuncio_ativo (origem mcp)", !!ra && "evento_id" in ra, ra);

// Sombra de dezembro (agora): aprovação falhou (777002 sem OK; 777003 só perguntou), não cobrado.
const sombra = await lerSombraDaGarantia({ mes: "2026-12", client_id: X }, ctxLivre, banco);
const cx = sombra.clientes[0];
const apr = cx?.itens.find((i) => i.item === "aprovacao_anuncio");
ok("sombra do MCP: aprovação falhou, crédito que teria saído >= 50%, cobrado=false", sombra.cobrado === false && apr?.situacao === "falhou" && cx.credito_teria_pct >= 50, cx);
const sombraY = await lerSombraDaGarantia({ mes: "2026-12" }, ctxSoY, banco);
ok("sombra do mês respeita o escopo da credencial (só Y)", sombraY.clientes.every((c) => c.client_id === Y), sombraY.clientes.map((c) => c.client_id));
const evs = await lerEventosDaGarantia({ client_id: X, limite: 100 }, ctxLivre, banco);
ok("MCP lê os fatos válidos do cliente", evs.total >= 6, evs.total);
const an = await anularEventoDaGarantia({ evento_id: String(ra && "evento_id" in ra ? ra.evento_id : ""), motivo: "registrado no anúncio errado", chave: "anula-ra-0001" }, ctxLivre, banco);
const evs2 = await lerEventosDaGarantia({ client_id: X, limite: 100 }, ctxLivre, banco);
ok("anular tira o fato da leitura e o original fica guardado", evs2.total === evs.total - 1 && (await sql("SELECT 1 FROM public.garantia_eventos WHERE id = $1", [an.evento_anulado])).length === 1, { antes: evs.total, depois: evs2.total });

// Trava LIGADA só neste banco em memória (prova de que barra). Admin, com motivo e histórico.
await pg.exec(`SELECT set_config('request.jwt.claim.role','authenticated',false); SELECT set_config('request.jwt.claim.sub','${ADMIN}',false);`);
await pg.query("SELECT public.garantia_config_alterar($1::jsonb, $2)", [JSON.stringify({ trava_ligada: true }), "teste local: provar que a trava barra"]);
estado["777005"] = anuncio("777005", "555999", "666999");
estado["777006"] = anuncio("777006", "555000", "666111");
f = grafoFalso(estado);
const r3 = await executarNaMeta(itemAtivar("a3", "777005"), f.g, null, conta, trava(X, "rotina", "rotina:r2"));
ok("trava ligada: sem OK não escreve nada na Meta e explica", !r3.ok && r3.motivo === MOTIVO_DA_TRAVA.sem_ok_do_cliente && f.escritas.length === 0 && estado["777005"].status === "PAUSED", r3);
const r4 = await executarNaMeta(itemAtivar("a4", "777006"), f.g, null, conta, trava(X, "rotina", "rotina:r2"));
ok("trava ligada: variação nova dentro da campanha com OK ativa", r4.ok && estado["777006"].status === "ACTIVE", r4);
const montagem: ItemDaAcaoNaConta = { ...itemAtivar("mt", "x"), tipo: "montar_campanha_do_plano", alvo: null, resultado: { ok: true, criado: { campanha_id: "558000", conjunto_id: "668000", anuncio_ids: "778000" } } };
estado["558000"] = { status: "PAUSED", account_id: "act_9001" }; estado["668000"] = { status: "PAUSED" }; estado["778000"] = { status: "PAUSED" };
f = grafoFalso(estado);
const r5 = await ativarMontagem(montagem, f.g, conta, trava(X, "equipe", "montagem:m2"));
ok("trava ligada: campanha montada nova sem OK não ativa nada", !r5.ok && f.escritas.length === 0 && estado["558000"].status === "PAUSED", r5);
const sem = travaDaGarantia(async () => ({ data: null, error: { code: "XX000", message: "caiu" } }), { clientId: X, origem: "rotina", prefixo: "t", lerTravaLigada: async () => true });
ok("trava ligada e banco fora: recusa (não ativa no escuro)", (await sem.verificar({ acao: "ativar", nivel: "anuncio", campanha: null, conjunto: null, anuncio: "1", item: "i" })).permitido === false);
const tv2 = await verificarTravaPeloMcp({ client_id: X, acao: "ativar", nivel: "anuncio", campanha_id: "555999", anuncio_id: "777009", chave: "tv-x-777009" }, ctxLivre, banco);
ok("MCP com trava ligada: permitido=false e 'NÃO ative'", tv2.permitido === false && /NÃO ative/.test(String(tv2.o_que_fazer)), tv2);
await pg.exec(`SELECT set_config('request.jwt.claim.role','authenticated',false); SELECT set_config('request.jwt.claim.sub','${ADMIN}',false);`);
await pg.query("SELECT public.garantia_config_alterar($1::jsonb, $2)", [JSON.stringify({ trava_ligada: false }), "teste local: trava volta a desligada"]);
const cfg = (await sql<{ trava_ligada: boolean; n: number }>("SELECT trava_ligada, (SELECT count(*)::int FROM public.garantia_config_historico) AS n FROM public.garantia_config"))[0];
ok("trava volta a desligada e as duas mudanças ficaram no histórico", cfg.trava_ligada === false && cfg.n === 2, cfg);

// Banco sem a DDL (função ausente): a Mesa Ads segue como hoje.
const semDDL = travaDaGarantia(async () => ({ data: null, error: { code: "PGRST202", message: "not found" } }), { clientId: X, origem: "equipe", prefixo: "t" });
ok("sem as migrations no banco: segue como hoje (permite, sem registro)", (await semDDL.verificar({ acao: "ativar", nivel: "anuncio", campanha: null, conjunto: null, anuncio: "1", item: "i" })).permitido === true);
const revog = await revogarOkDoCliente({ aprovacao_id: String(okC.aprovacao_id), revogado_em: new Date(Date.now() - 60_000).toISOString(), canal: "portal", chave: "revoga-x-555000" }, ctxLivre, banco);
ok("MCP revoga o OK sem apagar o original", !!revog.revogacao_id && (await sql("SELECT 1 FROM public.ads_aprovacoes WHERE id = $1", [okC.aprovacao_id])).length === 1, revog);

for (const r of res) console.log(r.ok ? "OK  " : "FAIL", String(r.n).padStart(2), r.t, r.ok ? "" : r.d ?? "");
console.log(`${res.filter((r) => r.ok).length}/${res.length} passed`);
await pg.close();
if (res.some((r) => !r.ok)) Deno.exit(1);
