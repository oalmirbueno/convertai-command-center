-- MCP 2.58.0: operator_transfer_task. Comportamento real da RPC, não só texto.
-- Dados 100% sintéticos; tudo dentro de BEGIN/ROLLBACK.
--
-- Fixtures:
--   T1 (cliente A): vínculo L1 in_progress com pgtap-origem, run antiga done. Transferido para pgtap-destino.
--   T2 (cliente A): L2 queued com pgtap-origem e L3 queued com pgtap-destino → destino_ja_tem_vinculo.
--   T3 (cliente B): L4 com pgtap-origem; a equipe de A não alcança.
BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap;
SELECT * FROM no_plan();

ALTER TABLE public.profiles DISABLE TRIGGER USER;
ALTER TABLE public.projects DISABLE TRIGGER USER;
ALTER TABLE public.tasks DISABLE TRIGGER USER;

CREATE OR REPLACE FUNCTION pg_temp.act_as(_uid uuid) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', _uid::text, true);
  PERFORM set_config(
    'request.jwt.claims',
    json_build_object('sub', _uid::text, 'role', 'authenticated')::text,
    true
  );
  EXECUTE 'SET LOCAL ROLE authenticated';
END
$$;

-- ─── Fixtures ────────────────────────────────────────────────────────────────
-- ..01 admin | ..02 equipe (design) de A | ..03 equipe (design) sem cliente | ..0a/..0b clientes
INSERT INTO auth.users (id, email) VALUES
  ('a8100000-0000-4000-8000-000000000001', 'transfer-admin@test.local'),
  ('a8100000-0000-4000-8000-000000000002', 'transfer-equipe-a@test.local'),
  ('a8100000-0000-4000-8000-000000000003', 'transfer-equipe-sem-cliente@test.local'),
  ('a8100000-0000-4000-8000-00000000000a', 'transfer-cliente-a@test.local'),
  ('a8100000-0000-4000-8000-00000000000b', 'transfer-cliente-b@test.local');
DELETE FROM public.user_roles WHERE user_id IN (
  'a8100000-0000-4000-8000-000000000001', 'a8100000-0000-4000-8000-000000000002',
  'a8100000-0000-4000-8000-000000000003', 'a8100000-0000-4000-8000-00000000000a',
  'a8100000-0000-4000-8000-00000000000b');
INSERT INTO public.user_roles (user_id, role) VALUES
  ('a8100000-0000-4000-8000-000000000001', 'admin'),
  ('a8100000-0000-4000-8000-000000000002', 'design'),
  ('a8100000-0000-4000-8000-000000000003', 'design'),
  ('a8100000-0000-4000-8000-00000000000a', 'client'),
  ('a8100000-0000-4000-8000-00000000000b', 'client');
INSERT INTO public.team_client_assignments (user_id, client_id) VALUES
  ('a8100000-0000-4000-8000-000000000002', 'a8100000-0000-4000-8000-00000000000a');

INSERT INTO public.projects (id, client_id, name, project_type, status, progress, start_date, deadline, billing_mode) VALUES
  ('b8100000-0000-4000-8000-0000000000a1', 'a8100000-0000-4000-8000-00000000000a', 'Transfer A', 'recurring', 'active', 0, current_date, current_date + 30, 'included'),
  ('b8100000-0000-4000-8000-0000000000b1', 'a8100000-0000-4000-8000-00000000000b', 'Transfer B', 'recurring', 'active', 0, current_date, current_date + 30, 'included');

INSERT INTO public.tasks (id, project_id, title, status, priority, assigned_to, source) VALUES
  ('c8100000-0000-4000-8000-000000000001', 'b8100000-0000-4000-8000-0000000000a1', 'Pauta transferida', 'doing', 'medium', 'a8100000-0000-4000-8000-000000000002', 'portal'),
  ('c8100000-0000-4000-8000-000000000002', 'b8100000-0000-4000-8000-0000000000a1', 'Pauta com destino ocupado', 'todo', 'medium', 'a8100000-0000-4000-8000-000000000002', 'portal'),
  ('c8100000-0000-4000-8000-000000000003', 'b8100000-0000-4000-8000-0000000000b1', 'Pauta do cliente B', 'todo', 'medium', NULL, 'portal');

