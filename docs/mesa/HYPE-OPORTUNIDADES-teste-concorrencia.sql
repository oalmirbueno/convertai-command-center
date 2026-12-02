-- HYPE DO MÊS: OPORTUNIDADES REGISTRADAS. TESTE DE CORRIDA (duas transações de verdade) (02/12/2026)
--
-- Só para banco DESCARTÁVEL e local (supabase start), depois de aplicar nele
-- docs/mesa/HYPE-OPORTUNIDADES-proposta.sql. Usa dblink para abrir duas sessões; por isso os dados sintéticos
-- precisam ser confirmados (COMMIT) e são apagados no fim. Nunca rode no banco do painel: o preflight abaixo
-- recusa qualquer banco que não seja o local de teste.
--
-- Ainda não foi executado (a sessão que o escreveu não tinha banco nem shell). Como rodar:
--   psql "$DB_URL_LOCAL" -v ON_ERROR_STOP=1 -f docs/mesa/HYPE-OPORTUNIDADES-teste-concorrencia.sql
--
-- O que prova:
--   1. duas chamadas iguais ao mesmo tempo: a segunda ESPERA a primeira, não cria outra linha e devolve a mesma;
--   2. a mesma oportunidade pedida ao mesmo tempo para outra semana: idem (a chave não tem semana);
--   3. se a primeira desiste (ROLLBACK), a segunda cria: ninguém fica sem registro.
\set ON_ERROR_STOP on
SET statement_timeout = '60s';

DO $$
BEGIN
  IF current_database() <> 'postgres' OR inet_server_addr() IS NULL
     OR host(inet_server_addr()) NOT IN ('127.0.0.1', '::1')
     OR session_user <> 'postgres' THEN
    RAISE EXCEPTION 'só em Supabase local descartável (loopback, usuário postgres)';
  END IF;
  IF to_regclass('public.mesa_hype_oportunidades') IS NULL THEN
    RAISE EXCEPTION 'aplique docs/mesa/HYPE-OPORTUNIDADES-proposta.sql neste banco descartável antes do teste';
  END IF;
  IF EXISTS (SELECT 1 FROM auth.users WHERE id::text LIKE '9b000000-0000-4000-8000-%') THEN
    RAISE EXCEPTION 'sobrou fixture de uma rodada anterior (9b000000-...): apague antes de rodar de novo';
  END IF;
END $$;

CREATE EXTENSION IF NOT EXISTS pgtap;
CREATE EXTENSION IF NOT EXISTS dblink WITH SCHEMA extensions;
SET search_path = public, extensions;

SELECT * FROM no_plan();

-- Fixture confirmada: um admin e um cliente sintéticos.
INSERT INTO auth.users (id, email)
VALUES
  ('9b000000-0000-4000-8000-000000000001', 'hype-corrida-admin@test.local'),
  ('9b000000-0000-4000-8000-00000000000a', 'hype-corrida-cliente@test.local');
DELETE FROM public.user_roles WHERE user_id::text LIKE '9b000000-0000-4000-8000-%';
INSERT INTO public.user_roles (user_id, role)
VALUES
  ('9b000000-0000-4000-8000-000000000001', 'admin'),
  ('9b000000-0000-4000-8000-00000000000a', 'client');

CREATE TEMP TABLE hype_corrida (k text PRIMARY KEY, v jsonb);

-- Datas relativas a hoje em São Paulo, já como texto para montar as chamadas das duas sessões.
CREATE TEMP TABLE hype_datas AS
SELECT hoje, date_trunc('week', hoje)::date AS semana
FROM (SELECT (now() AT TIME ZONE 'America/Sao_Paulo')::date AS hoje) d;

