-- Coleta de campanhas do Meta Ads com as arquivadas.
-- Roda no banco descartável do `supabase test db`, depois de todas as migrations.
-- Tudo é fictício e o ROLLBACK final desfaz. Nada sai para a rede: net.http_get só
-- põe o pedido na fila, e a fila desta transação nunca é confirmada.
BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap;

SELECT plan(21);

-- 1) A URL de cada caminho.
SELECT is(
  social_private.ads_url('campaigns', '1000', 'token-ficticio', NULL, NULL, NULL),
  'https://graph.facebook.com/v21.0/act_1000/campaigns'
  || '?fields=id,name,status,effective_status,objective,daily_budget'
  || ',lifetime_budget,start_time,stop_time'
  || '&effective_status=%5B%22ACTIVE%22%2C%22PAUSED%22%2C%22PENDING_REVIEW%22'
  || '%2C%22DISAPPROVED%22%2C%22PREAPPROVED%22%2C%22PENDING_BILLING_INFO%22'
  || '%2C%22CAMPAIGN_PAUSED%22%2C%22ARCHIVED%22%2C%22ADSET_PAUSED%22'
  || '%2C%22IN_PROCESS%22%2C%22WITH_ISSUES%22%5D'
  || '&limit=200&access_token=token-ficticio',
  'campanhas pede os estados por extenso, com ARCHIVED e sem DELETED'
);

SELECT is(
  social_private.ads_url('campaigns', '1000', 'token-ficticio', NULL, NULL, 'CURSOR2'),
  replace(
    social_private.ads_url('campaigns', '1000', 'token-ficticio', NULL, NULL, NULL),
    '&limit=200', '&limit=200&after=CURSOR2'
  ),
  'a página seguinte mantém o mesmo filtro e só acrescenta o cursor'
);

SELECT is(
  social_private.ads_url('account', '1000', 'token-ficticio', NULL, NULL, NULL),
  'https://graph.facebook.com/v21.0/act_1000'
  || '?fields=name,account_id,currency,account_status,disable_reason'
  || ',amount_spent,balance,spend_cap,is_prepay_account,timezone_name'
  || '&access_token=token-ficticio',
  'o caminho da conta não mudou'
);

SELECT is(
  social_private.ads_url('saldo', '1000', 'token-ficticio', NULL, NULL, NULL),
  'https://graph.facebook.com/v21.0/act_1000'
  || '?fields=funding_source_details,business{id,name}&access_token=token-ficticio',
  'o caminho do saldo não mudou'
);

SELECT is(
  social_private.ads_url('insights', '1000', 'token-ficticio', '2026-11-01', '2026-11-30', 'CURSOR2'),
  'https://graph.facebook.com/v21.0/act_1000/insights?level=campaign&time_increment=1'
  || '&time_range=%7B%22since%22%3A%222026-11-01%22%2C%22until%22%3A%222026-11-30%22%7D'
  || '&fields=campaign_id,campaign_name,objective,spend,impressions,reach'
  || ',clicks,inline_link_clicks,ctr,cpc,cpm,frequency,actions'
  || ',cost_per_action_type,action_values,date_start'
  || '&limit=500&after=CURSOR2&access_token=token-ficticio',
  'o caminho dos números diários não mudou'
);

SELECT ok(
  (SELECT p.prosecdef AND p.provolatile = 's' AND p.proconfig = ARRAY['search_path=""']
     FROM pg_proc AS p
    WHERE p.oid = 'social_private.ads_url(text,text,text,date,date,text)'::regprocedure),
  'a função continua stable, security definer e com search_path vazio'
);

SELECT is(
  (SELECT count(*)::int FROM pg_proc AS p
    WHERE p.pronamespace = 'social_private'::regnamespace AND p.proname = 'ads_url'),
  1, 'não nasceu uma segunda assinatura'
);

SELECT is(
  has_schema_privilege('anon', 'social_private', 'USAGE')
  OR has_schema_privilege('authenticated', 'social_private', 'USAGE'),
  false, 'o esquema privado segue fechado para anon e authenticated'
);

-- 2) A leitura da resposta, com o motor de verdade (ads_metrics_tick).
INSERT INTO auth.users (id, email)
VALUES ('ad500000-0000-4000-8000-000000000001', 'anuncios-ficticios@test.local');

INSERT INTO public.external_accounts (id, client_id, platform, external_id, display_name, status)
VALUES (
  'ad500000-0000-4000-8000-0000000000aa', 'ad500000-0000-4000-8000-000000000001',
  'meta_ads', '1000', 'Conta fictícia', 'active'
);

INSERT INTO social_private.ads_tokens (external_account_id, access_token_secret_id, label)
VALUES (
  'ad500000-0000-4000-8000-0000000000aa',
  vault.create_secret('token-ficticio', 'pgtap-ads-arquivadas', 'Só para o teste', NULL),
  'Token fictício'
);

-- Conta já tentada agora: o motor não abre coleta nova para ela.
INSERT INTO public.ads_account_snapshot (external_account_id, client_id, tentado_em)
VALUES ('ad500000-0000-4000-8000-0000000000aa', 'ad500000-0000-4000-8000-000000000001', now());

INSERT INTO public.ads_campaigns
  (client_id, external_account_id, campaign_id, name, status, effective_status, updated_at)
