// @vitest-environment node
// Ensaio PGlite em memória da migration 20261216120000 (pulado sem o PGlite local).
import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";

const pglite = resolve(process.env.PGLITE_PATH ?? resolve(__dirname, "../../../ensaio1412/node_modules/@electric-sql/pglite"));
const migration = resolve(__dirname, "../../supabase/migrations/20261216120000_tarefas_arquivo_e_conclusao.sql");
const rollback = resolve(__dirname, "../../docs/preview/2026-12-16-tarefas-rollback.sql");
const ADMIN = "00000000-0000-0000-0000-00000000000a";
const EQUIPE = "00000000-0000-0000-0000-00000000000b";
const CLIENTE = "00000000-0000-0000-0000-00000000000c";
const T = "10000000-0000-0000-0000-000000000002";

const STUB = `
create role authenticated; create role anon;
create schema auth;
create table auth.atual (uid uuid);
create function auth.uid() returns uuid language sql stable as $$ select uid from auth.atual limit 1 $$;
create type public.app_role as enum ('admin','manager','client');
create table public.user_roles (user_id uuid, role public.app_role);
create function public.has_role(_u uuid, _r public.app_role) returns boolean language sql stable as
  $$ select exists(select 1 from public.user_roles where user_id = _u and role = _r) $$;
create table public.tasks (
  id uuid primary key default gen_random_uuid(), project_id uuid not null default gen_random_uuid(),
  title text not null, status text not null default 'todo', due_date date, deleted_at timestamptz,
  updated_at timestamptz not null default now());
insert into public.user_roles values ('${ADMIN}','admin'), ('${EQUIPE}','manager'), ('${CLIENTE}','client');
insert into auth.atual values (null);
insert into public.tasks (id, title, status, due_date) values
  ('10000000-0000-0000-0000-000000000001','legada concluída','done','2026-12-01'),
  ('${T}','aberta','todo','2026-12-20');
grant usage on schema public, auth to authenticated, anon;
grant select, update on auth.atual to authenticated;
grant select on public.user_roles to authenticated;
-- Como no Supabase: a API tem escrita ampla em tasks (a RLS da equipe libera update).
grant select, insert, update on public.tasks to authenticated;
`;

async function abrir() {
  const { PGlite } = await import(/* @vite-ignore */ pathToFileURL(join(pglite, "dist/index.js")).href);
  const db = new PGlite();
  await db.exec(STUB);
  await db.exec(readFileSync(migration, "utf8"));
  // Simula a requisição da API: papel authenticated + uid do JWT.
  const como = async (u: string | null) => {
    await db.exec("reset role");
    await db.query("update auth.atual set uid = $1", [u]);
    if (u) await db.exec("set role authenticated");
  };
  const um = async (sql: string, p: unknown[] = []) => (await db.query(sql, p)).rows[0] as any;
  return { db, como, um };
}

