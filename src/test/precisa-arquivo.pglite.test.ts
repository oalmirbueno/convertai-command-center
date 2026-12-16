// @vitest-environment node
// Ensaio PGlite em memória da migration 20261216121000 (pulado sem o PGlite local).
import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";

const pglite = resolve(process.env.PGLITE_PATH ?? resolve(__dirname, "../../../ensaio1412/node_modules/@electric-sql/pglite"));
const migration = resolve(__dirname, "../../supabase/migrations/20261216121000_precisa_arquivo.sql");
const rollback = resolve(__dirname, "../../docs/preview/2026-12-16-precisa-arquivo-rollback.sql");
const ADMIN = "00000000-0000-0000-0000-00000000000a";
const EQUIPE = "00000000-0000-0000-0000-00000000000b";
const CLIENTE = "00000000-0000-0000-0000-00000000000c";
const K = "aprovacao:11111111-1111-4111-8111-111111111111";
const K_NOVA = "rejeicao:trabalho:22222222-2222-4222-8222-222222222222@1765890000000";

const STUB = `
create role authenticated; create role anon;
create schema auth;
create table auth.atual (uid uuid);
create function auth.uid() returns uuid language sql stable as $$ select uid from auth.atual limit 1 $$;
create type public.app_role as enum ('admin','manager','client');
create table public.user_roles (user_id uuid, role public.app_role);
create function public.has_role(_u uuid, _r public.app_role) returns boolean language sql stable as
  $$ select exists(select 1 from public.user_roles where user_id = _u and role = _r) $$;
-- Origem de exemplo: arquivar nunca pode mexer aqui.
create table public.operator_approvals (id uuid primary key, status text not null);
insert into public.operator_approvals values ('11111111-1111-4111-8111-111111111111', 'pendente');
insert into public.user_roles values ('${ADMIN}','admin'), ('${EQUIPE}','manager'), ('${CLIENTE}','client');
insert into auth.atual values (null);
grant usage on schema public, auth to authenticated, anon;
grant select, update on auth.atual to authenticated;
grant select on public.user_roles to authenticated;
`;

async function abrir() {
  const { PGlite } = await import(/* @vite-ignore */ pathToFileURL(join(pglite, "dist/index.js")).href);
  const db = new PGlite();
  await db.exec(STUB);
  await db.exec(readFileSync(migration, "utf8"));
  const como = async (u: string | null) => {
    await db.exec("reset role");
    await db.query("update auth.atual set uid = $1", [u]);
    if (u) await db.exec("set role authenticated");
  };
  const linhas = async (sql: string, p: unknown[] = []) => (await db.query(sql, p)).rows as any[];
  return { db, como, linhas };
}

