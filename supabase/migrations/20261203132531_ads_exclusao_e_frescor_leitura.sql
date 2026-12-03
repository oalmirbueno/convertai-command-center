-- 03/12/2026: (A) exclusão auditável e reversível de uma campanha na LEITURA e (B) uma única fonte que
-- diz se a campanha está ativa com leitura confirmada.
--
-- Aditiva: uma tabela de regras, cinco views e quatro funções de leitura que passam a ler as views (mesma
-- assinatura e mesmo retorno; cada campanha do boletim ganha dois campos). Nenhuma linha de anúncio é alterada. As tabelas
-- de origem continuam completas para auditoria, e o coletor não muda.
--
-- Esta migration só cria a capacidade: nenhuma regra real entra aqui. Ligar e desligar é operação interna do
-- dono do banco. Para desfazer uma regra basta ativa = false: volta só aquela campanha e nada é apagado.

-- ───────────── 1) A regra: cliente + conta + campanha ─────────────
-- Sem chave estrangeira de propósito: apagar um cliente ou uma conta não pode apagar o registro da decisão,
-- e um banco vazio (CI) aceita a regra.
create table if not exists public.ads_regras_de_leitura (
  client_id uuid not null,
  external_account_id uuid not null,
  campaign_id text not null,
  ativa boolean not null default true,
  motivo text not null,
  decidido_por text not null,
  criada_em timestamptz not null default now(),
  alterada_em timestamptz not null default now(),
  alterada_por text not null default current_user,
  primary key (client_id, external_account_id, campaign_id)
);

comment on table public.ads_regras_de_leitura is
  'Campanhas que as leituras ignoram (ativa = true). Não apaga nem reatribui dado: a linha original fica na tabela de origem.';

create or replace function public.ads_regra_de_leitura_carimbo()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.alterada_em := now();
  new.alterada_por := current_user;
  return new;
end;
$$;

revoke all on function public.ads_regra_de_leitura_carimbo() from public, anon, authenticated;

create or replace trigger ads_regra_de_leitura_carimbo
  before update on public.ads_regras_de_leitura
  for each row execute function public.ads_regra_de_leitura_carimbo();

alter table public.ads_regras_de_leitura enable row level security;

-- O MESMO recorte das tabelas de anúncios. Precisa ser igual: quem enxerga a campanha tem de enxergar a
-- regra, senão a campanha excluída apareceria para essa pessoa. Admin entra por is_staff + can_access_client.
create policy ads_regras_de_leitura_staff_read on public.ads_regras_de_leitura
  for select to authenticated
  using (public.is_staff(auth.uid()) and public.can_access_client(client_id));

create policy ads_regras_de_leitura_client_read on public.ads_regras_de_leitura
  for select to authenticated
  using (client_id = auth.uid());

-- Só leitura, inclusive para o servidor. Ligar e desligar regra é do dono do banco.
revoke all on public.ads_regras_de_leitura from public, anon, authenticated, service_role;
grant select on public.ads_regras_de_leitura to service_role;
-- As views rodam com a permissão de quem lê e só precisam destas colunas. O motivo e quem decidiu são internos.
grant select (client_id, external_account_id, campaign_id, ativa)
  on public.ads_regras_de_leitura to authenticated;

-- ───────────── 2) A leitura de cada conta de anúncio ─────────────
-- 'valida' exige conta ligada, sem erro registrado e última coleta com até 40 minutos (40 exatos valem).
-- Data ausente ou no futuro nunca confirma. O texto do erro não sai daqui.
create or replace view public.ads_contas_leitura
with (security_invoker = true) as
select
  a.id as external_account_id,
  a.client_id,
  a.external_id,
  a.display_name,
  a.status as vinculo,
  case
    when a.status is distinct from 'active' then 'coleta_desligada'
    when nullif(btrim(coalesce(s.erro, '')), '') is not null then 'leitura_recusada'
    when s.coletado_em is null or s.coletado_em > now() then 'sem_coleta'
    when s.coletado_em < now() - interval '40 minutes' then 'atrasada'
    else 'valida'
  end as estado,
  case when s.coletado_em <= now() then s.coletado_em end as ultima_coleta_em,
  s.tentado_em as ultima_tentativa_em
from public.external_accounts a
-- A ficha só vale para o mesmo par conta + cliente.
left join public.ads_account_snapshot s
  on s.external_account_id = a.id and s.client_id = a.client_id
where a.platform = 'meta_ads';

-- ───────────── 3) As quatro leituras de anúncio, já sem as campanhas excluídas ─────────────
-- Mesmas colunas das tabelas (select *). As colunas novas vêm no fim.
create or replace view public.ads_campaigns_leitura
with (security_invoker = true) as
select
  c.*,
  coalesce(ct.estado, 'sem_coleta') as leitura_estado,
  ct.ultima_coleta_em as leitura_ultima_em,
  -- A conta foi lida agora há pouco E o status desta campanha também.
  coalesce(ct.estado = 'valida' and c.updated_at <= now() and c.updated_at >= now() - interval '40 minutes', false)
    as leitura_confirmada,
  coalesce(
    ct.estado = 'valida' and c.updated_at <= now() and c.updated_at >= now() - interval '40 minutes'
    and upper(c.effective_status) = 'ACTIVE'
    and (c.stop_time is null or c.stop_time > now()),
    false
  ) as ativa_confirmada
