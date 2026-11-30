-- 30/11/2026 (dono): no CRM que os clientes usam, marcar o card como vindo do tráfego pago e cruzar
-- com a gestão de tráfego da Aceleriq (gasto por campanha), para a equipe e os agentes conferirem.
-- Aditiva: três funções novas. Nenhuma tabela muda.

-- 1) A regra única de "veio do tráfego pago" (o painel, o funil e o MCP usam a mesma).
create or replace function public.crm_lead_trafego_pago(_origin text, _ads_campaign_id text, _clique jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(lower(btrim(_origin)), '') in ('trafego_pago', 'meta', 'google', 'meta_ads', 'google_ads')
      or nullif(btrim(coalesce(_ads_campaign_id, '')), '') is not null
      or (_clique is not null and jsonb_typeof(_clique) = 'object'
          and (_clique ? 'fbclid' or _clique ? 'gclid' or _clique ? 'leadgen_id' or _clique ? 'ctwa_clid'
               or lower(coalesce(_clique ->> 'utm_medium', '')) ~ '(cpc|ppc|paid|ads|pago)'))
$$;

grant execute on function public.crm_lead_trafego_pago(text, text, jsonb) to authenticated, service_role;

-- 2) As campanhas de anúncio da empresa do CRM (para o vendedor escolher no card). Só id, nome e situação.
create or replace function public.crm_campanhas_de_anuncio()
returns table (campaign_id text, nome text, situacao text)
language sql
stable
security definer
set search_path = ''
as $$
  select c.campaign_id, c.name, c.effective_status
    from public.ads_campaigns c
    join public.produto_contas pc on pc.client_id = c.client_id
   where pc.id = public.crm_conta_atual()
     and c.campaign_id is not null
   order by (c.effective_status = 'ACTIVE') desc, c.updated_at desc nulls last
   limit 100
$$;

revoke all on function public.crm_campanhas_de_anuncio() from public, anon;
grant execute on function public.crm_campanhas_de_anuncio() to authenticated;