INSERT INTO public.internal_operators (id, slug, display_name, role, scope, hermes_profile_ref, status) VALUES
  ('d8100000-0000-4000-8000-000000000001', 'pgtap-origem', 'Origem (sintético)', 'Teste', 'Teste', 'hermes:pgtap-origem', 'active'),
  ('d8100000-0000-4000-8000-000000000002', 'pgtap-destino', 'Destino (sintético)', 'Teste', 'Teste', 'hermes:pgtap-destino', 'active'),
  ('d8100000-0000-4000-8000-000000000003', 'pgtap-inativo', 'Inativo (sintético)', 'Teste', 'Teste', 'hermes:pgtap-inativo', 'inactive');

INSERT INTO public.feature_flags (flag_key, enabled) VALUES ('operators_layer', true)
ON CONFLICT (flag_key) DO UPDATE SET enabled = true;

INSERT INTO public.operator_task_links (id, operator_id, kanban_task_id, status, agent_run_id, last_evidence, block_reason, approval_required, next_step) VALUES
  ('e8100000-0000-4000-8000-000000000001', 'd8100000-0000-4000-8000-000000000001', 'c8100000-0000-4000-8000-000000000001',
   'in_progress', 'pgtap-run-velha', 'evidencia antiga', 'motivo antigo', true, 'passo antigo'),
  ('e8100000-0000-4000-8000-000000000002', 'd8100000-0000-4000-8000-000000000001', 'c8100000-0000-4000-8000-000000000002',
   'queued', NULL, NULL, NULL, false, NULL),
  ('e8100000-0000-4000-8000-000000000003', 'd8100000-0000-4000-8000-000000000002', 'c8100000-0000-4000-8000-000000000002',
   'queued', NULL, NULL, NULL, false, NULL),
  ('e8100000-0000-4000-8000-000000000004', 'd8100000-0000-4000-8000-000000000001', 'c8100000-0000-4000-8000-000000000003',
   'queued', NULL, NULL, NULL, false, NULL);

INSERT INTO public.operator_runs (id, operator_id, run_key, task_link_id, status, finished_at) VALUES
  ('f8100000-0000-4000-8000-000000000001', 'd8100000-0000-4000-8000-000000000001', 'pgtap-run-velha',
   'e8100000-0000-4000-8000-000000000001', 'done', now());

-- ─── Privilégios ─────────────────────────────────────────────────────────────
SELECT is(has_function_privilege('anon', 'public.operator_transfer_task(uuid,text,text,text,text)', 'EXECUTE'), false, 'anon não executa');
SELECT is(has_function_privilege('authenticated', 'public.operator_transfer_task(uuid,text,text,text,text)', 'EXECUTE'), true, 'authenticated executa (a guarda decide)');
SELECT is(has_function_privilege('service_role', 'public.operator_transfer_task(uuid,text,text,text,text)', 'EXECUTE'), true, 'service_role executa');

-- ─── Guardas de quem chama ───────────────────────────────────────────────────
SELECT pg_temp.act_as('a8100000-0000-4000-8000-00000000000a');
SELECT throws_ok(
  $$SELECT public.operator_transfer_task('e8100000-0000-4000-8000-000000000001', 'pgtap-origem', 'pgtap-destino', 'x', NULL)$$,
  '42501', NULL, 'cliente não transfere');
RESET ROLE;

SELECT pg_temp.act_as('a8100000-0000-4000-8000-000000000003');
SELECT throws_ok(
  $$SELECT public.operator_transfer_task('e8100000-0000-4000-8000-000000000001', 'pgtap-origem', 'pgtap-destino', 'x', NULL)$$,
  '42501', 'RPC_CLIENT_SCOPE_DENIED', 'equipe sem o cliente da tarefa não transfere');
RESET ROLE;

SELECT pg_temp.act_as('a8100000-0000-4000-8000-000000000002');
SELECT throws_ok(
  $$SELECT public.operator_transfer_task('e8100000-0000-4000-8000-000000000004', 'pgtap-origem', 'pgtap-destino', 'x', NULL)$$,
  '42501', 'RPC_CLIENT_SCOPE_DENIED', 'equipe de A não transfere vínculo de tarefa do cliente B');

