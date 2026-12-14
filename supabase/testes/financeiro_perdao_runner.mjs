// Ensaio isolado da migration 20261214181400_financeiro_ciclos_e_perdao em PGlite.
// Sem credencial, sem projeto Supabase, só dados fictícios. PGlite fica fora do package.json:
//   PGLITE_DIR=../ensaio1412 node supabase/testes/financeiro_perdao_runner.mjs
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';

const requireTest = createRequire(resolve(process.env.PGLITE_DIR || '../ensaio1412', 'package.json'));
// O ensaio concorrente usa as mesmas fixtures em sessões independentes do PostgreSQL.
const gerar = process.argv.includes('--fixture-local');
const db = gerar ? { exec: async sql => process.stdout.write(sql + ';\n') }
  : new (requireTest('@electric-sql/pglite').PGlite)();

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

-- Recorte da régua (20261027100000), do Hermes e do produto (CRM/e-mail), só o que as funções leem.
ALTER TABLE public.profiles ADD COLUMN company_name text, ADD COLUMN full_name text, ADD COLUMN email text;
CREATE SCHEMA IF NOT EXISTS app_private;
CREATE TABLE public.files(id uuid PRIMARY KEY, client_id uuid, approval_status text, visibility text, archived_at timestamptz);
CREATE TABLE public.file_approval_events(file_id uuid, event_type text, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.internal_operators(slug text PRIMARY KEY, status text NOT NULL DEFAULT 'active');
CREATE TABLE public.agent_settings(key text PRIMARY KEY, value text);
CREATE FUNCTION app_private.central_review_admin() RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT COALESCE(public.has_role(auth.uid(),'admin'::public.app_role),false) THEN
  RAISE EXCEPTION 'CENTRAL_ADMIN_REQUIRED' USING ERRCODE='42501';
 END IF;
END $$;
-- Janela sempre aberta no ensaio (determinístico); a regra real da janela não muda neste lote.
CREATE FUNCTION app_private.mensagens_janela_aberta(_t timestamptz) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
CREATE TABLE public.produto_config(id boolean PRIMARY KEY DEFAULT true CHECK (id), tolerancia_dias integer NOT NULL DEFAULT 5);
INSERT INTO public.produto_config(id) VALUES (true);
CREATE TABLE public.produto_contas(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), nome text NOT NULL, client_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  extra_id uuid, cobranca_por text NOT NULL DEFAULT 'assinatura', plano_id text NOT NULL DEFAULT 'starter', usuarios_contratados integer NOT NULL DEFAULT 1,
  email_ativo boolean NOT NULL DEFAULT false, email_caixas_contratadas integer NOT NULL DEFAULT 0, estado text NOT NULL DEFAULT 'teste',
  teste_ate timestamptz, atrasada_desde timestamptz, acesso_ate timestamptz, atualizado_em timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.produto_membros(conta_id uuid, estado text);
CREATE TABLE public.produto_email_caixas(conta_id uuid, tipo text, estado text, membro_id uuid);
CREATE TABLE public.produto_email_dominios(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), conta_id uuid, dominio text, provedor text, estado text,
  checagem jsonb, checado_em timestamptz, zoho_plano text, zoho_conectado boolean, cloudflare_zona_id text, dominio_vence_em date,
  provedor_vence_em date, provedor_custo_mensal numeric, correio_provedor text, correio_ligado boolean, criado_em timestamptz DEFAULT now());
CREATE TABLE public.produto_email_etapas(dominio_id uuid, feito_em timestamptz);
CREATE TABLE public.produto_email_pedidos(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), conta_id uuid, estado text, tipo text, pago_em timestamptz,
  criado_em timestamptz DEFAULT now(), valor_mensal numeric, extra_id uuid);
CREATE TABLE public.produto_assinaturas(conta_id uuid, estado text, proximo_vencimento date, valor_mensal numeric);
CREATE FUNCTION public.produto_email_pela_casa() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS
  $$ SELECT COALESCE(public.has_role(auth.uid(), 'admin'::public.app_role), false) $$;