-- 3) A gestão de tráfego da Aceleriq lê o CRM do cliente: leads do tráfego pago por campanha, ganhos,
-- valor ganho e o gasto da mesma campanha no período (custo por lead e por venda de verdade).
-- Só a equipe (admin, gestor, tráfego) e o servidor (MCP, agentes). Contatos do lead não saem daqui.
create or replace function public.crm_trafego_do_cliente(_client uuid, _dias integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  _conta uuid;
  _nome text;
  _ate date := (now() at time zone 'America/Sao_Paulo')::date;
  _de date;
  _r jsonb;
begin
  if not (coalesce(auth.role(), '') = 'service_role'
          or public.has_role(auth.uid(), 'admin') or public.has_role(auth.uid(), 'manager')
          or public.has_role(auth.uid(), 'traffic')) then
    raise exception 'Só a equipe da Aceleriq lê o CRM do cliente.' using errcode = '42501';
  end if;
  _de := _ate - (least(greatest(coalesce(_dias, 30), 1), 365) - 1);

  select c.id, c.nome into _conta, _nome
    from public.produto_contas c
   where c.client_id = _client and c.crm_ativo
   order by c.criado_em
   limit 1;

  if _conta is null then
    return jsonb_build_object('tem_crm', false, 'de', _de, 'ate', _ate,
      'frase', 'Este cliente não usa o CRM da Aceleriq: não há leads para cruzar com os anúncios.');
  end if;

  with leads as (
    select l.id, l.name, l.stage, l.created_at,
           nullif(btrim(coalesce(l.ads_campaign_id, '')), '') as cid,
           nullif(btrim(coalesce(l.origem_clique ->> 'utm_campaign', '')), '') as utm_campanha,
           public.crm_valor_do_negocio(l.monthly_value, l.one_off_value) as valor,
           public.crm_lead_trafego_pago(l.origin, l.ads_campaign_id, l.origem_clique) as pago
      from public.crm_leads l
     where l.conta_id = _conta
       and l.archived_at is null
       and l.created_at >= (_de::timestamp at time zone 'America/Sao_Paulo')
       and l.created_at < ((_ate + 1)::timestamp at time zone 'America/Sao_Paulo')
  ), gasto as (
    select d.campaign_id as cid, max(d.campaign_name) as nome, sum(d.spend) as gasto
      from public.ads_campaign_daily d
     where d.client_id = _client and d.day between _de and _ate
     group by d.campaign_id
  ), por_lead as (
    select coalesce(p.cid, '') as cid,
           count(*) as leads,
           count(*) filter (where p.stage not in ('ganho', 'perdido')) as abertos,
           count(*) filter (where p.stage = 'ganho') as ganhos,
           count(*) filter (where p.stage = 'perdido') as perdidos,
           coalesce(sum(p.valor) filter (where p.stage = 'ganho'), 0) as valor_ganho
      from leads p where p.pago
     group by coalesce(p.cid, '')
  ), juntos as (
    select coalesce(nullif(pl.cid, ''), g.cid) as campaign_id,
           coalesce(g.nome,
                    (select ac.name from public.ads_campaigns ac where ac.campaign_id = nullif(pl.cid, '') limit 1),
                    case when coalesce(pl.cid, '') = '' then 'Sem campanha marcada' end) as campanha,
           coalesce(pl.leads, 0) as leads, coalesce(pl.abertos, 0) as abertos, coalesce(pl.ganhos, 0) as ganhos,
           coalesce(pl.perdidos, 0) as perdidos, coalesce(pl.valor_ganho, 0) as valor_ganho,
           round(coalesce(g.gasto, 0), 2) as gasto
      from por_lead pl
      full join gasto g on g.cid = nullif(pl.cid, '')
  ), tot as (
    select count(*) as leads,
           count(*) filter (where pago) as pagos,
           count(*) filter (where pago and stage not in ('ganho', 'perdido')) as abertos,
           count(*) filter (where pago and stage = 'ganho') as ganhos,
           count(*) filter (where pago and stage = 'perdido') as perdidos,
           coalesce(sum(valor) filter (where pago and stage = 'ganho'), 0) as valor_ganho,
           count(*) filter (where pago and cid is null) as sem_campanha,
           (select round(coalesce(sum(g.gasto), 0), 2) from gasto g) as gasto
      from leads
  )
  select jsonb_build_object(
    'tem_crm', true,
    'conta_id', _conta,
    'empresa', _nome,
    'de', _de,
    'ate', _ate,
    'totais', (select jsonb_build_object(
        'leads', t.leads, 'leads_trafego', t.pagos, 'abertos', t.abertos, 'ganhos', t.ganhos, 'perdidos', t.perdidos,
        'valor_ganho', t.valor_ganho, 'gasto', t.gasto, 'sem_campanha', t.sem_campanha,
        'custo_por_lead', case when t.pagos > 0 and t.gasto > 0 then round(t.gasto / t.pagos, 2) end,
        'custo_por_venda', case when t.ganhos > 0 and t.gasto > 0 then round(t.gasto / t.ganhos, 2) end) from tot t),
    'por_campanha', coalesce((select jsonb_agg(to_jsonb(j) || jsonb_build_object(
          'custo_por_lead', case when j.leads > 0 and j.gasto > 0 then round(j.gasto / j.leads, 2) end,
          'custo_por_venda', case when j.ganhos > 0 and j.gasto > 0 then round(j.gasto / j.ganhos, 2) end)
        order by j.gasto desc, j.leads desc) from juntos j where j.leads > 0 or j.gasto > 0), '[]'::jsonb),
    'recentes', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'nome', r.name, 'etapa', r.stage, 'valor', r.valor,
          'criado_em', r.created_at, 'campanha', coalesce((select g.nome from gasto g where g.cid = r.cid), r.utm_campanha))
        order by r.created_at desc)
        from (select * from leads where pago order by created_at desc limit 30) r), '[]'::jsonb)
  ) into _r;
  return _r;
end;
$$;

revoke all on function public.crm_trafego_do_cliente(uuid, integer) from public, anon;
grant execute on function public.crm_trafego_do_cliente(uuid, integer) to authenticated, service_role;