-- ─── Regras de negócio (equipe de A) ─────────────────────────────────────────
SELECT throws_like(
  $$SELECT public.operator_transfer_task('e8100000-0000-4000-8000-000000000001', 'pgtap-origem', 'pgtap-inativo', 'x', NULL)$$,
  'operator_inactive:%', 'destino inativo recusa');
SELECT throws_like(
  $$SELECT public.operator_transfer_task('e8100000-0000-4000-8000-000000000001', 'pgtap-inativo', 'pgtap-destino', 'x', NULL)$$,
  'not_owner:%', 'origem que não é dona recusa');
SELECT throws_like(
  $$SELECT public.operator_transfer_task('e8100000-0000-4000-8000-000000000002', 'pgtap-origem', 'pgtap-destino', 'x', NULL)$$,
  'destino_ja_tem_vinculo:%', 'destino com vínculo vivo da mesma tarefa recusa');
RESET ROLE;

-- Run viva da origem bloqueia; a run é desfeita junto com o bloco do throws_like.
CREATE OR REPLACE FUNCTION pg_temp.transferir_com_run_viva() RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO public.operator_runs (operator_id, run_key, task_link_id, status)
  VALUES ('d8100000-0000-4000-8000-000000000001', 'pgtap-run-viva', 'e8100000-0000-4000-8000-000000000001', 'started');
  RETURN public.operator_transfer_task('e8100000-0000-4000-8000-000000000001', 'pgtap-origem', 'pgtap-destino', 'svc', NULL);
END
$$;
SELECT throws_like(
  $$SELECT pg_temp.transferir_com_run_viva()$$,
  'run_viva:%', 'run viva da origem bloqueia a transferência');
SELECT is((SELECT count(*)::int FROM public.operator_runs WHERE run_key = 'pgtap-run-viva'), 0, 'a run viva do teste foi desfeita');

-- Nada escrito pelas recusas.
SELECT is((SELECT count(*)::int FROM public.operator_audit_log WHERE task_link_id IN (
  'e8100000-0000-4000-8000-000000000001', 'e8100000-0000-4000-8000-000000000002', 'e8100000-0000-4000-8000-000000000004')),
  0, 'recusas não gravam auditoria');

-- ─── Transferência feita pela equipe do cliente ──────────────────────────────
CREATE TEMP TABLE transfer_resultado (r jsonb);
GRANT INSERT, SELECT ON pg_temp.transfer_resultado TO authenticated;
SELECT pg_temp.act_as('a8100000-0000-4000-8000-000000000002');
INSERT INTO pg_temp.transfer_resultado (r)
SELECT public.operator_transfer_task('e8100000-0000-4000-8000-000000000001', ' PGTAP-Origem ', 'pgtap-destino', 'ignorado-pela-equipe', 'assume a pauta');
RESET ROLE;

SELECT is((SELECT r->>'ok' FROM transfer_resultado), 'true', 'ok');
SELECT is((SELECT r->>'transferido' FROM transfer_resultado), 'true', 'transferido');
SELECT is((SELECT r->>'from_operator' FROM transfer_resultado), 'pgtap-origem', 'origem normalizada');
SELECT is((SELECT r->>'to_operator' FROM transfer_resultado), 'pgtap-destino', 'destino');
SELECT is((SELECT r->>'status_anterior' FROM transfer_resultado), 'in_progress', 'status anterior');
SELECT is((SELECT r->>'status' FROM transfer_resultado), 'queued', 'status novo queued');
SELECT is((SELECT r->>'agent_run_id_anterior' FROM transfer_resultado), 'pgtap-run-velha', 'run anterior na resposta');
SELECT is((SELECT (r->>'runs_preservados')::int FROM transfer_resultado), 1, 'runs preservados contados');
SELECT is((SELECT r->>'card_status_intocado' FROM transfer_resultado), 'doing', 'card_status_intocado');
SELECT is((SELECT r->>'responsavel_humano_intocado' FROM transfer_resultado), 'a8100000-0000-4000-8000-000000000002', 'responsavel_humano_intocado');

