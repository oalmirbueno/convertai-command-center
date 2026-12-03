-- Exclusão reversível na leitura de anúncios e campanha ativa com leitura confirmada.
-- Só dados inventados. Roda em BEGIN/ROLLBACK. now() é fixo na transação: o limite de 40 minutos é exato.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap;
SELECT * FROM no_plan();

ALTER TABLE public.profiles DISABLE TRIGGER USER;
-- O cadastro automático fica desligado só dentro desta transação. Onde o papel que roda o teste não é dono de
-- auth.users, o gatilho só cria o perfil, e o INSERT de perfis abaixo aceita isso (ON CONFLICT).
DO $$
BEGIN
  ALTER TABLE auth.users DISABLE TRIGGER on_auth_user_created;
EXCEPTION WHEN insufficient_privilege OR undefined_object THEN
  NULL;
END $$;

-- Pessoas: 01 admin, 02 tráfego do Cliente A, 03 tráfego sem cliente, 0a Cliente A, 0b Cliente B, 04 sem papel de equipe.
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-4000-8000-000000000001', 'admin@sintetico.local'),
  ('00000000-0000-4000-8000-000000000002', 'trafego-a@sintetico.local'),
  ('00000000-0000-4000-8000-000000000003', 'trafego-sem-cliente@sintetico.local'),
  ('00000000-0000-4000-8000-000000000004', 'sem-papel@sintetico.local'),
  ('00000000-0000-4000-8000-00000000000a', 'cliente-a@sintetico.local'),
  ('00000000-0000-4000-8000-00000000000b', 'cliente-b@sintetico.local');
INSERT INTO public.profiles (id, full_name, email, company_name, plan_status) VALUES
  ('00000000-0000-4000-8000-000000000001', 'Admin', 'admin@sintetico.local', NULL, 'active'),
  ('00000000-0000-4000-8000-000000000002', 'Trafego A', 'trafego-a@sintetico.local', NULL, 'active'),
  ('00000000-0000-4000-8000-000000000003', 'Trafego sem cliente', 'trafego-sem-cliente@sintetico.local', NULL, 'active'),
  ('00000000-0000-4000-8000-000000000004', 'Sem papel', 'sem-papel@sintetico.local', NULL, 'active'),
  ('00000000-0000-4000-8000-00000000000a', 'Cliente A', 'cliente-a@sintetico.local', 'Cliente A', 'active'),
  ('00000000-0000-4000-8000-00000000000b', 'Cliente B', 'cliente-b@sintetico.local', 'Cliente B', 'active')
ON CONFLICT (id) DO UPDATE SET full_name = EXCLUDED.full_name, email = EXCLUDED.email,
  company_name = EXCLUDED.company_name, plan_status = EXCLUDED.plan_status;
INSERT INTO public.user_roles (user_id, role) VALUES
  ('00000000-0000-4000-8000-000000000001', 'admin'),
  ('00000000-0000-4000-8000-000000000002', 'traffic'),
  ('00000000-0000-4000-8000-000000000003', 'traffic'),
  ('00000000-0000-4000-8000-00000000000a', 'client'),
  ('00000000-0000-4000-8000-00000000000b', 'client');
INSERT INTO public.team_client_assignments (user_id, client_id) VALUES
  ('00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-00000000000a');