CREATE FUNCTION pg_temp.chamada(_semana date, _titulo text, _gancho text) RETURNS text
LANGUAGE sql AS $$
  SELECT format(
    'SELECT public.mesa_hype_registrar_oportunidade(%L, %L, %L, %L, %L, %L, %L, %L, %L, NULL)',
    '9b000000-0000-4000-8000-00000000000a', _semana, _titulo, 'hype', 'https://exemplo.test/corrida',
    (SELECT hoje FROM hype_datas), _semana + 13, 'orion', _gancho)
$$;

CREATE FUNCTION pg_temp.esperando(_app text) RETURNS boolean
LANGUAGE plpgsql AS $$
BEGIN
  FOR i IN 1..250 LOOP
    PERFORM pg_stat_clear_snapshot();
    IF EXISTS (SELECT 1 FROM pg_stat_activity WHERE application_name = _app AND wait_event_type = 'Lock') THEN
      RETURN true;
    END IF;
    PERFORM pg_sleep(0.02);
  END LOOP;
  RETURN false;
END $$;

SELECT dblink_connect(nome, format(
  'hostaddr=127.0.0.1 port=%s dbname=postgres user=postgres password=postgres connect_timeout=5 application_name=%s',
  current_setting('port'), nome))
FROM unnest(ARRAY['hype_a', 'hype_b']) AS sessoes(nome);

-- As duas sessões agem como a MESMA pessoa da equipe (o admin sintético), pelo papel da API.
-- Um comando por vez, na ordem (cada linha roda nas duas sessões).
SELECT dblink_exec(nome, 'SET statement_timeout = ''15s''')
FROM unnest(ARRAY['hype_a', 'hype_b']) AS sessoes(nome);
SELECT dblink_exec(nome, 'SET SESSION AUTHORIZATION authenticator')
FROM unnest(ARRAY['hype_a', 'hype_b']) AS sessoes(nome);
SELECT dblink_exec(nome, 'SET ROLE authenticated')
FROM unnest(ARRAY['hype_a', 'hype_b']) AS sessoes(nome);
SELECT dblink_exec(nome, $$SET request.jwt.claim.sub = '9b000000-0000-4000-8000-000000000001'$$)
FROM unnest(ARRAY['hype_a', 'hype_b']) AS sessoes(nome);
SELECT dblink_exec(nome, $$SET request.jwt.claims = '{"sub":"9b000000-0000-4000-8000-000000000001","role":"authenticated"}'$$)
FROM unnest(ARRAY['hype_a', 'hype_b']) AS sessoes(nome);

-- ─── 1) Duas chamadas iguais ao mesmo tempo ─────────────────────────────

SELECT dblink_exec('hype_a', 'BEGIN');
INSERT INTO hype_corrida
SELECT 'a1', r FROM dblink('hype_a', pg_temp.chamada((SELECT semana FROM hype_datas), 'Corrida igual', 'Gancho da primeira')) AS t(r jsonb);
SELECT dblink_send_query('hype_b', pg_temp.chamada((SELECT semana FROM hype_datas), 'Corrida igual', 'Gancho da primeira'));
SELECT ok(pg_temp.esperando('hype_b'), 'a segunda chamada igual espera a primeira confirmar');
SELECT dblink_exec('hype_a', 'COMMIT');
INSERT INTO hype_corrida SELECT 'b1', r FROM dblink_get_result('hype_b') AS t(r jsonb);
SELECT * FROM dblink_get_result('hype_b') AS t(r jsonb);

SELECT is((SELECT (v ->> 'criada')::boolean FROM hype_corrida WHERE k = 'a1'), true, 'a primeira cria');
SELECT is((SELECT (v ->> 'criada')::boolean FROM hype_corrida WHERE k = 'b1'), false, 'a segunda não cria');
SELECT is(
  (SELECT v -> 'oportunidade' ->> 'id' FROM hype_corrida WHERE k = 'b1'),
  (SELECT v -> 'oportunidade' ->> 'id' FROM hype_corrida WHERE k = 'a1'),
  'as duas devolvem a mesma oportunidade'
);
SELECT is(
  (SELECT count(*) FROM public.mesa_hype_oportunidades WHERE client_id = '9b000000-0000-4000-8000-00000000000a' AND titulo = 'Corrida igual'),
  1::bigint, 'uma linha só'
);