SELECT 'ad500000-0000-4000-8000-000000000001', 'ad500000-0000-4000-8000-0000000000aa',
       c, 'Campanha fictícia', 'ACTIVE', 'ACTIVE', '2026-01-01T00:00:00Z'
  FROM unnest(ARRAY['ficticia-arquivada', 'ficticia-pagina-2', 'ficticia-omitida']) AS c;

CREATE FUNCTION pg_temp.responder(_id bigint, _status integer, _corpo text) RETURNS void
LANGUAGE sql AS $f$
  INSERT INTO net._http_response (id, status_code, content) VALUES (_id, _status, _corpo);
$f$;

CREATE FUNCTION pg_temp.pedir(_id bigint) RETURNS void
LANGUAGE sql AS $f$
  INSERT INTO social_private.ads_metrics_requests
    (external_account_id, client_id, kind, request_id, since, until)
  VALUES ('ad500000-0000-4000-8000-0000000000aa', 'ad500000-0000-4000-8000-000000000001',
          'campaigns', _id, '2026-11-01', '2026-11-30');
$f$;

CREATE FUNCTION pg_temp.situacao(_campanha text) RETURNS text
LANGUAGE sql AS $f$
  SELECT status || '/' || effective_status FROM public.ads_campaigns
   WHERE external_account_id = 'ad500000-0000-4000-8000-0000000000aa' AND campaign_id = _campanha;
$f$;

-- Erro da Meta: nada muda e o pedido fica para nova tentativa.
SELECT pg_temp.pedir(990000001);
SELECT pg_temp.responder(990000001, 400, '{"error":{"code":100,"message":"ficticio"}}');
SELECT lives_ok('SELECT public.ads_metrics_tick()', 'o motor segue depois de um erro');
SELECT is(pg_temp.situacao('ficticia-arquivada'), 'ACTIVE/ACTIVE', 'erro não muda a situação');
SELECT is(
  (SELECT attempts FROM social_private.ads_metrics_requests
    WHERE external_account_id = 'ad500000-0000-4000-8000-0000000000aa'),
  1, 'o pedido com erro conta uma tentativa'
);
DELETE FROM social_private.ads_metrics_requests
 WHERE external_account_id = 'ad500000-0000-4000-8000-0000000000aa';

-- Página 1: traz a arquivada e avisa que há outra página.
SELECT pg_temp.pedir(990000002);
SELECT pg_temp.responder(990000002, 200,
  '{"data":[{"id":"ficticia-arquivada","name":"Campanha fictícia","status":"ARCHIVED","effective_status":"ARCHIVED"}],'
  || '"paging":{"cursors":{"after":"CURSOR2"},"next":"https://invalid.example/proxima"}}');
SELECT lives_ok('SELECT public.ads_metrics_tick()', 'o motor lê a primeira página');
SELECT is(pg_temp.situacao('ficticia-arquivada'), 'ARCHIVED/ARCHIVED', 'ARCHIVED explícito é gravado');
SELECT is(pg_temp.situacao('ficticia-pagina-2'), 'ACTIVE/ACTIVE', 'quem está na outra página espera a resposta dela');
SELECT is(
  (SELECT q.url FROM social_private.ads_metrics_requests AS r
     JOIN net.http_request_queue AS q ON q.id = r.request_id
    WHERE r.external_account_id = 'ad500000-0000-4000-8000-0000000000aa'
      AND r.after_cursor = 'CURSOR2'),
  social_private.ads_url('campaigns', '1000', 'token-ficticio', NULL, NULL, 'CURSOR2'),
  'a segunda página sai com o cursor e o mesmo filtro'
);

-- Página 2: última.
SELECT pg_temp.responder(
  (SELECT request_id FROM social_private.ads_metrics_requests
    WHERE external_account_id = 'ad500000-0000-4000-8000-0000000000aa'),
  200,
  '{"data":[{"id":"ficticia-pagina-2","name":"Campanha fictícia","status":"ARCHIVED","effective_status":"ARCHIVED"}],'
  || '"paging":{"cursors":{"after":"CURSOR3"}}}');
SELECT lives_ok('SELECT public.ads_metrics_tick()', 'o motor lê a segunda página');
SELECT is(pg_temp.situacao('ficticia-pagina-2'), 'ARCHIVED/ARCHIVED', 'a arquivada da segunda página é gravada');
SELECT is(
  (SELECT count(*)::int FROM social_private.ads_metrics_requests
    WHERE external_account_id = 'ad500000-0000-4000-8000-0000000000aa'),
  0, 'sem paging.next a leitura termina'
);

-- Lista vazia e omissão não viram estado.
SELECT pg_temp.pedir(990000003);
SELECT pg_temp.responder(990000003, 200, '{"data":[]}');
SELECT lives_ok('SELECT public.ads_metrics_tick()', 'o motor aceita lista vazia');
SELECT is(
  (SELECT pg_temp.situacao('ficticia-omitida') || ' ' || (updated_at = '2026-01-01T00:00:00Z')::text
     FROM public.ads_campaigns
    WHERE external_account_id = 'ad500000-0000-4000-8000-0000000000aa'
      AND campaign_id = 'ficticia-omitida'),
  'ACTIVE/ACTIVE true',
  'campanha que nunca veio na resposta fica como estava'
);
SELECT is(pg_temp.situacao('ficticia-arquivada'), 'ARCHIVED/ARCHIVED', 'lista vazia não desfaz o que foi lido');

SELECT * FROM finish();

ROLLBACK;
