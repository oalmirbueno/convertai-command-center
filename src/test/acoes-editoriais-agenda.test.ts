// @vitest-environment node

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * MCP 2.51.0 (02/12/2026): arquivar/restaurar post e reabrir cancelada sem data.
 * Contrato estático da migration 20261202190000 e do módulo das tools. O
 * comportamento no banco está em
 * supabase/tests/database/acoes_editoriais_arquivar_restaurar_reabrir.test.sql.
 */

const ler = (caminho: string) => readFileSync(resolve(process.cwd(), caminho), "utf8");
const migration = ler("supabase/migrations/20261202190000_acoes_editoriais_arquivar_restaurar_reabrir.sql");
const modulo = ler("supabase/functions/mcp-server/modulos/acoes-editoriais.ts");

/** Corpo de uma função da migration, do CREATE até o fecho do bloco. */
function corpo(nome: string, fecho: "$body$;" | "$fn$;") {
  const inicio = migration.indexOf(`CREATE OR REPLACE FUNCTION public.${nome}(`);
  expect(inicio, nome).toBeGreaterThan(-1);
  const fim = migration.indexOf(fecho, inicio);
  expect(fim, nome).toBeGreaterThan(inicio);
  return migration.slice(inicio, fim);
}

/** Só o SQL executável: sem as linhas de comentário. */
const semComentarios = (sql: string) => sql.split("\n").filter((linha) => !linha.trim().startsWith("--")).join("\n");

describe("guarda do post arquivado: uma passagem estreita, com prova na transação", () => {
  it("troca só a linha da recusa, uma vez, e falha fechada se o trecho não existir", () => {
    expect(migration).toContain("pg_get_functiondef('public.editorial_posts_guard()'::regprocedure)");
    expect(migration).toContain("$a$RAISE EXCEPTION 'archived editorial posts are immutable';$a$");
    expect(migration).toContain(
      "IF NOT public.editorial_post_restore_is_authorized(to_jsonb(OLD), to_jsonb(NEW)) THEN RAISE EXCEPTION 'archived editorial posts are immutable'; END IF;",
    );
    expect(migration).toContain("RAISE EXCEPTION 'guarda do post: recusa do arquivado nao encontrada uma vez';");
    // A guarda inteira não é reescrita aqui: as outras regras seguem as que estão no banco.
    expect(migration).not.toContain("CREATE OR REPLACE FUNCTION public.editorial_posts_guard");
  });

  it("a prova exige a transição exata, a pessoa real, a permissão, as versões e o evento desta transação", () => {
    const prova = corpo("editorial_post_restore_is_authorized", "$fn$;");
    expect(prova).toContain("_actor uuid := auth.uid();");
    expect(prova).toContain("IF _actor IS NULL OR _old IS NULL OR _new IS NULL THEN");
    expect(prova).toContain("ARRAY['production_status', 'archived_at', 'version', 'updated_at']");
    expect(prova).toContain("(_new - _livres) IS DISTINCT FROM (_old - _livres)");
    expect(prova).toContain("_para NOT IN ('draft', 'production', 'ready')");
    expect(prova).toContain("public.editorial_can_publish_client(_client_id)");
    expect(prova).toContain("restore.actor_id = _actor");
    expect(prova).toContain("restore.metadata->>'archived_version' = _versao::text");
    expect(prova).toContain("restore.metadata->>'version' = (_versao + 1)::text");
    expect(prova).toContain("archive.metadata->>'reversible' = 'true'");
    expect(prova).toContain("archive.metadata->>'source' = 'arquivar_post_editorial_reversivel'");
    expect(prova).toContain("archive.from_status = _para");
    expect(prova).toContain("cardinality(_eventos) <> 1");
    expect(prova).toContain("RETURN public.editorial_event_is_from_current_transaction(_eventos[1]);");

    const transacao = corpo("editorial_event_is_from_current_transaction", "$fn$;");
    expect(transacao).toContain("event.xmin::text::bigint");
    expect(transacao).toContain("pg_catalog.transaction_timestamp()");
    expect(transacao).toContain("pg_catalog.txid_status(_candidato) = 'in progress'");
  });

  it("sem set_config, sem troca de papel e sem abrir escrita direta", () => {
    const sql = semComentarios(migration);
    expect(sql).not.toMatch(/set_config/i);
    expect(sql).not.toMatch(/request\.jwt/i);
    expect(sql).not.toMatch(/SET\s+(LOCAL\s+)?ROLE/i);
    expect(sql).not.toMatch(/purge_in_progress/i);
    expect(sql).not.toMatch(/GRANT\s+(INSERT|UPDATE|DELETE|ALL)/i);
    expect(sql).not.toMatch(/GRANT[^;]*\sTO\s[^;]*\b(service_role|anon|PUBLIC)\b/);
    expect(sql).not.toMatch(/(DISABLE|DROP)\s+TRIGGER/i);
    expect(sql).not.toMatch(/\bDELETE\s+FROM\b/i);
    expect(migration).toContain(
      "REVOKE ALL ON FUNCTION public.editorial_post_restore_is_authorized(jsonb, jsonb)\n  FROM PUBLIC, anon, authenticated, service_role;",
    );
    expect(migration).toContain(
      "REVOKE ALL ON FUNCTION public.editorial_event_is_from_current_transaction(uuid)\n  FROM PUBLIC, anon, authenticated, service_role;",
    );
    for (const assinatura of [
      "arquivar_post_editorial_reversivel(uuid, integer, text, uuid)",
      "restaurar_post_editorial_arquivado(uuid, integer, text, uuid)",
      "reabrir_publicacao_cancelada_sem_data(uuid, integer, integer)",
    ]) {
      expect(migration).toContain(`REVOKE ALL ON FUNCTION public.${assinatura}\n  FROM PUBLIC, anon, service_role;`);
      expect(migration).toContain(`GRANT EXECUTE ON FUNCTION public.${assinatura}\n  TO authenticated;`);
    }
  });
});

