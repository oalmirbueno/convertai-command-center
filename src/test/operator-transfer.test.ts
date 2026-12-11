import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { ModuleKind, ScriptTarget, transpileModule } from "typescript";
import { describe, expect, it } from "vitest";
import * as zod from "zod";
import * as robustez from "../../supabase/functions/mcp-server/modulos/robustez";
import { MCP_VERSION } from "../../supabase/functions/_shared/mcp-release";

/**
 * MCP 2.58.0 (10/12/2026): aceleriq_operator_transfer.
 *
 * Caso real: vínculo 78408586 in_progress com fred depois de uma run documental done. A transferência
 * muda só o vínculo; a autoria confere e troca só `operator` (quem assina); `to_operator` é o destino
 * e nunca vira o operador padrão da credencial.
 */

const raiz = resolve(__dirname, "../..");
const ler = (c: string) => readFileSync(resolve(raiz, c), "utf8");

const MIGRATION = "supabase/migrations/20261210135028_operator_transfer_task.sql";
const MODULO = "supabase/functions/mcp-server/modulos/operador-transferir.ts";
const LINK = "78408586-1111-4111-8111-111111111111";
const ctx = { keyId: "27901254-b463-4f6c-8c39-92bd1884a250", origin: "mcp" };

/** Carrega um módulo TS do Deno com as dependências trocadas (as URLs do esm.sh não rodam no vitest). */
function carregar(caminho: string, deps: Record<string, unknown>) {
  const js = transpileModule(ler(caminho), { compilerOptions: { module: ModuleKind.CommonJS, target: ScriptTarget.ES2022 } }).outputText;
  const exp: Record<string, unknown> = {};
  new Function("exports", "require", "Deno", js)(exp, (n: string) => {
    if (!(n in deps)) throw new Error(`Unexpected dependency: ${n}`);
    return deps[n];
  }, { env: { get: () => undefined } });
  return exp as Record<string, any>;
}

type Rpc = [string, Record<string, unknown>];

function bancoFalso(resposta: { data: unknown; error: unknown }) {
  const rpcs: Rpc[] = [];
  const banco = {
    rpc: async (nome: string, args: Record<string, unknown>) => { rpcs.push([nome, args]); return resposta; },
    from: () => { throw new Error("a transferência só fala com o banco pela RPC"); },
  };
  return { banco, rpcs };
}

function autoriaCom(banco: unknown) {
  return carregar("supabase/functions/mcp-server/modulos/autoria.ts", {
    "./aceleriq-read-services.ts": { db: () => banco },
    "./robustez.ts": robustez,
  });
}

function transferirCom(banco: unknown) {
  return carregar(MODULO, {
    "https://esm.sh/zod@3.23.8": zod,
    "./aceleriq-read-services.ts": { db: () => banco },
    "./aceleriq-operators-services.ts": {
      deepLinkDoVinculo: (l: string | null) => (l ? `https://aceleriq.online/execucao?vinculo=${l}&aba=diario` : null),
    },
  });
}

const RESPOSTA_DO_BANCO = {
  ok: true, transferido: true, ja_estava_no_destino: false, link_id: LINK,
  from_operator: "fred", to_operator: "registro", status_anterior: "in_progress", status: "queued",
  card_status_intocado: "doing", responsavel_humano_intocado: "99999999-9999-4999-8999-999999999999",
};

// ─── 1. Autoria: só `operator` é conferido e trocado ─────────────

