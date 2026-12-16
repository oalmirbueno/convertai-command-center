// Ensaio local (PGlite, em memória, sem rede nem credenciais) da prévia
// docs/preview/2026-12-16-realizado-da-publicacao.sql com fixtures sintéticas.
// Uso: PGLITE_PATH=../ensaio1412/node_modules/@electric-sql/pglite node docs/preview/2026-12-16-ensaio-realizado.mjs
import { readFileSync } from "node:fs";
import { resolve, join, dirname } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const dir = process.env.PGLITE_PATH;
if (!dir) throw new Error("defina PGLITE_PATH");
const { PGlite } = await import(pathToFileURL(join(resolve(dir), "dist/index.js")).href);
const here = dirname(fileURLToPath(import.meta.url));
const db = new PGlite();

// Schema mínimo, espelhando as colunas usadas das migrations reais.
await db.exec(`
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN;
CREATE SCHEMA auth; CREATE SCHEMA social_private;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT USAGE ON SCHEMA auth TO anon, authenticated;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated;
CREATE TYPE public.app_role AS ENUM ('admin','client','design','traffic','manager');
CREATE TABLE public.user_roles (user_id uuid, role public.app_role);
CREATE FUNCTION public.has_role(_user_id uuid, _role public.app_role) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS
  $$ SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role) $$;
CREATE TABLE public.editorial_publications (
  id uuid PRIMARY KEY, client_id uuid NOT NULL, status text NOT NULL,
  delivery_mode text NOT NULL DEFAULT 'manual', scheduled_at timestamptz,
  published_at timestamptz, permalink text, external_post_id text, version int NOT NULL DEFAULT 1);
CREATE TABLE public.editorial_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, client_id uuid NOT NULL, publication_id uuid,
  actor_id uuid, event_type text NOT NULL, from_status text, to_status text,
  metadata jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE TABLE social_private.autopublish_jobs (
  publication_id uuid PRIMARY KEY, client_id uuid NOT NULL, stage text NOT NULL,
  media_id text, permalink text, generation int NOT NULL DEFAULT 1, last_error text);
CREATE TABLE social_private.autopublish_job_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, publication_id uuid NOT NULL, client_id uuid NOT NULL,
  generation int NOT NULL, event text NOT NULL, stage text NOT NULL DEFAULT 'publish');
REVOKE ALL ON ALL TABLES IN SCHEMA social_private FROM PUBLIC;
`);

const ADMIN = "00000000-0000-4000-8000-00000000000a";
const GESTOR = "00000000-0000-4000-8000-00000000000b";
const C1 = "00000000-0000-4000-8000-0000000000c1";
const C2 = "00000000-0000-4000-8000-0000000000c2";
const id = (n) => `00000000-0000-4000-9000-${String(n).padStart(12, "0")}`;
await db.query(`INSERT INTO public.user_roles VALUES ($1,'admin'),($2,'manager')`, [ADMIN, GESTOR]);

// 56 agendados que não podem ser tocados.
for (let i = 1; i <= 56; i++) {
  await db.query(
    `INSERT INTO public.editorial_publications (id, client_id, status, delivery_mode, scheduled_at)
     VALUES ($1, $2, 'scheduled', $3, now() + ($4 || ' hours')::interval)`,
    [id(i), i % 2 ? C1 : C2, i % 3 ? "automatic" : "manual", String(i)],
  );
}

// Casos publicados. pub(n, plano, link, extId); ev(...); job(...); disp(...)
const pub = (n, plano, link = `https://www.instagram.com/p/X${n}/`, ext = `M${n}`, client = C1) =>
  db.query(`INSERT INTO public.editorial_publications (id, client_id, status, delivery_mode, scheduled_at, published_at, permalink, external_post_id)
            VALUES ($1,$2,'published',$3,now(),now(),$4,$5)`, [id(n), client, plano, link, ext]);
const ev = (n, from, actor = ADMIN, client = C1, link = `https://www.instagram.com/p/X${n}/`) =>
  db.query(`INSERT INTO public.editorial_events (client_id, publication_id, actor_id, event_type, from_status, to_status, metadata)
            VALUES ($1,$2,$3,'publication_published',$4,'published',jsonb_build_object('permalink',$5::text))`, [client, id(n), actor, from, link]);