from public.ads_campaigns c
left join public.ads_contas_leitura ct
  on ct.external_account_id = c.external_account_id and ct.client_id = c.client_id
where not exists (
  select 1 from public.ads_regras_de_leitura r
   where r.ativa
     and r.client_id = c.client_id
     and r.external_account_id = c.external_account_id
     and r.campaign_id = c.campaign_id
);

create or replace view public.ads_campaign_daily_leitura
with (security_invoker = true) as
select d.*
from public.ads_campaign_daily d
where not exists (
  select 1 from public.ads_regras_de_leitura r
   where r.ativa
     and r.client_id = d.client_id
     and r.external_account_id = d.external_account_id
     and r.campaign_id = d.campaign_id
);

create or replace view public.ads_creatives_leitura
with (security_invoker = true) as
select c.*
from public.ads_creatives c
where not exists (
  select 1 from public.ads_regras_de_leitura r
   where r.ativa
     and r.client_id = c.client_id
     and r.external_account_id = c.external_account_id
     and r.campaign_id = c.campaign_id
);

-- O dia do anúncio pode vir sem campaign_id: aí vale a campanha da ficha do mesmo anúncio, na mesma conta.
create or replace view public.ads_creative_daily_leitura
with (security_invoker = true) as
select d.*
from public.ads_creative_daily d
where not exists (
  select 1 from public.ads_regras_de_leitura r
   where r.ativa
     and r.client_id = d.client_id
     and r.external_account_id = d.external_account_id
     and (
       r.campaign_id = d.campaign_id
       or (d.campaign_id is null and exists (
         select 1 from public.ads_creatives f
          where f.client_id = d.client_id
            and f.external_account_id = d.external_account_id
            and f.ad_id = d.ad_id
            and f.campaign_id = r.campaign_id
       ))
     )
);

-- As views de criativos rodam com a permissão de quem lê, então o SELECT nas duas tabelas precisa estar declarado.
-- Só leitura. As linhas continuam limitadas pelas políticas por cliente (RLS) que já existem.
grant select on public.ads_creatives, public.ads_creative_daily to authenticated, service_role;

revoke all on public.ads_contas_leitura, public.ads_campaigns_leitura, public.ads_campaign_daily_leitura,
  public.ads_creatives_leitura, public.ads_creative_daily_leitura
  from public, anon, authenticated, service_role;
grant select on public.ads_contas_leitura, public.ads_campaigns_leitura, public.ads_campaign_daily_leitura,
  public.ads_creatives_leitura, public.ads_creative_daily_leitura
  to authenticated, service_role;

-- ───────────── 4) O CRM do tráfego pago passa a ler as views ─────────────
-- Mesmas assinaturas, permissões e colunas de 20261130122648 e 20261130130510. O que muda está dito em cada uma.

-- Lê a view. Só a campanha confirmada sai como ACTIVE ("no ar"); as outras situações não mudam.
create or replace function public.crm_campanhas_de_anuncio()
returns table (campaign_id text, nome text, situacao text)
language sql
stable
security definer
set search_path = ''
as $$
  select c.campaign_id, c.name,
         case when upper(c.effective_status) = 'ACTIVE' and not c.ativa_confirmada then null else c.effective_status end
    from public.ads_campaigns_leitura c
    join public.produto_contas pc on pc.client_id = c.client_id
   where pc.id = public.crm_conta_atual()
     and c.campaign_id is not null
   order by c.ativa_confirmada desc, c.updated_at desc nulls last
   limit 100
$$;

revoke all on function public.crm_campanhas_de_anuncio() from public, anon;
grant execute on function public.crm_campanhas_de_anuncio() to authenticated;

-- Nome e situação vêm da mesma campanha, na mesma conta e no mesmo cliente da peça. Ativo = a peça está ACTIVE
-- e a campanha dela está confirmada.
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
    select c.client_id, c.external_account_id, c.campaign_id, c.adset_id, max(c.adset_name) as adset_name,
           bool_or(c.effective_status = 'ACTIVE') as ativo
      from public.ads_creatives_leitura c, eu
     where c.client_id = eu.client_id
       and c.adset_id = any(eu.anuncio_conjuntos)
     group by c.client_id, c.external_account_id, c.campaign_id, c.adset_id
  )
  select p.campaign_id, coalesce(ac.name, p.campaign_id), p.adset_name,
         bool_or(coalesce(p.ativo, false) and coalesce(ac.ativa_confirmada, false))
    from pecas p
    left join public.ads_campaigns_leitura ac
      on ac.client_id = p.client_id
     and ac.external_account_id = p.external_account_id
     and ac.campaign_id = p.campaign_id
   where p.campaign_id is not null
   group by p.campaign_id, ac.name, p.adset_name
   order by bool_or(coalesce(p.ativo, false) and coalesce(ac.ativa_confirmada, false)) desc, p.campaign_id desc
   limit 10
