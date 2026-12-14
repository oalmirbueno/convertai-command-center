// Ensaio isolado da migration 20261214181400_financeiro_ciclos_e_perdao em PGlite.
// Sem credencial, sem projeto Supabase, só dados fictícios. PGlite fica fora do package.json:
//   PGLITE_DIR=../ensaio1412 node supabase/testes/financeiro_perdao_runner.mjs
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';

const requireTest = createRequire(resolve(process.env.PGLITE_DIR || '../ensaio1412', 'package.json'));
const { PGlite } = requireTest('@electric-sql/pglite');
const db = new PGlite();

// Recorte mínimo das tabelas reais (colunas usadas pela migration, pela renovação e pelas telas).
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE TYPE public.app_role AS ENUM('admin','client','member','manager');
CREATE TABLE public.user_roles(user_id uuid, role public.app_role);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT (NULLIF(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid $$;
CREATE FUNCTION public.has_role(u uuid, r public.app_role) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=u AND role=r) $$;
CREATE TABLE public.profiles(id uuid PRIMARY KEY, plan_status text, plan_renewal_date date, plan_value numeric, plan_name text,
  overdue_since date, deleted_at timestamptz, services_config jsonb, cobranca_pausada boolean NOT NULL DEFAULT false, client_type text DEFAULT 'recurring');
CREATE TABLE public.projects(id uuid PRIMARY KEY, client_id uuid, status text, deleted_at timestamptz, updated_at timestamptz DEFAULT now());
CREATE TABLE public.billing(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE,
  type text NOT NULL, amount numeric(10,2) NOT NULL, status text NOT NULL DEFAULT 'pending', due_date date NOT NULL, paid_date date,
  platform text, description text, reminder_count integer DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now(), paid_amount numeric,
  currency text DEFAULT 'BRL', extra_id uuid, competencia date, freela_parcela_id uuid);
CREATE TABLE public.project_payments(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid, client_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  total_value numeric NOT NULL, entry_percentage numeric DEFAULT 50, entry_amount numeric NOT NULL DEFAULT 0, installments_count integer DEFAULT 1,
  notes text, created_by uuid, created_at timestamptz DEFAULT now());
CREATE TABLE public.payment_installments(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), payment_id uuid NOT NULL REFERENCES public.project_payments(id) ON DELETE CASCADE,
  installment_number integer NOT NULL, amount numeric NOT NULL, due_date date NOT NULL, status text NOT NULL DEFAULT 'pending',
  paid_date date, description text, paid_amount numeric DEFAULT 0, created_at timestamptz DEFAULT now());
CREATE TABLE public.payment_audit_log(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), entity_type text NOT NULL, entity_id uuid NOT NULL,
  action text NOT NULL, old_status text, new_status text, old_amount numeric, new_amount numeric, notes text, performed_by uuid,
  created_at timestamptz NOT NULL DEFAULT now());