describe.skipIf(!existsSync(join(pglite, "dist/index.js")))("PGlite: arquivo do Precisa de você", () => {
  it("admin arquiva e restaura por ocorrência, com motivo, data do servidor e trilha imutável", async () => {
    const { db, como, linhas } = await abrir();
    await db.exec(readFileSync(migration, "utf8")); // idempotente

    // Só admin grava e lê.
    await como(EQUIPE);
    await expect(db.query("select precisa_arquivar('hoje',$1,'tratado')", [K])).rejects.toThrow(/admin/);
    await expect(db.query("select * from precisa_arquivados('hoje')")).rejects.toThrow(/admin/);
    await como(CLIENTE);
    await expect(db.query("select precisa_arquivar('esteira',$1,'tratado')", [K])).rejects.toThrow(/admin/);
    await como(null);
    await expect(db.query("select precisa_arquivar('hoje',$1,'tratado')", [K])).rejects.toThrow();

    await como(ADMIN);
    // Validações: motivo, lista e chave.
    await expect(db.query("select precisa_arquivar('hoje',$1,'  ')", [K])).rejects.toThrow(/motivo/);
    await expect(db.query("select precisa_arquivar('hoje',$1,$2)", [K, "x".repeat(501)])).rejects.toThrow(/motivo/);
    await expect(db.query("select precisa_arquivar('outra',$1,'tratado')", [K])).rejects.toThrow(/lista/);
    await expect(db.query("select precisa_arquivar('hoje','p1 ; drop','tratado')")).rejects.toThrow(/chave/);
    await expect(db.query("select precisa_restaurar('hoje',$1,'nada')", [K])).rejects.toThrow(/não está arquivado/);

    const r = (await linhas("select precisa_arquivar('hoje',$1,'  tratado por telefone  ') as j", [K]))[0].j;
    expect(r.chave).toBe(K);
    expect(r.acao).toBe("archive");
    await expect(db.query("select precisa_arquivar('hoje',$1,'de novo')", [K])).rejects.toThrow(/já arquivado/);

    // Listas independentes: a mesma ocorrência continua na Esteira.
    expect(await linhas("select chave from precisa_arquivados('esteira')")).toEqual([]);
    const arq = await linhas("select * from precisa_arquivados('hoje')");
    expect(arq).toHaveLength(1);
    expect(arq[0]).toMatchObject({ chave: K, reason: "tratado por telefone", actor: ADMIN });
    expect(arq[0].archived_at).toBeInstanceOf(Date);

    // A origem não muda (não resolve, não aprova).
    await como(null);
    expect((await linhas("select status from operator_approvals"))[0].status).toBe("pendente");

    // Outra ocorrência (chave nova) não é afetada.
    await como(ADMIN);
    await db.query("select precisa_arquivar('esteira',$1,'peça refeita')", [K_NOVA]);
    expect((await linhas("select chave from precisa_arquivados('esteira')")).map((x) => x.chave)).toEqual([K_NOVA]);

    // Restaurar devolve; arquivar de novo depois é permitido.
    await db.query("select precisa_restaurar('hoje',$1,'voltou a pedir')", [K]);
    expect(await linhas("select chave from precisa_arquivados('hoje')")).toEqual([]);
    await db.query("select precisa_arquivar('hoje',$1,'resolvido fora')", [K]);
    expect(await linhas("select chave from precisa_arquivados('hoje')")).toHaveLength(1);

    // Admin lê a trilha; nada pode ser escrito direto pela API.
    const trilha = await linhas("select acao, reason from precisa_arquivo_eventos where lista='hoje' order by seq");
    expect(trilha.map((t) => t.acao)).toEqual(["archive", "restore", "archive"]);
    await expect(db.query("insert into precisa_arquivo_eventos (lista,chave,acao,reason,actor) values ('hoje',$1,'restore','forjado',$2)", [K, ADMIN])).rejects.toThrow();
    await expect(db.query("update precisa_arquivo_eventos set reason='outro'")).rejects.toThrow();
    await expect(db.query("delete from precisa_arquivo_eventos")).rejects.toThrow();
    await expect(db.query("select precisa_arquivo_registrar('hoje',$1,'restore','atalho')", [K])).rejects.toThrow();
    await expect(db.query("select created_at from precisa_arquivo_eventos limit 1")).resolves.toBeTruthy();

    // Equipe e cliente não leem a trilha (RLS).
    await como(EQUIPE);
    expect(await linhas("select * from precisa_arquivo_eventos")).toEqual([]);

    // Nem o dono do banco altera ou apaga a trilha.
    await como(null);
    await expect(db.query("update precisa_arquivo_eventos set reason='outro'")).rejects.toThrow(/somente inserção/);
    await expect(db.query("delete from precisa_arquivo_eventos")).rejects.toThrow(/somente inserção/);
    await expect(db.query("truncate precisa_arquivo_eventos")).rejects.toThrow(/somente inserção/);
    expect(await linhas("select count(*)::int as n from precisa_arquivo_eventos")).toEqual([{ n: 4 }]);

    // Rollback lógico: RPCs somem (o painel volta a mostrar tudo), a trilha fica.
    await db.exec(readFileSync(rollback, "utf8"));
    await como(ADMIN);
    await expect(db.query("select * from precisa_arquivados('hoje')")).rejects.toThrow(/does not exist/);
    await como(null);
    expect(await linhas("select count(*)::int as n from precisa_arquivo_eventos")).toEqual([{ n: 4 }]);

    // Reaplicar depois do rollback volta ao mesmo estado (o último evento manda).
    await db.exec(readFileSync(migration, "utf8"));
    await como(ADMIN);
    expect((await linhas("select chave from precisa_arquivados('hoje')")).map((x) => x.chave)).toEqual([K]);
    await db.close();
  });
});