describe("autoria da transferência: operator assina, to_operator é destino", () => {
  const PADRAO_DEFAULT = [{ operator_slug: "default", padrao: true }, { operator_slug: "helena", padrao: false }];
  const COM_FRED = [{ operator_slug: "hermes", padrao: true }, { operator_slug: "fred", padrao: false }];
  const tool = { name: "aceleriq_operator_transfer", annotations: { readOnlyHint: false } };

  it("a transferência é escrita assinada (passa pela autoria)", () => {
    const a = autoriaCom({});
    expect(a.assinaComoOperador("aceleriq_operator_transfer", { operator: "fred", link_id: LINK, to_operator: "registro" }, false)).toBe(true);
  });

  it("operator fora da credencial vira o padrão; to_operator NÃO vira o operador padrão da credencial", async () => {
    const a = autoriaCom({});
    const r = await a.prepararAutoria(tool, { operator: "fred", link_id: LINK, to_operator: "registro", note: "assume a pauta" }, ctx, async () => PADRAO_DEFAULT);
    const args = r.args as Record<string, unknown>;
    expect(args.operator).toBe("default");
    expect(args.to_operator).toBe("registro");
    expect(args.to_operator).not.toBe("default");
    expect(args.link_id).toBe(LINK);
    expect(args.note).toBe("assume a pauta");
    expect(r.aviso).toContain("registrado como \"default\"");
  });

  it("to_operator igual a um operador da credencial também fica como veio", async () => {
    const a = autoriaCom({});
    const r = await a.prepararAutoria(tool, { operator: "paperclip", link_id: LINK, to_operator: "helena" }, ctx, async () => PADRAO_DEFAULT);
    expect((r.args as Record<string, unknown>).operator).toBe("default");
    expect((r.args as Record<string, unknown>).to_operator).toBe("helena");
  });

  it("operator da credencial passa sem aviso e o destino segue intacto", async () => {
    const a = autoriaCom({});
    const r = await a.prepararAutoria(tool, { operator: "Fred", link_id: LINK, to_operator: "registro" }, ctx, async () => COM_FRED);
    expect(r.args).toEqual({ operator: "fred", link_id: LINK, to_operator: "registro" });
    expect(r.aviso).toBeUndefined();
  });

  it("credencial sem operador ligado não assina a transferência", async () => {
    const a = autoriaCom({});
    const r = await a.prepararAutoria(tool, { operator: "fred", link_id: LINK, to_operator: "registro" }, ctx, async () => []);
    expect(r.erro).toBeTruthy();
  });

  it("do começo ao fim: a RPC recebe a origem trocada e o destino pedido", async () => {
    const a = autoriaCom({});
    const { banco, rpcs } = bancoFalso({ data: RESPOSTA_DO_BANCO, error: null });
    const m = transferirCom(banco);
    const autoria = await a.prepararAutoria(tool, { operator: "fred", link_id: LINK, to_operator: "registro" }, ctx, async () => PADRAO_DEFAULT);
    await m.FERRAMENTA_DE_TRANSFERIR.handler(autoria.args, ctx);
    expect(rpcs).toHaveLength(1);
    const [nome, args] = rpcs[0];
    expect(nome).toBe("operator_transfer_task");
    expect(args._from_operator_slug).toBe("default");
    expect(args._to_operator_slug).toBe("registro");
    expect(args._link_id).toBe(LINK);
    expect(args._actor).toBe(ctx.keyId);
  });
});

// ─── 2. Serviço e schema ─────────────────────────────────────────

describe("aceleriq_operator_transfer: serviço", () => {
  it("devolve o resultado do banco com card_status_intocado e o deep link do vínculo", async () => {
    const { banco, rpcs } = bancoFalso({ data: RESPOSTA_DO_BANCO, error: null });
    const m = transferirCom(banco);
    const r = await m.FERRAMENTA_DE_TRANSFERIR.handler({ operator: "fred", link_id: LINK, to_operator: "Registro", note: "  assume  " }, ctx);
    expect(r.card_status_intocado).toBe("doing");
    expect(r.status).toBe("queued");
    expect(r.deep_link).toBe(`https://aceleriq.online/execucao?vinculo=${LINK}&aba=diario`);
    expect(r.o_que_nao_mudou).toContain("Card do Kanban");
    expect(rpcs[0][1]).toEqual({ _link_id: LINK, _from_operator_slug: "fred", _to_operator_slug: "registro", _actor: ctx.keyId, _note: "assume" });
  });

  it("schema fechado: campo extra, link_id que não é UUID e destino igual à origem recusam sem chamar o banco", async () => {
    const { banco, rpcs } = bancoFalso({ data: RESPOSTA_DO_BANCO, error: null });
    const t = transferirCom(banco).FERRAMENTA_DE_TRANSFERIR;
    await expect(t.handler({ operator: "fred", link_id: LINK, to_operator: "registro", status: "done" }, ctx)).rejects.toThrow("Invalid input");
    await expect(t.handler({ operator: "fred", link_id: "78408586", to_operator: "registro" }, ctx)).rejects.toThrow("Invalid input");
    await expect(t.handler({ operator: "fred", link_id: LINK }, ctx)).rejects.toThrow("Invalid input");
    await expect(t.handler({ operator: "fred", link_id: LINK, to_operator: " FRED " }, ctx)).rejects.toThrow("mesmo_operador");
    await expect(t.handler({ operator: "fred", link_id: LINK, to_operator: "1abc" }, ctx)).rejects.toThrow("to_operator invalido");
    expect(rpcs).toHaveLength(0);
    expect(t.inputSchema.additionalProperties).toBe(false);
    expect([...t.inputSchema.required].sort()).toEqual(["link_id", "operator", "to_operator"]);
    expect(t.scopes).toEqual(["aceleriq:write"]);
    expect(t.annotations).toMatchObject({ readOnlyHint: false, idempotentHint: true, destructiveHint: false });
  });

  it("erro do banco sai com o código e a dica do próximo passo", async () => {
    const { banco } = bancoFalso({ data: null, error: { message: "not_owner: o vinculo x esta com registro, nao com fred" } });
    const t = transferirCom(banco).FERRAMENTA_DE_TRANSFERIR;
    await expect(t.handler({ operator: "fred", link_id: LINK, to_operator: "prisma" }, ctx)).rejects.toThrow(/operator_transfer_task: not_owner.*Só o dono atual/);
  });
});