-- O lock de serialização por destino fica preso até o fim da transação (pg_advisory_xact_lock).
SELECT ok(EXISTS (
  SELECT 1 FROM pg_locks l,
    LATERAL (SELECT pg_catalog.hashtextextended('operator_transfer_task:destino:d8100000-0000-4000-8000-000000000002', 0) AS k) h
  WHERE l.locktype = 'advisory' AND l.pid = pg_backend_pid() AND l.granted AND l.objsubid = 1
    AND l.classid::bigint = ((h.k >> 32) & 4294967295)
    AND l.objid::bigint = (h.k & 4294967295)
), 'lock de transação por destino está preso depois da transferência');

-- Vínculo: só os campos combinados.
SELECT results_eq(
  $$SELECT operator_id, status, agent_run_id, last_evidence, block_reason, approval_required, next_step, kanban_task_id
      FROM public.operator_task_links WHERE id = 'e8100000-0000-4000-8000-000000000001'$$,
  $$VALUES ('d8100000-0000-4000-8000-000000000002'::uuid, 'queued'::text, NULL::text, NULL::text, NULL::text, false, 'assume a pauta'::text,
            'c8100000-0000-4000-8000-000000000001'::uuid)$$,
  'vínculo no destino, queued, run/evidência/bloqueio/aprovação zerados, nota como próximo passo');

-- Card do Kanban intocado.
SELECT results_eq(
  $$SELECT status::text, assigned_to FROM public.tasks WHERE id = 'c8100000-0000-4000-8000-000000000001'$$,
  $$VALUES ('doing'::text, 'a8100000-0000-4000-8000-000000000002'::uuid)$$,
  'tasks.status e tasks.assigned_to intocados');

-- Run antiga preservada com a origem.
SELECT results_eq(
  $$SELECT operator_id, run_key, task_link_id, status FROM public.operator_runs WHERE id = 'f8100000-0000-4000-8000-000000000001'$$,
  $$VALUES ('d8100000-0000-4000-8000-000000000001'::uuid, 'pgtap-run-velha'::text, 'e8100000-0000-4000-8000-000000000001'::uuid, 'done'::text)$$,
  'run antiga continua com a origem, no mesmo vínculo e done');

-- Auditoria: uma linha, ator do painel (não o _actor enviado), com o que foi zerado.
SELECT results_eq(
  $$SELECT actor, operator_id, kanban_task_id, old_status, new_status, evidence, run_key, from_cron, approval_required, action
      FROM public.operator_audit_log WHERE task_link_id = 'e8100000-0000-4000-8000-000000000001'$$,
  $$VALUES ('painel:a8100000-0000-4000-8000-000000000002'::text, 'd8100000-0000-4000-8000-000000000002'::uuid,
            'c8100000-0000-4000-8000-000000000001'::uuid, 'in_progress'::text, 'queued'::text, 'evidencia antiga'::text,
            'pgtap-run-velha'::text, false, false, 'vinculo transferido de pgtap-origem para pgtap-destino: assume a pauta'::text)$$,
  'auditoria registra ator do painel, origem→destino, status, evidência e run anteriores');

-- ─── Idempotência ────────────────────────────────────────────────────────────
SELECT pg_temp.act_as('a8100000-0000-4000-8000-000000000002');
SELECT is(
  (SELECT r->>'ja_estava_no_destino' FROM (SELECT public.operator_transfer_task('e8100000-0000-4000-8000-000000000001', 'pgtap-origem', 'pgtap-destino', 'x', 'outra nota') AS r) s),
  'true', 'repetir a transferência devolve ja_estava_no_destino');
RESET ROLE;
SELECT is((SELECT count(*)::int FROM public.operator_audit_log WHERE task_link_id = 'e8100000-0000-4000-8000-000000000001'), 1, 'idempotente não grava nova auditoria');
SELECT is((SELECT next_step FROM public.operator_task_links WHERE id = 'e8100000-0000-4000-8000-000000000001'), 'assume a pauta', 'idempotente não reescreve o vínculo');

-- ─── Flag desligada ──────────────────────────────────────────────────────────
UPDATE public.feature_flags SET enabled = false WHERE flag_key = 'operators_layer';
SELECT throws_like(
  $$SELECT public.operator_transfer_task('e8100000-0000-4000-8000-000000000001', 'pgtap-destino', 'pgtap-origem', 'svc', NULL)$$,
  'flag_off:%', 'flag desligada recusa');

SELECT * FROM finish();
ROLLBACK;