CREATE FUNCTION public.produto_email_liberado(_conta uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
`);

// Trecho real de uma migration, do marcador de início até o de fim (sem o fim).
const trecho = (arquivo, inicio, fim) => {
  const s = readFileSync(arquivo, 'utf8');
  const i = s.indexOf(inicio);
  const j = i < 0 ? -1 : s.indexOf(fim, i + inicio.length);
  if (i < 0 || j < 0) throw new Error(`trecho não encontrado: ${arquivo} ${inicio}`);
  return s.slice(i, j);
};
const REGUA = 'supabase/migrations/20261027100000_lembrete_de_aprovacao_e_regua_de_cobranca.sql';
const funcaoReal = (arquivo, nome) => trecho(arquivo, `CREATE OR REPLACE FUNCTION ${nome}(`, `REVOKE ALL ON FUNCTION ${nome}(`);
const extrasDoCliente = readFileSync('supabase/migrations/20261114190000_extras_do_cliente.sql', 'utf8').split('\n');
const preRequisitos = [
  // client_extras real (tabela e apoio), sem agendar o job; o CRM pelo plano lê produto_plano_id e quantidade.
  extrasDoCliente.slice(27, 122).join('\n'),
  'ALTER TABLE public.client_extras ADD COLUMN IF NOT EXISTS produto_plano_id text, ADD COLUMN IF NOT EXISTS quantidade integer;',
  // Tabelas reais da régua (modelos, grupos, régua aprovada, mensagens e a trava de imutabilidade).
  trecho(REGUA, 'CREATE TABLE IF NOT EXISTS public.mensagem_modelo', '-- ------------------------------------------------------------------ peças pequenas'),
  funcaoReal(REGUA, 'app_private.nome_do_cliente'),
  funcaoReal(REGUA, 'app_private.mensagem_automatica_motivo_para_parar'),
  funcaoReal(REGUA, 'app_private.mensagens_automaticas_conferir'),
  funcaoReal(REGUA, 'public.mensagem_automatica_marcar_enviado'),
  funcaoReal(REGUA, 'public.mensagens_automaticas_fila_para_agente'),
  funcaoReal('supabase/migrations/20260916120000_revisao_do_ciclo_com_hermes.sql', 'app_private.agente_assume_admin'),
];
for (const sql of preRequisitos) {
  try { await db.exec(sql); }
  catch (e) { console.error('Pré-requisito falhou', e.message, e.where, e.position, sql.slice(0, 120)); process.exit(1); }
}

const migrations = [
  // Renovação existente: prova que perdoar não dispara a próxima mensalidade.
  'supabase/migrations/20261030190000_renovacao_nasce_no_banco.sql',
  'supabase/migrations/20261214181400_financeiro_ciclos_e_perdao.sql',
];
for (const file of migrations) {
  try { await db.exec(readFileSync(file, 'utf8')); if (!gerar) console.log('Applied:', file); }
  catch (e) { console.error('Migration error', file, e.message, e.where, e.position); process.exit(1); }
}
// Aplicar de novo tem de passar (idempotente).
try { await db.exec(readFileSync(migrations[1], 'utf8')); if (!gerar) console.log('Re-applied OK'); }
catch (e) { console.error('Re-apply error', e.message, e.where); process.exit(1); }

if (gerar) {
  const dados = readFileSync('supabase/testes/financeiro_perdao_avisos.sql', 'utf8').split('-- ── Fila legada');
  if (dados.length !== 2) throw Error('Fixture de avisos incompleta');
  await db.exec(dados[0] + ' COMMIT;');
  await db.exec(readFileSync('supabase/migrations/20261214181500_financeiro_ciclo_ativo.sql','utf8'));
  process.exitCode = 0;
} else {
// Cada arquivo de cenários roda numa transação própria, revertida no fim.
for (const cenarios of ['supabase/testes/financeiro_perdao_cenarios.sql', 'supabase/testes/financeiro_perdao_avisos.sql']) {
  try {
    const results = await db.exec(readFileSync(cenarios, 'utf8'));
    const rows = results.flatMap((r) => r.rows || []).filter((r) => 'ok' in r && 'teste' in r);
    console.log('Cenários:', cenarios);
    for (const r of rows) console.log(r.ok ? 'OK' : 'FAIL', r.n, r.teste, r.detalhe || '');
    console.log(`${rows.filter((r) => r.ok).length}/${rows.length} passed`);
    if (!rows.length || rows.some((r) => !r.ok)) process.exitCode = 1;
  } catch (e) {
    console.error('Test error', cenarios, e.message, e.where, e.position);
    process.exitCode = 1;
    try { await db.exec('ROLLBACK'); } catch { /* já fora da transação */ }
  }
}
// client_extras e o apoio dos extras já entraram nos pré-requisitos.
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
}
