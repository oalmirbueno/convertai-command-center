-- Campanhas arquivadas na coleta do Meta Ads.
--
-- Sem filtro, a Meta não devolve campanha ARCHIVED nem DELETED em /campaigns.
-- A campanha arquivada ficava no painel com a última situação lida, muitas vezes
-- ACTIVE. Aqui o pedido passa a listar os estados por extenso, com ARCHIVED.
-- DELETED continua de fora, como já era.
--
-- Muda só o caminho campaigns de social_private.ads_url. Assinatura, dono,
-- permissões e os caminhos account, saldo e insights são os de 20260925162027.
-- Nenhuma linha é alterada aqui. A situação só muda quando a Meta responde por ela.
--
-- Para reverter: nova migration com a função de 20260925162027, sem effective_status.

create or replace function social_private.ads_url(
  _kind text, _act text, _token text, _since date, _until date, _after text
)
returns text
language sql
stable
security definer
set search_path = ''
as $fn$
  select case _kind
    when 'account' then
      'https://graph.facebook.com/v21.0/act_' || _act
      || '?fields=name,account_id,currency,account_status,disable_reason'
      || ',amount_spent,balance,spend_cap,is_prepay_account,timezone_name'
      || '&access_token=' || _token
    when 'saldo' then
      'https://graph.facebook.com/v21.0/act_' || _act
      || '?fields=funding_source_details,business{id,name}'
      || '&access_token=' || _token
    when 'campaigns' then
      'https://graph.facebook.com/v21.0/act_' || _act || '/campaigns'
      || '?fields=id,name,status,effective_status,objective,daily_budget'
      || ',lifetime_budget,start_time,stop_time'
      || '&effective_status=' || social_private.autopublish_urlencode(
           '["ACTIVE","PAUSED","PENDING_REVIEW","DISAPPROVED","PREAPPROVED"'
           || ',"PENDING_BILLING_INFO","CAMPAIGN_PAUSED","ARCHIVED","ADSET_PAUSED"'
           || ',"IN_PROCESS","WITH_ISSUES"]')
      || '&limit=200'
      || coalesce('&after=' || _after, '')
      || '&access_token=' || _token
    else
      'https://graph.facebook.com/v21.0/act_' || _act || '/insights'
      || '?level=campaign&time_increment=1'
      || '&time_range=' || social_private.autopublish_urlencode(
           '{"since":"' || _since::text || '","until":"' || _until::text || '"}')
      || '&fields=campaign_id,campaign_name,objective,spend,impressions,reach'
      || ',clicks,inline_link_clicks,ctr,cpc,cpm,frequency,actions'
      || ',cost_per_action_type,action_values,date_start'
      || '&limit=500'
      || coalesce('&after=' || _after, '')
      || '&access_token=' || _token
  end;
$fn$;
