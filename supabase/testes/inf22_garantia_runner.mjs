// INF-22: teste isolado das migrations de garantia em PGlite (sem credencial, sem projeto Supabase).
//   PGLITE_DIR=<pasta com node_modules/@electric-sql/pglite> node supabase/testes/inf22_garantia_runner.mjs
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
const requireTest = createRequire(resolve(process.env.PGLITE_DIR || 'work/bolso-db-test', 'package.json'));
const { PGlite } = requireTest('@electric-sql/pglite');
const db = new PGlite();
// Recorte mínimo do que as migrations usam do banco real.
await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS
  $$ SELECT NULLIF(current_setting('request.jwt.claim.role', true), '') $$;
CREATE TYPE public.app_role AS ENUM ('admin','client','design','traffic','manager');
CREATE TABLE public.user_roles(user_id uuid NOT NULL, role public.app_role NOT NULL);
CREATE FUNCTION public.has_role(_user_id uuid, _role public.app_role) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS
  $$ SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role) $$;
CREATE FUNCTION public.is_staff(_user_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS
  $$ SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id
       AND role IN ('admin','design','traffic','manager')) $$;
CREATE TABLE public.profiles(id uuid PRIMARY KEY, modo_aprovacao_do_cliente text NOT NULL DEFAULT 'portal');
CREATE TABLE public.billing(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_id uuid, amount numeric, status text);
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.uid(), auth.role() TO anon, authenticated, service_role;
GRANT SELECT ON public.profiles TO authenticated, service_role;
`);
const migrations = [
  'supabase/migrations/20261207110000_inf22_garantia_eventos.sql',
  'supabase/migrations/20261207110100_inf22_trava_aprovacao_anuncio.sql',
  'supabase/migrations/20261207110200_inf22_motor_credito_sombra.sql',
];
for (const pass of ['Applied', 'Re-applied']) {
  for (const m of migrations) {
    try { await db.exec(readFileSync(m, 'utf8')); console.log(`${pass}:`, m); }
    catch (e) { console.error(`${pass} error`, m, e.message, e.where || '', e.position || ''); process.exit(1); }
  }
}
try {
  const results = await db.exec(readFileSync('supabase/testes/inf22_garantia_cenarios.sql', 'utf8'));
  const rows = results.flatMap((r) => r.rows || []).filter((r) => 'ok' in r && 'teste' in r);
  for (const r of rows) console.log(r.ok ? 'OK  ' : 'FAIL', String(r.n).padStart(2), r.teste, r.ok ? '' : (r.detalhe || ''));
  console.log(`${rows.filter((r) => r.ok).length}/${rows.length} passed`);
  if (!rows.length || rows.some((r) => !r.ok)) process.exitCode = 1;
} catch (e) { console.error('Test error', e.message, e.where || '', e.position || ''); process.exitCode = 1; }
await db.close();