const job = (n, { stage = "done", media = `M${n}`, client = C1, gen = 2 } = {}) =>
  db.query(`INSERT INTO social_private.autopublish_jobs VALUES ($1,$2,$3,$4,null,$5,null)`, [id(n), client, stage, media, gen]);
const disp = (n, { gen = 2, client = C1, event = "publish_dispatched" } = {}) =>
  db.query(`INSERT INTO social_private.autopublish_job_events (publication_id, client_id, generation, event) VALUES ($1,$2,$3,$4)`, [id(n), client, gen, event]);

const esperado = {};
// 101 automático legítimo, plano diz "manual" (plano é ignorado)
await pub(101, "manual"); await ev(101, "scheduled"); await job(101); await disp(101); esperado[101] = "automatico";
// 102 manual legítimo, plano diz "automatic"
await pub(102, "automatic"); await ev(102, "planned"); esperado[102] = "manual";
// 103 media_id diferente
await pub(103, "automatic"); await ev(103, "scheduled"); await job(103, { media: "OUTRO" }); await disp(103); esperado[103] = "nao_confirmado";
// 104 disparo em outra geração
await pub(104, "automatic"); await ev(104, "scheduled"); await job(104); await disp(104, { gen: 1 }); esperado[104] = "nao_confirmado";
// 105 job de outro cliente
await pub(105, "automatic"); await ev(105, "scheduled"); await job(105, { client: C2 }); await disp(105); esperado[105] = "nao_confirmado";
// 106 de planned mas com histórico de job/disparo
await pub(106, "manual"); await ev(106, "planned"); await disp(106, { event: "http_post" }); esperado[106] = "nao_confirmado";
// 107 manual sem ator identificado
await pub(107, "manual"); await ev(107, "planned", null); esperado[107] = "nao_confirmado";
// 108 sem ID externo
await pub(108, "automatic", undefined, null); await ev(108, "scheduled"); await job(108); await disp(108); esperado[108] = "nao_confirmado";
// 109 dois eventos publicados (ambíguo)
await pub(109, "manual"); await ev(109, "planned"); await ev(109, "planned"); esperado[109] = "nao_confirmado";
// 110 disparo registrado para outro cliente
await pub(110, "automatic"); await ev(110, "scheduled"); await job(110); await disp(110, { client: C2 }); esperado[110] = "nao_confirmado";
// 111 publicado vindo de failed (origem ambígua)
await pub(111, "manual"); await ev(111, "failed"); esperado[111] = "nao_confirmado";
// 112 job ainda não done
await pub(112, "automatic"); await ev(112, "scheduled"); await job(112, { stage: "verify" }); await disp(112); esperado[112] = "nao_confirmado";
// 113 sem evento algum (só plano automatic)
await pub(113, "automatic"); esperado[113] = "nao_confirmado";
// 114 evento de outro cliente
await pub(114, "manual"); await ev(114, "planned", ADMIN, C2); esperado[114] = "nao_confirmado";
// 115 link do evento diferente do link da publicação
await pub(115, "manual"); await ev(115, "planned", ADMIN, C1, "https://www.instagram.com/p/OUTRO/"); esperado[115] = "nao_confirmado";
// 116 de scheduled sem job (worker não comprovado)
await pub(116, "automatic"); await ev(116, "scheduled"); esperado[116] = "nao_confirmado";

const snapshot = async () => {
  const r = await db.query(`SELECT
    (SELECT md5(coalesce(string_agg(t::text, '|' ORDER BY t.id), '')) FROM public.editorial_publications t) a,
    (SELECT md5(coalesce(string_agg(t::text, '|' ORDER BY t.id), '')) FROM public.editorial_events t) b,
    (SELECT md5(coalesce(string_agg(t::text, '|' ORDER BY t.publication_id), '')) FROM social_private.autopublish_jobs t) c,
    (SELECT md5(coalesce(string_agg(t::text, '|' ORDER BY t.id), '')) FROM social_private.autopublish_job_events t) d,
    (SELECT md5(string_agg(t::text, '|' ORDER BY t.id)) FROM public.editorial_publications t WHERE status='scheduled') agendados_md5,
    (SELECT count(*)::int FROM public.editorial_publications WHERE status='scheduled') agendados`);
  return r.rows[0];
};