$$;

revoke all on function public.crm_meu_anuncio() from public, anon;
grant execute on function public.crm_meu_anuncio() to authenticated;

-- Pessoa da equipe só lê cliente que atende (admin atende todos). O servidor segue igual. O gasto sai das views;
-- leads e vendas não mudam. O nome da campanha só é buscado no próprio cliente.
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
          or (public.can_access_client(_client)
              and (public.has_role(auth.uid(), 'admin') or public.has_role(auth.uid(), 'manager')
                   or public.has_role(auth.uid(), 'traffic')))) then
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
      from public.ads_campaign_daily_leitura d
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
                    (select ac.name from public.ads_campaigns_leitura ac
                      where ac.client_id = _client and ac.campaign_id = nullif(pl.cid, '') limit 1),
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
           (select round(coalesce(sum(d.spend), 0), 2) from public.ads_creative_daily_leitura d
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

-- ───────────── 5) Os fatos do boletim mínimo ─────────────
-- Igual a 20261027090200, com três diferenças: lê as views, "ativa" é a confirmada e o dia casa também pela conta.
create or replace function public.ads_boletim_minimo_fatos()
returns jsonb
language sql
stable
security definer
set search_path to ''
as $$
-- [fatos]
with h as (
  select (now() at time zone 'America/Sao_Paulo')::date as dia
),
clientes as (
  select p.id, coalesce(nullif(btrim(p.company_name), ''), nullif(btrim(p.full_name), ''), 'Cliente') as nome
    from public.profiles p
   where p.deleted_at is null and p.plan_status = 'active'
),
camps as (
  select c.client_id, cl.nome as cliente, c.external_account_id, c.campaign_id, c.name, c.effective_status, c.objective,
         c.start_time, c.stop_time, c.ativa_confirmada, c.leitura_confirmada
    from public.ads_campaigns_leitura c
    join clientes cl on cl.id = c.client_id
   where (c.leitura_confirmada and c.effective_status = 'ACTIVE')
      or exists (select 1 from public.ads_campaign_daily_leitura d
                  where d.client_id = c.client_id and d.external_account_id = c.external_account_id
                    and d.campaign_id = c.campaign_id
                    and d.day >= (select h.dia from h) - 30 and d.spend > 0)
)
select jsonb_build_object(
  'hoje', (select h.dia from h),
  'boletins_hoje', coalesce((
    select jsonb_agg(jsonb_build_object('periodo', b.periodo, 'criado_em', b.criado_em, 'principal', b.principal,
                                        'operator_slug', b.operator_slug) order by b.criado_em)
      from public.ads_boletins b where b.dia = (select h.dia from h)), '[]'::jsonb),
  'campanhas', coalesce((
    select jsonb_agg(jsonb_build_object(
             'client_id', x.client_id, 'cliente', x.cliente, 'external_account_id', x.external_account_id,
             'campaign_id', x.campaign_id, 'nome', left(coalesce(x.name, x.campaign_id), 160),
             'effective_status', x.effective_status, 'objective', x.objective,
             'start_time', x.start_time, 'stop_time', x.stop_time,
             'leitura_confirmada', x.leitura_confirmada, 'ativa_confirmada', x.ativa_confirmada,
             'dias', coalesce((
               select jsonb_agg(jsonb_build_object('day', d.day, 'spend', d.spend, 'actions', d.actions) order by d.day)
                 from public.ads_campaign_daily_leitura d
                where d.client_id = x.client_id and d.external_account_id = x.external_account_id
                  and d.campaign_id = x.campaign_id
                  and d.day >= (select h.dia from h) - 30), '[]'::jsonb)
           ) order by x.cliente, x.name)
      from camps x), '[]'::jsonb),
  'contas', coalesce((
    select jsonb_agg(jsonb_build_object(
             'client_id', s.client_id, 'cliente', cl.nome, 'external_account_id', s.external_account_id,
             'saldo_disponivel', s.saldo_disponivel, 'is_prepay_account', s.is_prepay_account))
      from public.ads_account_snapshot s
      join clientes cl on cl.id = s.client_id
     where exists (select 1 from camps x where x.client_id = s.client_id)), '[]'::jsonb)
)
-- [/fatos]
$$;
revoke all on function public.ads_boletim_minimo_fatos() from public, anon, authenticated;
grant execute on function public.ads_boletim_minimo_fatos() to service_role;

-- Conferência logo depois de aplicar (todas true), só leitura. Sem regra, a view tem as mesmas linhas da tabela:
-- select not exists (select 1 from public.ads_regras_de_leitura),
--   (select count(*) from public.ads_campaigns_leitura) = (select count(*) from public.ads_campaigns),
--   (select count(*) from public.ads_campaign_daily_leitura) = (select count(*) from public.ads_campaign_daily);