-- Contas: c1 no limite de 40 min, c2 outra conta do A, c3 desligada, c4 recusada (erro logo após sucesso),
-- c5 atrasada, c6 sem ficha, c7 coleta no futuro, c8 ficha de outro cliente, b1 do Cliente B.
SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', true);
INSERT INTO public.external_accounts (id, client_id, platform, display_name, handle, external_id, status) VALUES
  ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-00000000000a', 'meta_ads', 'Conta 1', '@s1', '900001', 'active'),
  ('00000000-0000-4000-8000-0000000000c2', '00000000-0000-4000-8000-00000000000a', 'meta_ads', 'Conta 2', '@s2', '900002', 'active'),
  ('00000000-0000-4000-8000-0000000000c3', '00000000-0000-4000-8000-00000000000a', 'meta_ads', 'Conta 3', '@s3', '900003', 'inactive'),
  ('00000000-0000-4000-8000-0000000000c4', '00000000-0000-4000-8000-00000000000a', 'meta_ads', 'Conta 4', '@s4', '900004', 'active'),
  ('00000000-0000-4000-8000-0000000000c5', '00000000-0000-4000-8000-00000000000a', 'meta_ads', 'Conta 5', '@s5', '900005', 'active'),
  ('00000000-0000-4000-8000-0000000000c6', '00000000-0000-4000-8000-00000000000a', 'meta_ads', 'Conta 6', '@s6', '900006', 'active'),
  ('00000000-0000-4000-8000-0000000000c7', '00000000-0000-4000-8000-00000000000a', 'meta_ads', 'Conta 7', '@s7', '900007', 'active'),
  ('00000000-0000-4000-8000-0000000000c8', '00000000-0000-4000-8000-00000000000a', 'meta_ads', 'Conta 8', '@s8', '900008', 'active'),
  ('00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-00000000000b', 'meta_ads', 'Conta B', '@sb', '900009', 'active');

INSERT INTO public.ads_account_snapshot (external_account_id, client_id, coletado_em, tentado_em, erro) VALUES
  ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-00000000000a', now() - interval '40 minutes', now(), NULL),
  ('00000000-0000-4000-8000-0000000000c2', '00000000-0000-4000-8000-00000000000a', now(), now(), NULL),
  ('00000000-0000-4000-8000-0000000000c3', '00000000-0000-4000-8000-00000000000a', now(), now(), NULL),
  ('00000000-0000-4000-8000-0000000000c4', '00000000-0000-4000-8000-00000000000a', now() - interval '5 minutes', now(), 'campaigns: erro sintetico'),
  ('00000000-0000-4000-8000-0000000000c5', '00000000-0000-4000-8000-00000000000a', now() - interval '40 minutes 1 second', now(), NULL),
  ('00000000-0000-4000-8000-0000000000c7', '00000000-0000-4000-8000-00000000000a', now() + interval '1 minute', now(), NULL),
  ('00000000-0000-4000-8000-0000000000c8', '00000000-0000-4000-8000-00000000000b', now(), now(), NULL),
  ('00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-00000000000b', now(), now(), NULL);

INSERT INTO public.ads_campaigns (client_id, external_account_id, campaign_id, name, status, effective_status, stop_time, updated_at)
SELECT '00000000-0000-4000-8000-00000000000a', ('00000000-0000-4000-8000-0000000000' || v.conta)::uuid, v.campanha, v.campanha,
       'ACTIVE', v.efetivo, v.fim, v.visto
  FROM (VALUES
    ('c1', 'sintetica-excluida', 'ACTIVE', NULL::timestamptz, now()),
    ('c1', 'sintetica-boa',      'ACTIVE', NULL, now() - interval '40 minutes'),
    ('c1', 'sintetica-vencida',  'ACTIVE', now() - interval '1 second', now()),
    ('c1', 'sintetica-pausada',  'PAUSED', NULL, now()),
    ('c1', 'sintetica-antiga',   'ACTIVE', NULL, now() - interval '40 minutes 1 second'),
    ('c1', 'sintetica-futura',   'ACTIVE', NULL, now() + interval '1 minute'),
    ('c1', 'sintetica-sem-efetivo', NULL, NULL, now()),
    ('c2', 'sintetica-excluida', 'ACTIVE', NULL, now() - interval '1 minute'),
    ('c3', 'sintetica-desligada', 'ACTIVE', NULL, now()),
    ('c4', 'sintetica-recusada',  'ACTIVE', NULL, now()),
    ('c5', 'sintetica-atrasada',  'ACTIVE', NULL, now()),
    ('c6', 'sintetica-sem-coleta', 'ACTIVE', NULL, now()),
    ('c7', 'sintetica-conta-futura', 'ACTIVE', NULL, now()),
    ('c8', 'sintetica-ficha-alheia', 'ACTIVE', NULL, now())
  ) AS v(conta, campanha, efetivo, fim, visto);