// Prova integrada: linhas reais (select do próprio banco) dos casos 101–103.
const PROVA = [101, 102, 103];
const linhas = async () => {
  const r = await db.query(
    `SELECT id::text AS id, delivery_mode, external_post_id
       FROM public.editorial_publications WHERE id = ANY($1::uuid[]) ORDER BY id`,
    [PROVA.map(id)],
  );
  return Object.fromEntries(r.rows.map((l) => [l.id, l]));
};

const antes = await snapshot();
const linhasAntes = await linhas();
await db.exec(readFileSync(resolve(here, "2026-12-16-realizado-da-publicacao.sql"), "utf8"));

const meta = (await db.query(`SELECT p.provolatile, p.prosecdef, p.proconfig,
    has_function_privilege('anon', p.oid, 'EXECUTE') anon_exec,
    has_function_privilege('authenticated', p.oid, 'EXECUTE') auth_exec
  FROM pg_proc p WHERE p.proname = 'editorial_publication_realized'`)).rows[0];
assert.equal(meta.provolatile, "s");
assert.equal(meta.prosecdef, true);
assert.deepEqual(meta.proconfig, ['search_path=""']);
assert.equal(meta.anon_exec, false);
assert.equal(meta.auth_exec, true);
const def = readFileSync(resolve(here, "2026-12-16-realizado-da-publicacao.sql"), "utf8").replace(/^\s*--.*$/gm, "");
assert.doesNotMatch(def, /delivery_mode/);
assert.doesNotMatch(def, /\b(INSERT|UPDATE|DELETE|TRUNCATE|ALTER TABLE|http|net\.)\b/i);

const chamar = async (uid, n) => {
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [uid ?? ""]);
  await db.exec("SET ROLE authenticated");
  try {
    return (await db.query(`SELECT public.editorial_publication_realized($1) r`, [id(n)])).rows[0].r;
  } finally {
    await db.exec("RESET ROLE");
  }
};

// Acesso: só admin autenticado.
for (const [quem, uid] of [["sem login", null], ["gestor", GESTOR]]) {
  await assert.rejects(chamar(uid, 101), (e) => e.code === "42501", `${quem} deveria ser recusado`);
}
// authenticated não lê social_private diretamente.
await db.exec("SET ROLE authenticated");
await assert.rejects(db.query("SELECT * FROM social_private.autopublish_jobs"));
await db.exec("RESET ROLE");

const resultados = {};
const respostas = {};
for (const [n, esp] of Object.entries(esperado)) {
  const r = await chamar(ADMIN, Number(n));
  if (PROVA.includes(Number(n))) respostas[n] = r;
  resultados[n] = `${r.realizado} (${r.motivo})`;
  assert.equal(r.realizado, esp, `caso ${n}: ${JSON.stringify(r)}`);
  assert.deepEqual(Object.keys(r).sort(), ["motivo", "publication_id", "realizado"]);
}
for (const n of [1, 28, 56]) {
  const r = await chamar(ADMIN, n);
  assert.equal(r.realizado, "nao_confirmado");
  assert.equal(r.motivo, "nao_publicada");
}

const depois = await snapshot();
const linhasDepois = await linhas();
assert.deepEqual(depois, antes, "dados mudaram");
assert.equal(depois.agendados, 56);

const provas = {};
for (const n of PROVA) {
  const pid = id(n);
  assert.ok(linhasAntes[pid] && linhasDepois[pid], `caso ${n}: linha ausente`);
  assert.deepEqual(linhasDepois[pid], linhasAntes[pid], `caso ${n}: plano/ID mudou`);
  assert.equal(respostas[n].publication_id, pid, `caso ${n}: id da resposta`);
  provas[n] = { id: pid, antes: linhasAntes[pid], resposta: respostas[n], depois: linhasDepois[pid] };
}

console.log(JSON.stringify({ funcao: meta, resultados, provas, antes, depois, iguais: true }, null, 2));
console.log("ENSAIO OK");
