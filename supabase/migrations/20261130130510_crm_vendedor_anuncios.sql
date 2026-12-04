-- 30/11/2026 (dono): na HS cada conjunto da campanha de WhatsApp leva ao WhatsApp Business de um vendedor
-- (Henrique e Lucas). O CRM passa a saber disso: cada vendedor guarda os conjuntos de anúncio que levam até
-- ele. Com isso o card "veio do anúncio" já sai com a campanha certa e a gestão de tráfego separa gasto,
-- leads e vendas por vendedor.
-- Aditiva: uma coluna nova (vazia por padrão), uma função nova, uma função substituída (mesma assinatura)
-- e o cadastro dos dois vendedores da HS.

alter table public.crm_vendedores add column if not exists anuncio_conjuntos text[] not null default '{}';

-- O anúncio de quem está logado: as campanhas dos conjuntos que levam ao WhatsApp dele (a ativa primeiro).
create or replace function public.crm_meu_anuncio()
returns table (campaign_id text, campanha text, conjunto text, ativo boolean)
language sql
stable
security definer
set search_path = ''
as $$
  with eu as (
    select v.anuncio_conjuntos, pc.client_id
      from public.crm_vendedores v
      join public.produto_membros m on m.id = v.membro_id
      join public.produto_contas pc on pc.id = v.conta_id
     where v.conta_id = public.crm_conta_atual()
       and m.user_id = auth.uid()
       and m.estado <> 'removido'
     limit 1
  ), pecas as (
    select c.campaign_id, c.adset_id, max(c.adset_name) as adset_name,
           bool_or(c.effective_status = 'ACTIVE') as ativo
      from public.ads_creatives c, eu
     where c.client_id = eu.client_id
       and c.adset_id = any(eu.anuncio_conjuntos)
     group by c.campaign_id, c.adset_id
  )
  select p.campaign_id, coalesce(ac.name, p.campaign_id), p.adset_name, bool_or(p.ativo)
    from pecas p
    left join public.ads_campaigns ac on ac.campaign_id = p.campaign_id
   where p.campaign_id is not null
   group by p.campaign_id, ac.name, p.adset_name
   order by bool_or(p.ativo) desc, p.campaign_id desc
   limit 10
$$;

revoke all on function public.crm_meu_anuncio() from public, anon;
grant execute on function public.crm_meu_anuncio() to authenticated;

-- A leitura da gestão de tráfego ganha "por_vendedor": gasto dos conjuntos de cada vendedor, os leads do
-- tráfego pago que são dele, vendas, custo por lead e por venda.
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
    select l.id, l.name, l.stage, l.created_at, l.owner_id,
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
  ), vendedores as (
    select m.nome, m.user_id, v.whatsapp, v.anuncio_conjuntos,
           (select round(coalesce(sum(d.spend), 0), 2) from public.ads_creative_daily d
             where d.client_id = _client and d.day between _de and _ate
               and d.adset_id = any(v.anuncio_conjuntos)) as gasto
      from public.crm_vendedores v
      join public.produto_membros m on m.id = v.membro_id
     where v.conta_id = _conta and m.estado <> 'removido' and cardinality(v.anuncio_conjuntos) > 0
  ), por_vendedor as (
    select vd.nome, vd.whatsapp, vd.gasto,
           count(l.id) as leads,
           count(l.id) filter (where l.stage = 'ganho') as ganhos,
           coalesce(sum(l.valor) filter (where l.stage = 'ganho'), 0) as valor_ganho
      from vendedores vd
      left join leads l on l.owner_id = vd.user_id and l.pago
     group by vd.nome, vd.whatsapp, vd.gasto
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
    'por_vendedor', coalesce((select jsonb_agg(to_jsonb(pv) || jsonb_build_object(
          'custo_por_lead', case when pv.leads > 0 and pv.gasto > 0 then round(pv.gasto / pv.leads, 2) end,
          'custo_por_venda', case when pv.ganhos > 0 and pv.gasto > 0 then round(pv.gasto / pv.ganhos, 2) end)
        order by pv.gasto desc, pv.nome) from por_vendedor pv), '[]'::jsonb),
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

-- HS Consórcios Piraquara: os conjuntos de cada vendedor (os nomes da campanha dizem de quem é) e o
-- WhatsApp Business que o conjunto WPP-DIRETO promove (lido na Meta em 30/11).
insert into public.crm_vendedores (membro_id, conta_id, whatsapp, anuncio_conjuntos)
select m.id, m.conta_id, x.whatsapp, x.conjuntos
  from (values
    ('bf7e0eac-c823-43c8-bb46-dd23f55a26d6'::uuid, '554196435296',
     array['120250460104070438', '120250438382000438', '120250438372930438', '120250452854150438']),
    ('1d833efc-bfbb-42f0-bb30-11d57120357a'::uuid, '554198068849',
     array['120250460116040438', '120250438386680438', '120250438377460438', '120250452855770438'])
  ) as x(membro, whatsapp, conjuntos)
  join public.produto_membros m on m.id = x.membro and m.conta_id = 'bd96e68d-e5a3-43f9-99b0-c03a366a3663'
on conflict (membro_id) do update
  set whatsapp = coalesce(public.crm_vendedores.whatsapp, excluded.whatsapp),
      anuncio_conjuntos = excluded.anuncio_conjuntos,
      atualizado_em = now();