describe("A) arquivar e restaurar", () => {
  const arquivar = corpo("arquivar_post_editorial_reversivel", "$body$;");
  const restaurar = corpo("restaurar_post_editorial_arquivado", "$body$;");

  it("usam a trava da casa, a pessoa real e a permissão de publicar no cliente", () => {
    for (const f of [arquivar, restaurar]) {
      expect(f).toContain("SECURITY DEFINER");
      expect(f).toContain("SET search_path TO ''");
      expect(f).toContain("PERFORM public.editorial_lock_task_sync();");
      expect(f).toContain("_actor uuid := auth.uid();");
      expect(f).toContain("public.editorial_can_publish_client(_post.client_id)");
      expect(f).toContain("USING ERRCODE = 'P0001'");
      expect(f).toContain("must have 10 to 500 characters");
    }
  });

  it("arquivar trava e confere as publicações na mesma transação e recusa qualquer uma viva", () => {
    expect(arquivar).toMatch(/FROM public\.editorial_publications AS publication\s+WHERE publication\.post_id = _post\.id\s+ORDER BY publication\.id\s+FOR UPDATE;/);
    expect(arquivar).toContain("count(*) FILTER (WHERE publication.status <> 'cancelled')");
    expect(arquivar).toContain("RAISE EXCEPTION 'post has publications that are not cancelled; nothing was changed';");
    // A recusa vem antes da única escrita no post.
    expect(arquivar.indexOf("not cancelled; nothing was changed")).toBeLessThan(arquivar.indexOf("UPDATE public.editorial_posts"));
    expect(arquivar).toContain("production_status = 'archived',\n    archived_at = now()");
  });

  it("nenhuma das duas escreve em publicação, tarefa, arquivo ou estado interno", () => {
    for (const f of [arquivar, restaurar]) {
      expect(f.match(/\bUPDATE\s+public\.\w+/g)).toEqual(["UPDATE public.editorial_posts"]);
      expect(f.match(/\bINSERT\s+INTO\s+public\.\w+/g)).toEqual(["INSERT INTO public.editorial_events"]);
      expect(f).not.toMatch(/transition_editorial_publication|save_editorial_post|archive_editorial_post/);
      expect(f).not.toMatch(/avisar|notif|net\.http|cron\./i);
      expect(f).toContain("would change the linked task");
    }
  });

  it("o evento do arquivamento guarda a evidência do estado anterior real", () => {
    for (const chave of [
      "'previous_version', _versao_antes",
      "'previous_production_status', _antes",
      "'reversible', true",
      "'source', 'arquivar_post_editorial_reversivel'",
      "'mutation_id', p_mutation_id",
      "'reason', _motivo",
      "'primary_file_id', _post.primary_file_id",
      "'task_id', _internal.task_id",
      "'approval_fingerprint', _internal.approval_fingerprint",
      "'publications', _publicacoes",
    ]) {
      expect(arquivar).toContain(chave);
    }
  });

  it("restaurar só desfaz o arquivamento reversível, sem nada ter mudado, e grava a prova antes da escrita", () => {
    expect(restaurar).toContain("event.metadata->>'reversible' = 'true'");
    expect(restaurar).toContain("event.metadata->>'source' = 'arquivar_post_editorial_reversivel'");
    expect(restaurar).toContain("event.metadata->>'version' = _post.version::text");
    expect(restaurar).toContain("RAISE EXCEPTION 'this archive was not made by the reversible archive action; restore is refused';");
    expect(restaurar).toContain("RAISE EXCEPTION 'post has publications that are not cancelled; nothing was changed';");
    expect(restaurar).toContain("the archived post no longer matches its archive evidence");
    expect(restaurar).toContain("a newer revision of this post exists");
    expect(restaurar).toContain("already linked to another active content");
    expect(restaurar).toContain("public.editorial_current_post_id_for_task(_internal.task_id) IS NOT NULL");
    expect(restaurar).toContain("'post_restored'");
    expect(restaurar).toContain("'archived_version', _versao_arquivada");
    expect(restaurar).toContain("'archive_event_id', _arquivo.id");
    expect(restaurar.indexOf("INSERT INTO public.editorial_events")).toBeLessThan(restaurar.indexOf("UPDATE public.editorial_posts"));
    expect(restaurar).toContain("production_status = _volta,\n    archived_at = NULL");
  });
});