// ─── 3. Contrato do RPC ──────────────────────────────────────────

describe("operator_transfer_task: contrato SQL", () => {
  const sql = ler(MIGRATION);
  const corpo = sql.slice(sql.indexOf("create or replace function public.operator_transfer_task("), sql.indexOf("$function$;"));

  it("é uma migration incremental nova, criada no formato do supabase migration new", () => {
    expect(MIGRATION).toMatch(/^supabase\/migrations\/\d{14}_operator_transfer_task\.sql$/);
    expect(corpo.length).toBeGreaterThan(500);
    expect(sql).not.toMatch(/\bdrop\s+(table|function|trigger|policy)\b(?![^\n]*if exists public\.operator_transfer_task)/i);
  });

  it("NÃO contém update em public.tasks nem escreve card, entregas, runs ou publicação", () => {
    expect(sql).not.toMatch(/update\s+(public\.)?tasks\b/i);
    expect(sql).not.toMatch(/assigned_to\s*=/i);
    expect(sql).not.toMatch(/update\s+(public\.)?operator_runs\b/i);
    expect(sql).not.toMatch(/(insert\s+into|update|delete\s+from)\s+(public\.)?(operator_deliveries|operator_participations|operator_approvals|project_memory|editorial_\w+|tasks)\b/i);
    expect(sql).not.toMatch(/\bdelete\s+from\b/i);
    // As únicas escritas: o vínculo e a auditoria.
    const escritas = [...corpo.matchAll(/(update|insert\s+into)\s+public\.(\w+)/gi)].map((m) => m[2]);
    expect(escritas.sort()).toEqual(["operator_audit_log", "operator_task_links"]);
  });

  it("devolve card_status_intocado nas duas saídas (transferido e idempotente)", () => {
    expect(corpo.match(/'card_status_intocado', _card_status/g)).toHaveLength(2);
    expect(corpo).toContain("'responsavel_humano_intocado', _humano");
    expect(corpo).toContain("select t.status, t.assigned_to into _card_status, _humano from public.tasks t where t.id = _tarefa;");
  });

  it("exige staff pelo vínculo e a flag antes de ler ou escrever", () => {
    const guarda = corpo.indexOf("perform app_private.require_rpc_link_staff(_link_id);");
    const flag = corpo.indexOf("flag_key = 'operators_layer'");
    const leitura = corpo.indexOf("from public.operator_task_links where id = _link_id for update");
    expect(guarda).toBeGreaterThan(0);
    expect(corpo).toContain("_actor := app_private.rpc_audit_actor(_actor);");
    expect(flag).toBeGreaterThan(guarda);
    expect(leitura).toBeGreaterThan(flag);
    expect(corpo).toContain("raise exception 'flag_off:");
  });

  it("bloqueia e relê; idempotente no destino antes de exigir a origem como dona", () => {
    const trava = corpo.indexOf("for update;");
    const idempotente = corpo.indexOf("if _link.operator_id = _destino.id then");
    const dono = corpo.indexOf("if _link.operator_id <> _origem.id then");
    const escrita = corpo.indexOf("update public.operator_task_links set");
    expect(trava).toBeGreaterThan(0);
    expect(idempotente).toBeGreaterThan(trava);
    expect(dono).toBeGreaterThan(idempotente);
    expect(escrita).toBeGreaterThan(dono);
    expect(corpo.slice(idempotente, dono)).toContain("'ja_estava_no_destino', true");
    expect(corpo.slice(idempotente, dono)).not.toMatch(/update|insert/i);
    expect(corpo).toContain("raise exception 'not_owner:");
  });

  it("destino ativo e diferente; só vínculo vivo; sem run viva da origem; sem vínculo duplicado no destino", () => {
    expect(corpo).toContain("raise exception 'mesmo_operador:");
    expect(corpo).toContain("if _destino.status <> 'active' then");
    expect(corpo).toContain("if _link.status not in ('queued', 'in_progress', 'review', 'awaiting_input', 'blocked') then");
    expect(corpo).toContain("r.status in ('started', 'progress')");
    expect(corpo).toContain("raise exception 'run_viva:");
    expect(corpo).toContain("raise exception 'destino_ja_tem_vinculo:");
  });

  it("serializa por destino (advisory lock de transação) antes de travar o vínculo e de checar duplicidade", () => {
    const lock = "perform pg_catalog.pg_advisory_xact_lock(\n    pg_catalog.hashtextextended('operator_transfer_task:destino:' || _destino.id::text, 0)\n  );";
    const pos = corpo.indexOf(lock);
    const destinoValidado = corpo.indexOf("if _destino.status <> 'active' then");
    const trava = corpo.indexOf("from public.operator_task_links where id = _link_id for update");
    const duplicidade = corpo.indexOf("select l.id into _irmao from public.operator_task_links l");
    const escrita = corpo.indexOf("update public.operator_task_links set");
    expect(pos).toBeGreaterThan(0);
    expect(corpo.split("pg_advisory_xact_lock(").length - 1).toBe(1);
    expect(pos).toBeGreaterThan(destinoValidado);
    expect(trava).toBeGreaterThan(pos);
    expect(duplicidade).toBeGreaterThan(trava);
    expect(escrita).toBeGreaterThan(duplicidade);
    // Só lock de transação: nada de lock de sessão (que sobreviveria ao commit) nem try_ (que não espera).
    expect(corpo).not.toMatch(/pg_advisory_lock\(|pg_try_advisory|pg_advisory_unlock/);
    // Sem tabela ou índice novo para resolver a corrida.
    expect(sql).not.toMatch(/create\s+(unique\s+)?(table|index)\b/i);
    expect(sql).toContain("-- Serializa por destino ANTES de travar o vínculo e de checar duplicidade");
    expect(sql).toMatch(/--\s+- pg_advisory_xact_lock por operador de destino antes do FOR UPDATE e da checagem de duplicidade/);
  });

  it("muda só os campos combinados do vínculo e grava auditoria com o que foi zerado", () => {
    const set = corpo.slice(corpo.indexOf("update public.operator_task_links set"), corpo.indexOf("returning * into _link;", corpo.indexOf("update public.operator_task_links set")));
    for (const campo of ["operator_id = _destino.id", "status = 'queued'", "agent_run_id = null", "last_evidence = null", "block_reason = null", "approval_required = false", "next_step = coalesce(", "updated_at = now()"]) {
      expect(set).toContain(campo);
    }
    expect(set).not.toMatch(/kanban_task_id|painel_task_id|last_action/);
    expect(corpo).toMatch(/insert into public\.operator_audit_log[\s\S]*_status_velho, 'queued', _evidencia_velha, false, false, _run_velho\)/);
  });

  it("sem acesso anônimo; equipe e serviço executam", () => {
    expect(sql).toContain("revoke all on function public.operator_transfer_task(uuid, text, text, text, text) from public, anon;");
    expect(sql).toContain("grant execute on function public.operator_transfer_task(uuid, text, text, text, text) to authenticated, service_role;");
    expect(sql).not.toMatch(/grant[^;]*operator_transfer_task[^;]*\banon\b/i);
  });

  it("documenta preflight e rollback lógico", () => {
    expect(sql).toContain("-- Preflight");
    expect(sql).toContain("-- Rollback lógico");
  });
});