INSERT INTO public.ads_campaigns (client_id, external_account_id, campaign_id, name, status, effective_status, updated_at) VALUES
  ('00000000-0000-4000-8000-00000000000b', '00000000-0000-4000-8000-0000000000b1', 'sintetica-excluida', 'mesma do B', 'ACTIVE', 'ACTIVE', now());

INSERT INTO public.ads_campaign_daily (client_id, external_account_id, campaign_id, day, spend) VALUES
  -- O CRM conta o dia de Brasília: com current_date (UTC) o teste falharia de madrugada.
  ('00000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-0000000000c1', 'sintetica-excluida', (now() AT TIME ZONE 'America/Sao_Paulo')::date, 900),
  ('00000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-0000000000c1', 'sintetica-boa', (now() AT TIME ZONE 'America/Sao_Paulo')::date, 10),
  ('00000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-0000000000c2', 'sintetica-excluida', (now() AT TIME ZONE 'America/Sao_Paulo')::date, 5);
INSERT INTO public.ads_campaign_daily (client_id, external_account_id, campaign_id, day, spend)
SELECT '00000000-0000-4000-8000-00000000000b', '00000000-0000-4000-8000-0000000000b1', 'sintetica-excluida', current_date - i, 2
  FROM generate_series(0, 35) AS i;

INSERT INTO public.ads_creatives (client_id, external_account_id, ad_id, campaign_id, effective_status) VALUES
  ('00000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-0000000000c1', 'anuncio-excluido', 'sintetica-excluida', 'ACTIVE'),
  ('00000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-0000000000c1', 'anuncio-bom', 'sintetica-boa', 'ACTIVE'),
  ('00000000-0000-4000-8000-00000000000b', '00000000-0000-4000-8000-0000000000b1', 'anuncio-b', 'sintetica-excluida', 'ACTIVE');
INSERT INTO public.ads_creative_daily (client_id, external_account_id, ad_id, campaign_id, day, spend) VALUES
  ('00000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-0000000000c1', 'anuncio-excluido', 'sintetica-excluida', current_date, 800),
  -- Dia sem campanha: vale a ficha do mesmo anúncio.
  ('00000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-0000000000c1', 'anuncio-excluido', NULL, current_date - 1, 100),
  ('00000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-0000000000c1', 'anuncio-bom', 'sintetica-boa', current_date, 10),
  ('00000000-0000-4000-8000-00000000000b', '00000000-0000-4000-8000-0000000000b1', 'anuncio-b', 'sintetica-excluida', current_date, 7);