describe.skipIf(!existsSync(join(pglite, "dist/index.js")))("PGlite: arquivo e conclusão de tarefas", () => {
  it("aplica, arquiva/restaura com auditoria e grava conclusão só na transição", async () => {
    const { db, como, um } = await abrir();
    await db.exec(readFileSync(migration, "utf8")); // idempotente

    // Sem backfill: legada concluída continua sem completed_at.
    expect((await um("select completed_at from tasks where title='legada concluída'")).completed_at).toBeNull();
    // Motivo e autor não existem na linha de tasks (o portal do cliente lê tasks).
    const cols = (await db.query("select column_name from information_schema.columns where table_name='tasks'")).rows.map((r: any) => r.column_name);
    expect(cols).toContain("archived_at");
    expect(cols).not.toContain("archive_reason");
    expect(cols).not.toContain("archived_by");

    const antes = await um("select status, due_date from tasks where id=$1", [T]);

    await como(EQUIPE);
    await expect(db.query("select archive_task($1,'duplicada')", [T])).rejects.toThrow(/admin/);
    await como(ADMIN);
    await expect(db.query("select archive_task($1,' ')", [T])).rejects.toThrow(/motivo/);
    await db.query("select archive_task($1,'duplicada da pauta')", [T]);
    const arq = await um("select * from tasks where id=$1", [T]);
    expect(arq.archived_at).not.toBeNull();
    expect(arq.status).toBe(antes.status);
    expect(String(arq.due_date)).toBe(String(antes.due_date));
    await expect(db.query("select archive_task($1,'de novo')", [T])).rejects.toThrow(/arquivada/);
    await db.query("select restore_task($1,'arquivada por engano')", [T]);
    expect((await um("select archived_at from tasks where id=$1", [T])).archived_at).toBeNull();

    // Conclusão real, reabertura e nova conclusão.
    await db.query("update tasks set status='done' where id=$1", [T]);
    const c1 = (await um("select completed_at from tasks where id=$1", [T])).completed_at;
    expect(c1).not.toBeNull();
    await db.query("update tasks set completed_at='2020-01-01' where id=$1", [T]); // tentativa de forjar passado
    expect(String((await um("select completed_at from tasks where id=$1", [T])).completed_at)).toBe(String(c1));
    await db.query("update tasks set status='in_progress' where id=$1", [T]);
    expect((await um("select completed_at from tasks where id=$1", [T])).completed_at).toBeNull();
    await db.query("update tasks set status='completed' where id=$1", [T]);
    expect((await um("select completed_at from tasks where id=$1", [T])).completed_at).not.toBeNull();

    const hist = (await db.query("select action, reason, actor from task_history where task_id=$1 order by created_at, action", [T])).rows as any[];
    expect(hist.map((h) => h.action).sort()).toEqual(["archive", "complete", "complete", "reopen", "restore"]);
    expect(hist.find((h) => h.action === "archive").reason).toBe("duplicada da pauta");
    expect(hist.find((h) => h.action === "archive").actor).toBe(ADMIN);

    // Histórico sem exclusão nem edição (nem pelo dono da tabela).
    await como(null);
    await expect(db.query("delete from task_history")).rejects.toThrow(/somente inserção/);
    await expect(db.query("update task_history set reason='x'")).rejects.toThrow(/somente inserção/);
    // Motivo obrigatório também no banco.
    await expect(db.query("insert into task_history (task_id, action) values ($1,'archive')", [T])).rejects.toThrow();
    await db.close();
  }, 60_000);

  it("bloqueia gravação direta de arquivamento pela API, inclusive por admin", async () => {
    const { db, como, um } = await abrir();
    for (const quem of [EQUIPE, ADMIN, CLIENTE]) {
      await como(quem);
      await expect(db.query("update tasks set archived_at = now() where id=$1", [T])).rejects.toThrow(/archive_task/);
      await expect(db.query("insert into tasks (title, archived_at) values ('forjada', now())")).rejects.toThrow(/archive_task/);
    }
    // Edição comum continua liberada (sem tocar em archived_at, inclusive reenviando o mesmo valor).
    await como(EQUIPE);
    await db.query("update tasks set title='aberta (editada)', archived_at = archived_at where id=$1", [T]);
    expect((await um("select title from tasks where id=$1", [T])).title).toBe("aberta (editada)");
    // Pela RPC (admin) passa; e depois a equipe não consegue desarquivar direto.
    await como(ADMIN);
    await db.query("select archive_task($1,'duplicada da pauta')", [T]);
    await como(EQUIPE);
    await expect(db.query("update tasks set archived_at = null where id=$1", [T])).rejects.toThrow(/restore_task/);
    await expect(db.query("select restore_task($1,'quero de volta')", [T])).rejects.toThrow(/admin/);
    await db.close();
  }, 60_000);

  it("histórico: só admin lê; ninguém grava direto pela API", async () => {
    const { db, como } = await abrir();
    await como(ADMIN);
    await db.query("select archive_task($1,'duplicada da pauta')", [T]);
    expect((await db.query("select reason from task_history")).rows).toEqual([{ reason: "duplicada da pauta" }]);
    for (const quem of [EQUIPE, CLIENTE]) {
      await como(quem);
      expect((await db.query("select * from task_history")).rows).toEqual([]);
      await expect(db.query("insert into task_history (task_id, action) values ($1,'complete')", [T])).rejects.toThrow(/permission denied/);
    }
    await como(ADMIN);
    await expect(db.query("insert into task_history (task_id, action) values ($1,'complete')", [T])).rejects.toThrow(/permission denied/);
    await expect(db.query("delete from task_history")).rejects.toThrow(/permission denied/);
    await db.close();
  }, 60_000);

  it("rollback lógico preserva dados e libera o banco", async () => {
    const { db, como } = await abrir();
    await como(ADMIN);
    await db.query(`select archive_task('${T}','teste de reversão')`);
    await como(null);
    await db.exec(readFileSync(rollback, "utf8"));
    expect((await db.query("select count(*)::int n from task_history")).rows[0]).toEqual({ n: 1 });
    expect((await db.query("select count(*)::int n from tasks where archived_at is not null")).rows[0]).toEqual({ n: 1 });
    await db.query("update tasks set status='done'"); // sem trigger, não falha
    await db.close();
  }, 60_000);
});