// ─── 4. Catálogo, guia e versão ──────────────────────────────────

describe("catálogo, guia e versão", () => {
  it("versão 2.58.0 com o changelog da transferência", () => {
    expect(MCP_VERSION).toBe("2.58.0");
    expect(ler("supabase/functions/_shared/mcp-release.ts")).toContain("// 2.58.0 (10/12/2026, PROPOSTA): aceleriq_operator_transfer");
  });

  it("a ferramenta entra no catálogo e no guia da Execução", () => {
    const catalogo = ler("supabase/functions/_shared/mcp-tools.ts");
    expect(catalogo).toContain("import { FERRAMENTA_DE_TRANSFERIR } from '../mcp-server/modulos/operador-transferir.ts';");
    expect(catalogo).toMatch(/operatorAssignTool,\n[^\n]*\n\s+FERRAMENTA_DE_TRANSFERIR,/);
    expect(ler("supabase/functions/mcp-server/modulos/guia-do-painel.ts")).toContain("'aceleriq_operator_assign', 'aceleriq_operator_transfer'");
    expect(ler("supabase/functions/mcp-server/modulos/aceleriq-operators-services.ts")).toContain("transferir: 'Vinculo vivo que deve ir para outro agente: aceleriq_operator_transfer");
  });

  it("a autoria continua reescrevendo só operator (sem campo de destino na regra)", () => {
    const autoria = ler("supabase/functions/mcp-server/modulos/autoria.ts");
    expect(autoria).toContain("return { args: { ...entrada, operator: decisao.operador }, aviso: decisao.aviso, vinculos };");
    expect(autoria).not.toContain("to_operator");
  });
});