-- ─── 2) A mesma oportunidade, ao mesmo tempo, para outra semana ─────────

SELECT dblink_exec('hype_a', 'BEGIN');
INSERT INTO hype_corrida
SELECT 'a2', r FROM dblink('hype_a', pg_temp.chamada((SELECT semana FROM hype_datas), 'Corrida entre semanas', 'Gancho da semana atual')) AS t(r jsonb);
SELECT dblink_send_query('hype_b', pg_temp.chamada((SELECT semana + 7 FROM hype_datas), 'Corrida entre semanas', 'Gancho da semana que vem'));
SELECT ok(pg_temp.esperando('hype_b'), 'a chamada da outra semana também espera (a chave não tem semana)');
SELECT dblink_exec('hype_a', 'COMMIT');
INSERT INTO hype_corrida SELECT 'b2', r FROM dblink_get_result('hype_b') AS t(r jsonb);
SELECT * FROM dblink_get_result('hype_b') AS t(r jsonb);

SELECT is((SELECT (v ->> 'criada')::boolean FROM hype_corrida WHERE k = 'b2'), false, 'entre semanas: a segunda não cria');
SELECT results_eq(
  $$SELECT semana, gancho FROM public.mesa_hype_oportunidades
     WHERE client_id = '9b000000-0000-4000-8000-00000000000a' AND titulo = 'Corrida entre semanas'$$,
  $$SELECT semana, 'Gancho da semana atual'::text FROM hype_datas$$,
  'entre semanas: fica a primeira, sem sobrescrever semana nem gancho'
);

-- ─── 3) A primeira desiste: a segunda cria ──────────────────────────────

SELECT dblink_exec('hype_a', 'BEGIN');
SELECT * FROM dblink('hype_a', pg_temp.chamada((SELECT semana FROM hype_datas), 'Corrida com desistência', 'Gancho que não fica')) AS t(r jsonb);
SELECT dblink_send_query('hype_b', pg_temp.chamada((SELECT semana FROM hype_datas), 'Corrida com desistência', 'Gancho que fica'));
SELECT ok(pg_temp.esperando('hype_b'), 'a segunda espera a primeira decidir');
SELECT dblink_exec('hype_a', 'ROLLBACK');
INSERT INTO hype_corrida SELECT 'b3', r FROM dblink_get_result('hype_b') AS t(r jsonb);
SELECT * FROM dblink_get_result('hype_b') AS t(r jsonb);

SELECT is((SELECT (v ->> 'criada')::boolean FROM hype_corrida WHERE k = 'b3'), true, 'com a desistência da primeira, a segunda cria');
SELECT is(
  (SELECT gancho FROM public.mesa_hype_oportunidades WHERE client_id = '9b000000-0000-4000-8000-00000000000a' AND titulo = 'Corrida com desistência'),
  'Gancho que fica', 'fica a que confirmou'
);
SELECT is(
  (SELECT count(*) FROM public.mesa_hype_oportunidades WHERE client_id = '9b000000-0000-4000-8000-00000000000a'),
  3::bigint, 'três oportunidades no total, uma por título'
);

SELECT dblink_disconnect('hype_a');
SELECT dblink_disconnect('hype_b');

SELECT * FROM finish();

-- Limpeza da fixture confirmada (as oportunidades saem pelo ON DELETE CASCADE do perfil).
DELETE FROM auth.users WHERE id::text LIKE '9b000000-0000-4000-8000-%';
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.mesa_hype_oportunidades WHERE client_id = '9b000000-0000-4000-8000-00000000000a') THEN
    RAISE EXCEPTION 'a limpeza não tirou as oportunidades sintéticas: confira o cascade de auth.users para profiles';
  END IF;
END $$;