ALTER TABLE public.billing ENABLE ROW LEVEL SECURITY;
CREATE POLICY billing_select ON public.billing FOR SELECT TO authenticated USING (client_id = auth.uid() OR public.has_role(auth.uid(),'admin'));
CREATE POLICY billing_insert ON public.billing FOR INSERT TO authenticated WITH CHECK (public.has_role(auth.uid(),'admin'));
CREATE POLICY billing_update ON public.billing FOR UPDATE TO authenticated USING (public.has_role(auth.uid(),'admin'));
CREATE POLICY billing_delete ON public.billing FOR DELETE TO authenticated USING (public.has_role(auth.uid(),'admin'));
ALTER TABLE public.project_payments ENABLE ROW LEVEL SECURITY;
CREATE POLICY pp_select ON public.project_payments FOR SELECT TO authenticated USING (client_id = auth.uid() OR public.has_role(auth.uid(),'admin'));
ALTER TABLE public.payment_installments ENABLE ROW LEVEL SECURITY;
CREATE POLICY pi_select ON public.payment_installments FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.project_payments pp WHERE pp.id = payment_id AND (pp.client_id = auth.uid() OR public.has_role(auth.uid(),'admin'))));
CREATE POLICY pi_update ON public.payment_installments FOR UPDATE TO authenticated USING (public.has_role(auth.uid(),'admin'));
CREATE POLICY pi_delete ON public.payment_installments FOR DELETE TO authenticated USING (public.has_role(auth.uid(),'admin'));
GRANT USAGE ON SCHEMA public, auth TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.billing, public.project_payments, public.payment_installments TO authenticated;
GRANT SELECT, INSERT ON public.payment_audit_log TO authenticated;
`);

const migrations = [
  // Renovação existente: prova que perdoar não dispara a próxima mensalidade.
  'supabase/migrations/20261030190000_renovacao_nasce_no_banco.sql',
  'supabase/migrations/20261214181400_financeiro_ciclos_e_perdao.sql',
];
for (const file of migrations) {
  try { await db.exec(readFileSync(file, 'utf8')); console.log('Applied:', file); }
  catch (e) { console.error('Migration error', file, e.message, e.where, e.position); process.exit(1); }
}
// Aplicar de novo tem de passar (idempotente).
try { await db.exec(readFileSync(migrations[1], 'utf8')); console.log('Re-applied OK'); }
catch (e) { console.error('Re-apply error', e.message, e.where); process.exit(1); }

try {
  const results = await db.exec(readFileSync('supabase/testes/financeiro_perdao_cenarios.sql', 'utf8'));
  const rows = results.flatMap((r) => r.rows || []).filter((r) => 'ok' in r && 'teste' in r);
  for (const r of rows) console.log(r.ok ? 'OK' : 'FAIL', r.n, r.teste, r.detalhe || '');
  console.log(`${rows.filter((r) => r.ok).length}/${rows.length} passed`);
  if (!rows.length || rows.some((r) => !r.ok)) process.exitCode = 1;
} catch (e) { console.error('Test error', e.message, e.where, e.position); process.exitCode = 1; }
const e = readFileSync('supabase/migrations/20261114190000_extras_do_cliente.sql','utf8').split('\n')
// Definições das tabelas e funções auxiliares, sem agendar o job.
await db.exec(e.slice(27,122).join('\n'))
const ativo = readFileSync('supabase/migrations/20261214181500_financeiro_ciclo_ativo.sql', 'utf8');
await db.exec(ativo);
await db.exec(ativo);
const verificarCiclos=async()=>{await db.exec(`begin;
insert into profiles(id,plan_status,plan_value,plan_renewal_date) select gen_random_uuid(),s,100,'2026-12-10' from unnest(array['active','inactive','standby','onboarding']) s;
insert into billing(client_id,type,amount,due_date) select id,'renewal',100,'2026-12-10' from profiles;
insert into client_extras(client_id,nome,cobranca,valor,inicio,dia_vencimento) select id,'Ficticio','mensal',10,'2027-01-10',10 from profiles;
update billing set status='paid',paid_amount=100,paid_date='2026-12-10' where type='renewal';
select app_private.extras_gerar_mensais('2027-01-01');
select app_private.extras_gerar_mensais('2027-01-01');`)
const rows=(await db.query("select plan_status, count(*) filter(where type='renewal' and status='pending') mensal, count(*) filter(where type='extra') adicional from profiles p join billing b on b.client_id=p.id group by 1 order by 1")).rows; console.log(rows); if((rows.length!==4||rows.some(r=>r.mensal!==Number(r.plan_status==='active')||r.adicional!==Number(r.plan_status==='active'))))throw Error('ciclo indevido'); await db.exec('rollback')}

await verificarCiclos();
await db.exec(`
BEGIN;
DO $$
DECLARE
 c uuid := gen_random_uuid();
 outro uuid := gen_random_uuid();
 hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
 antigo date := hoje - 160;
BEGIN
 INSERT INTO profiles(id,plan_status,plan_value,plan_renewal_date) VALUES
   (c,'standby',100,antigo),(outro,'inactive',100,antigo);
 INSERT INTO billing(client_id,type,amount,due_date) VALUES (c,'renewal',100,antigo),(c,'extra',5,antigo);
 INSERT INTO client_extras(client_id,nome,cobranca,valor,inicio,dia_vencimento,encerrado_em) VALUES
   (c,'Retomado','mensal',10,antigo,1,NULL),
   (c,'Terminado','mensal',10,antigo,12,antigo+1),
   (outro,'Isolado','mensal',10,antigo,1,NULL);
 UPDATE profiles SET plan_status='active' WHERE id=c;
 UPDATE billing SET status='paid',paid_amount=100,paid_date=hoje WHERE client_id=c AND type='renewal';
 PERFORM app_private.extras_gerar_mensais(hoje);
 IF EXISTS(SELECT FROM billing WHERE due_date<hoje AND due_date<>antigo)
 OR NOT EXISTS(SELECT FROM billing WHERE due_date=antigo AND status='pending' AND amount=5)
 OR NOT EXISTS(SELECT FROM billing WHERE due_date=antigo AND paid_amount=100)
 OR NOT EXISTS(SELECT FROM billing WHERE due_date>=hoje AND type='renewal')
 OR EXISTS(SELECT FROM billing WHERE description like 'Terminado%') THEN RAISE EXCEPTION 'reativação, fim ou histórico'; END IF;
 PERFORM set_config('request.jwt.claims',json_build_object('sub',c)::text,true);
END $$;
SET LOCAL ROLE authenticated;
DO $$ BEGIN
 IF (SELECT count(*) FROM public.meus_adicionais_ciclo_v1())<>2
 OR EXISTS(SELECT FROM public.meus_adicionais_ciclo_v1() WHERE client_id<>auth.uid())
 THEN RAISE EXCEPTION 'isolamento'; END IF;
END $$;
ROLLBACK;`);
console.log('OK reativação, histórico, fim e isolamento do portal');
await db.close();