CREATE OR REPLACE FUNCTION pg_temp.como(_uid uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', _uid::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', _uid::text, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
END $$;
CREATE OR REPLACE FUNCTION pg_temp.dono() RETURNS void LANGUAGE plpgsql AS $$ BEGIN EXECUTE 'RESET ROLE'; END $$;

-- ── 1. Sem regra, nada muda ─────────────────────────────────────────────────
SELECT is((SELECT count(*)::int FROM public.ads_regras_de_leitura), 0, 'a migration não traz regra nenhuma');
SELECT is((SELECT count(*)::int FROM public.ads_campaigns_leitura), (SELECT count(*)::int FROM public.ads_campaigns), 'sem regra: mesmas campanhas');
SELECT is((SELECT count(*)::int FROM public.ads_campaign_daily_leitura), (SELECT count(*)::int FROM public.ads_campaign_daily), 'sem regra: mesmos dias');

-- ── 2. Permissões ───────────────────────────────────────────────────────────
SELECT ok((SELECT relrowsecurity FROM pg_class WHERE oid = 'public.ads_regras_de_leitura'::regclass), 'RLS ligada na regra');
SELECT ok(NOT has_table_privilege('anon', 'public.' || v, 'SELECT'), 'anon não lê ' || v)
  FROM unnest(ARRAY['ads_regras_de_leitura', 'ads_contas_leitura', 'ads_campaigns_leitura', 'ads_campaign_daily_leitura', 'ads_creatives_leitura', 'ads_creative_daily_leitura']) AS v;
SELECT ok(NOT has_table_privilege(r, 'public.ads_regras_de_leitura', p), r || ' sem ' || p || ' na regra')
  FROM unnest(ARRAY['authenticated', 'service_role']) AS r, unnest(ARRAY['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) AS p;
SELECT ok((SELECT reloptions @> ARRAY['security_invoker=true'] FROM pg_class WHERE oid = ('public.' || v)::regclass), v || ' usa a permissão de quem lê')
  FROM unnest(ARRAY['ads_contas_leitura', 'ads_campaigns_leitura', 'ads_campaign_daily_leitura', 'ads_creatives_leitura', 'ads_creative_daily_leitura']) AS v;

SELECT ok(has_table_privilege(r, 'public.' || t, 'SELECT'), r || ' tem SELECT em ' || t)
  FROM unnest(ARRAY['authenticated', 'service_role']) AS r, unnest(ARRAY['ads_creatives', 'ads_creative_daily']) AS t;
SELECT ok((SELECT relrowsecurity FROM pg_class WHERE oid = ('public.' || t)::regclass), 'RLS ligada em ' || t)
  FROM unnest(ARRAY['ads_creatives', 'ads_creative_daily']) AS t;

-- ── 3. A regra (o dono do banco liga) ───────────────────────────────────────
INSERT INTO public.ads_regras_de_leitura (client_id, external_account_id, campaign_id, motivo, decidido_por)
VALUES ('00000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-0000000000c1', 'sintetica-excluida', 'teste', 'teste');

-- Todo leitor autorizado de anúncios do Cliente A: admin, equipe do cliente e o próprio cliente.
CREATE OR REPLACE FUNCTION pg_temp.leitor(_uid uuid, _quem text) RETURNS SETOF text LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.como(_uid);
  RETURN NEXT is((SELECT count(*)::int FROM public.ads_campaigns_leitura
    WHERE external_account_id = '00000000-0000-4000-8000-0000000000c1' AND campaign_id = 'sintetica-excluida'), 0, _quem || ': campanha fora da lista');
  RETURN NEXT is((SELECT sum(spend) FROM public.ads_campaign_daily_leitura WHERE client_id = '00000000-0000-4000-8000-00000000000a'), 15::numeric, _quem || ': total sem o gasto excluído');
  RETURN NEXT is((SELECT campaign_id FROM public.ads_campaign_daily_leitura WHERE client_id = '00000000-0000-4000-8000-00000000000a' ORDER BY spend DESC LIMIT 1),
    'sintetica-boa', _quem || ': exclusão vem antes da ordem e do limite');
  RETURN NEXT is((SELECT sum(spend) FROM public.ads_creative_daily_leitura WHERE client_id = '00000000-0000-4000-8000-00000000000a'), 10::numeric, _quem || ': criativos sem o gasto excluído');
  RETURN NEXT is((SELECT array_agg(ad_id ORDER BY ad_id) FROM public.ads_creatives_leitura WHERE client_id = '00000000-0000-4000-8000-00000000000a'), ARRAY['anuncio-bom'], _quem || ': só o anúncio preservado');
  RETURN NEXT is((SELECT count(*)::int FROM public.ads_campaigns_leitura WHERE client_id = '00000000-0000-4000-8000-00000000000a'), 13, _quem || ': as outras campanhas continuam');
  PERFORM pg_temp.dono();
END $$;
SELECT pg_temp.leitor('00000000-0000-4000-8000-000000000001', 'admin');
SELECT pg_temp.leitor('00000000-0000-4000-8000-000000000002', 'tráfego do cliente');
SELECT pg_temp.leitor('00000000-0000-4000-8000-00000000000a', 'cliente');

SELECT is((SELECT count(*)::int FROM public.ads_campaigns_leitura WHERE campaign_id = 'sintetica-excluida'), 2,
  'mesmo id em outra conta e em outro cliente é preservado');
SELECT is((SELECT count(*)::int FROM public.ads_campaigns WHERE campaign_id = 'sintetica-excluida'), 3, 'as linhas originais continuam na tabela');

-- ── 4. Cliente B igual, e nada cruza ────────────────────────────────────────
SELECT pg_temp.como('00000000-0000-4000-8000-00000000000b');
SELECT is((SELECT count(*)::int FROM public.ads_campaign_daily_leitura), 36, 'Cliente B: as 36 linhas continuam');
SELECT is((SELECT sum(spend) FROM public.ads_campaign_daily_leitura), 72::numeric, 'Cliente B: mesmo total');
SELECT is((SELECT count(*)::int FROM public.ads_campaigns_leitura WHERE client_id <> '00000000-0000-4000-8000-00000000000b'), 0, 'Cliente B não lê campanha do A');
SELECT is((SELECT count(*)::int FROM public.ads_contas_leitura WHERE client_id <> '00000000-0000-4000-8000-00000000000b'), 0, 'Cliente B não lê conta do A');
SELECT is((SELECT count(campaign_id)::int FROM public.ads_regras_de_leitura), 0, 'Cliente B não lê a regra do A');
SELECT pg_temp.dono();

SELECT pg_temp.como('00000000-0000-4000-8000-000000000003');
SELECT is((SELECT count(*)::int FROM public.ads_campaigns_leitura), 0, 'equipe fora do cliente não lê campanha');
SELECT is((SELECT count(*)::int FROM public.ads_campaign_daily_leitura), 0, 'equipe fora do cliente não lê dias');
SELECT is((SELECT count(campaign_id)::int FROM public.ads_regras_de_leitura), 0, 'equipe fora do cliente não lê regra');
SELECT pg_temp.dono();
SELECT pg_temp.como('00000000-0000-4000-8000-000000000004');
SELECT is((SELECT count(*)::int FROM public.ads_campaigns_leitura), 0, 'sem papel não lê nada');
SELECT pg_temp.dono();

SELECT pg_temp.como('00000000-0000-4000-8000-00000000000a');
SELECT throws_ok($$UPDATE public.ads_regras_de_leitura SET ativa = false$$, '42501', NULL, 'cliente não desliga a regra');
SELECT throws_ok($$SELECT motivo FROM public.ads_regras_de_leitura$$, '42501', NULL, 'o motivo é interno');
SELECT throws_ok($$UPDATE public.ads_creatives_leitura SET ad_name = 'x'$$, '42501', NULL, 'a view não aceita escrita');
SELECT pg_temp.dono();
SELECT pg_temp.como('00000000-0000-4000-8000-000000000001');
SELECT throws_ok(
  $$INSERT INTO public.ads_regras_de_leitura (client_id, external_account_id, campaign_id, motivo, decidido_por)
    VALUES (gen_random_uuid(), gen_random_uuid(), 'x', 'x', 'x')$$, '42501', NULL, 'nem o admin cria regra pela API');
SELECT pg_temp.dono();

-- Criativos: nas tabelas e nas views, cada pessoa só lê o cliente dela.
CREATE OR REPLACE FUNCTION pg_temp.criativos(_uid uuid, _quem text, _le_a boolean, _le_b boolean) RETURNS SETOF text LANGUAGE plpgsql AS $$
DECLARE
  _t text;
  _a boolean;
  _b boolean;
BEGIN
  PERFORM pg_temp.como(_uid);
  FOREACH _t IN ARRAY ARRAY['ads_creatives', 'ads_creatives_leitura', 'ads_creative_daily', 'ads_creative_daily_leitura'] LOOP
    EXECUTE format('SELECT EXISTS (SELECT 1 FROM public.%I WHERE client_id = %L), EXISTS (SELECT 1 FROM public.%I WHERE client_id = %L)',
      _t, '00000000-0000-4000-8000-00000000000a', _t, '00000000-0000-4000-8000-00000000000b') INTO _a, _b;
    RETURN NEXT is(_a, _le_a, _quem || ': Cliente A em ' || _t);
    RETURN NEXT is(_b, _le_b, _quem || ': Cliente B em ' || _t);
  END LOOP;
  PERFORM pg_temp.dono();
END $$;
SELECT pg_temp.criativos('00000000-0000-4000-8000-000000000001', 'admin', true, true);
SELECT pg_temp.criativos('00000000-0000-4000-8000-000000000002', 'tráfego do A', true, false);
SELECT pg_temp.criativos('00000000-0000-4000-8000-000000000003', 'equipe sem vínculo', false, false);
SELECT pg_temp.criativos('00000000-0000-4000-8000-000000000004', 'sem papel', false, false);
SELECT pg_temp.criativos('00000000-0000-4000-8000-00000000000a', 'cliente A', true, false);
SELECT pg_temp.criativos('00000000-0000-4000-8000-00000000000b', 'cliente B', false, true);

-- ── 5. Estado de cada conta e campanha ativa confirmada ─────────────────────
SELECT is((SELECT estado FROM public.ads_contas_leitura WHERE external_account_id = ('00000000-0000-4000-8000-0000000000' || e.conta)::uuid), e.estado, 'conta ' || e.conta || ': ' || e.estado)
  FROM (VALUES ('c1', 'valida'), ('c2', 'valida'), ('c3', 'coleta_desligada'), ('c4', 'leitura_recusada'), ('c5', 'atrasada'),
               ('c6', 'sem_coleta'), ('c7', 'sem_coleta'), ('c8', 'sem_coleta'), ('b1', 'valida')) AS e(conta, estado);
SELECT is((SELECT ultima_coleta_em FROM public.ads_contas_leitura WHERE external_account_id = '00000000-0000-4000-8000-0000000000c7'), NULL, 'data no futuro não vira última coleta');
SELECT is((SELECT ultima_coleta_em FROM public.ads_contas_leitura WHERE external_account_id = '00000000-0000-4000-8000-0000000000c4'), now() - interval '5 minutes', 'recusada: a última válida fica');

SELECT is(
  (SELECT array_agg(right(external_account_id::text, 2) || ':' || campaign_id ORDER BY external_account_id, campaign_id)
     FROM public.ads_campaigns_leitura WHERE client_id = '00000000-0000-4000-8000-00000000000a' AND ativa_confirmada),
  ARRAY['c1:sintetica-boa', 'c2:sintetica-excluida'],
  'ativas do A: só a do limite de 40 min e a da outra conta; vencida, pausada, antiga, futura, desligada, recusada, atrasada e sem coleta ficam fora');
SELECT is((SELECT effective_status FROM public.ads_campaigns_leitura WHERE campaign_id = 'sintetica-desligada'), 'ACTIVE', 'o status bruto não muda');
SELECT is((SELECT count(*)::int FROM public.ads_campaigns_leitura WHERE ativa_confirmada IS NULL OR leitura_confirmada IS NULL), 0, 'a confirmação nunca é nula');

-- ── 6. Boletim e CRM usam a mesma leitura ───────────────────────────────────
SELECT is(
  (SELECT count(*)::int FROM jsonb_array_elements(public.ads_boletim_minimo_fatos() -> 'campanhas') AS c
    WHERE c ->> 'external_account_id' = '00000000-0000-4000-8000-0000000000c1' AND c ->> 'campaign_id' = 'sintetica-excluida'),
  0, 'boletim: sem a campanha excluída');
SELECT is(
  (SELECT jsonb_array_length(c -> 'dias') FROM jsonb_array_elements(public.ads_boletim_minimo_fatos() -> 'campanhas') AS c
    WHERE c ->> 'external_account_id' = '00000000-0000-4000-8000-0000000000c2'),
  1, 'boletim: os dias não se misturam entre contas');
SELECT ok(pg_get_functiondef(f::regprocedure) ~ '_leitura'
      AND pg_get_functiondef(f::regprocedure) !~ '\mpublic\.(ads_campaigns|ads_campaign_daily|ads_creatives|ads_creative_daily)\M',
  f || ' lê só as views')
  FROM unnest(ARRAY['public.crm_campanhas_de_anuncio()', 'public.crm_meu_anuncio()', 'public.crm_trafego_do_cliente(uuid, integer)']) AS f;
SELECT ok(pg_get_functiondef('public.crm_trafego_do_cliente(uuid, integer)'::regprocedure) ~ 'ac\.client_id = _client',
  'CRM: o nome da campanha só sai do próprio cliente');
SELECT ok(pg_get_functiondef('public.crm_meu_anuncio()'::regprocedure) ~ 'ac\.client_id = p\.client_id\s+and ac\.external_account_id = p\.external_account_id\s+and ac\.campaign_id = p\.campaign_id',
  'CRM: nome e situação vêm da mesma campanha, conta e cliente');
SELECT ok(NOT has_function_privilege('anon', f, 'EXECUTE') AND has_function_privilege('authenticated', f, 'EXECUTE'), f || ': mesmas permissões')
  FROM unnest(ARRAY['public.crm_campanhas_de_anuncio()', 'public.crm_meu_anuncio()', 'public.crm_trafego_do_cliente(uuid, integer)']) AS f;

INSERT INTO public.produto_contas (nome, client_id, estado) VALUES
  ('Cliente A', '00000000-0000-4000-8000-00000000000a', 'cortesia');

SELECT pg_temp.como('00000000-0000-4000-8000-000000000003');
SELECT throws_ok($$SELECT public.crm_trafego_do_cliente('00000000-0000-4000-8000-00000000000a', 30)$$, '42501', NULL, 'CRM: equipe fora do cliente não lê');
SELECT pg_temp.dono();
SELECT pg_temp.como('00000000-0000-4000-8000-000000000002');
SELECT throws_ok($$SELECT public.crm_trafego_do_cliente('00000000-0000-4000-8000-00000000000b', 30)$$, '42501', NULL, 'CRM: equipe do A não lê o B');
SELECT is((public.crm_trafego_do_cliente('00000000-0000-4000-8000-00000000000a', 30) -> 'totais' ->> 'gasto')::numeric, 15::numeric,
  'CRM: equipe do cliente lê, sem o gasto excluído');
SELECT pg_temp.dono();
SELECT pg_temp.como('00000000-0000-4000-8000-000000000001');
SELECT is((public.crm_trafego_do_cliente('00000000-0000-4000-8000-00000000000a', 30) -> 'totais' ->> 'gasto')::numeric, 15::numeric, 'CRM: admin lê');
SELECT pg_temp.dono();
SELECT pg_temp.como('00000000-0000-4000-8000-00000000000a');
SELECT throws_ok($$SELECT public.crm_trafego_do_cliente('00000000-0000-4000-8000-00000000000a', 30)$$, '42501', NULL, 'CRM: o cliente continua sem esta leitura');
SELECT pg_temp.dono();
SELECT set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claims', '{"role":"service_role"}', true);
SET LOCAL ROLE service_role;
SELECT is((public.crm_trafego_do_cliente('00000000-0000-4000-8000-00000000000a', 30) -> 'totais' ->> 'gasto')::numeric, 15::numeric, 'CRM: o servidor lê como antes');
RESET ROLE;

-- ── 7. Reversão com um UPDATE ───────────────────────────────────────────────
UPDATE public.ads_regras_de_leitura SET ativa = false
 WHERE client_id = '00000000-0000-4000-8000-00000000000a'
   AND external_account_id = '00000000-0000-4000-8000-0000000000c1' AND campaign_id = 'sintetica-excluida';
SELECT is((SELECT count(*)::int FROM public.ads_campaigns_leitura WHERE client_id = '00000000-0000-4000-8000-00000000000a'), 14, 'reverter traz de volta só a excluída');
SELECT is((SELECT sum(spend) FROM public.ads_campaign_daily_leitura WHERE client_id = '00000000-0000-4000-8000-00000000000a'), 915::numeric, 'o total volta inteiro');
SELECT is((SELECT sum(spend) FROM public.ads_creative_daily_leitura WHERE client_id = '00000000-0000-4000-8000-00000000000a'), 910::numeric, 'os criativos voltam inteiros');
SELECT is((SELECT count(*)::int FROM public.ads_regras_de_leitura), 1, 'o registro da decisão fica');

SELECT * FROM finish();
ROLLBACK;