describe("B) reabrir cancelada sem data", () => {
  const reabrir = corpo("reabrir_publicacao_cancelada_sem_data", "$body$;");

  it("confere a impressão digital ANTES da transição que a refaz", () => {
    const conferencia = reabrir.indexOf("public.editorial_compute_approval_fingerprint(_post.id)");
    const transicao = reabrir.indexOf("PERFORM public.transition_editorial_publication_unlocked(");
    expect(conferencia).toBeGreaterThan(-1);
    expect(transicao).toBeGreaterThan(conferencia);
    expect(reabrir).toContain("RAISE EXCEPTION 'editorial approval snapshot changed; create a revision in the Agenda';");
  });

  it("só cancelada, com as duas versões, conteúdo pronto, mídia aprovada e a mesma legenda", () => {
    expect(reabrir).toContain("PERFORM public.editorial_lock_task_sync();");
    expect(reabrir).toContain("public.editorial_can_publish_client(_client_id)");
    expect(reabrir).toContain("IF _pub.status IS DISTINCT FROM 'cancelled' THEN");
    expect(reabrir).toContain("IF _pub.version <> p_expected_version THEN");
    expect(reabrir).toContain("IF _post.version <> p_expected_post_version THEN");
    expect(reabrir).toContain("IF _post.production_status <> 'ready' THEN");
    expect(reabrir).toContain("_arquivo IS DISTINCT FROM _post.primary_file_id");
    expect(reabrir).toContain("public.editorial_file_is_publishable_media(");
    expect(reabrir).toContain("IF _pub.caption IS DISTINCT FROM _post.default_caption THEN");
  });

  it("usa a transição canônica 'reopen', sem data, e exige plano sem data e sem selo no fim", () => {
    expect(reabrir).toMatch(/transition_editorial_publication_unlocked\(\s*_pub\.id,\s*'reopen',\s*_pub\.version,\s*NULL, NULL, NULL, NULL, NULL, NULL, NULL\s*\)/);
    expect(reabrir).not.toMatch(/'schedule'|'publish'|'cancel'/);
    expect(reabrir).not.toMatch(/\b(UPDATE|INSERT\s+INTO|DELETE\s+FROM)\s+public\./);
    expect(reabrir).toContain("_pub.status IS DISTINCT FROM 'planned'");
    expect(reabrir).toContain("OR _pub.scheduled_at IS NOT NULL");
    expect(reabrir).toContain("OR COALESCE(_selo, true) THEN");
    expect(reabrir).toContain("RAISE EXCEPTION 'reopen did not end as an undated plan without the approval seal; nothing was changed';");
  });
});

describe("C) cancelar plano com aprovação pendente ou reprovada: a guarda geral não muda", () => {
  it("a migration não reescreve a transição nem a recusa do cancelamento em aprovação", () => {
    expect(migration).not.toContain("CREATE OR REPLACE FUNCTION public.transition_editorial_publication");
    expect(migration).not.toContain("pg_get_functiondef('public.transition_editorial_publication");
    expect(semComentarios(migration)).not.toContain("cannot cancel a plan while its approval is in progress");
    const doc = ler("docs/security/2026-12-02-acoes-editoriais-agenda.md");
    expect(doc).toContain("cannot cancel a plan while its approval is in progress; create a revision");
    expect(doc).toContain("withdraw_file_client_approval");
  });
});

describe("tools do MCP: pessoa real, fronteira do cliente e nada além das três RPCs", () => {
  it("exige OAuth da própria pessoa e o cliente no escopo antes de escrever", () => {
    expect(modulo).toContain("if (ctx.dataScope?.source !== 'oauth' || !ctx.userAccessToken) {");
    expect(modulo).toContain("if (!dataScopeAllowsClient(ctx.dataScope, clientId)) {");
    expect(modulo.match(/exigirPessoaOAuth\(ctx\);/g)?.length).toBe(3);
    // Não empresta sessão do dono da chave nem chama mesa ou serviço de escrita.
    expect(modulo).not.toMatch(/sessaoDoDonoDaChave|chamarMesa|auth\.admin|generateLink/);
    expect(modulo).not.toMatch(/\.(insert|update|upsert|delete)\(/);
  });

  it("só chama as três RPCs novas, com versão esperada e idempotência", () => {
    const chamadas = [...modulo.matchAll(/await chamar\(deps, '([a-z_]+)'/g)].map((m) => m[1]);
    expect(chamadas).toEqual([
      "arquivar_post_editorial_reversivel",
      "restaurar_post_editorial_arquivado",
      "reabrir_publicacao_cancelada_sem_data",
    ]);
    expect(modulo.match(/await deps\.umaVez\(/g)?.length).toBe(3);
    expect(modulo).not.toMatch(/p_scheduled_at|scheduled_at:\s*input/);
    expect(modulo).toContain("confirmar: z.literal(true),");
  });
});
