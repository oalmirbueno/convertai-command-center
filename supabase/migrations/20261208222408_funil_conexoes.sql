-- INF-28 · Funil do Lab ligado ao CRM, ao Rafael e ao n8n. Parte do banco (DDL aditivo aprovado pelo Almir em 08/12/2026, 18h37–19h20:
-- "Pode criar o campo de produto no lead e o vínculo fluxo↔produto no banco." · "Qualificado é quem chegou em diagnóstico ou foi marcado como interessado.").
-- Só cria coisas novas: coluna nova (nula), tabela nova, funções novas. Nada de DROP, nada de mudar dado existente.
-- produto_slug = id do produto em funis-completos.json (o mesmo de lab_grupo_sementes.produto_id). Os slug_painel do arquivo
-- (trafego, sistemas, cdv...) são apelidos curtos e NÃO são aceitos aqui, para não haver dois códigos para o mesmo produto.

-- 1) Produto do lead no CRM comercial da casa.
alter table public.commercial_leads add column if not exists produto_slug text;

alter table public.commercial_leads add constraint commercial_leads_produto_slug_check check (
  produto_slug is null or produto_slug in (
    'trafego-pago', 'sitebolt', 'sistemas-web', 'automacao-sob-medida', 'sites-cinematograficos',
    'agentes-ia-expediente', 'google-meu-negocio', 'social-media', 'aplicativos', 'video-com-ia',
    'cliente-de-volta', 'email-profissional', 'crm', 'aceleriq-os', 'atrai', 'aceleriq-clinica',
    'ja-limpo', 'email-automatico-kiwify', 'aceleriq-de-bolso', 'gatum', 'modelo-funil-generico'
  )
);

create index if not exists commercial_leads_produto_slug_idx on public.commercial_leads (produto_slug) where produto_slug is not null;

comment on column public.commercial_leads.produto_slug is
  'INF-28: produto/funil do Lab a que o lead pertence (id em funis-completos.json = lab_grupo_sementes.produto_id). Nulo = sem produto.';

-- 2) Vínculo fluxo do n8n ↔ produto (N:N). Não mexe em automacao_fluxos nem no n8n.
create table if not exists public.automacao_fluxo_produtos (
  fluxo_id text not null references public.automacao_fluxos(id) on delete cascade,
  produto_slug text not null check (produto_slug in (
    'trafego-pago', 'sitebolt', 'sistemas-web', 'automacao-sob-medida', 'sites-cinematograficos',
    'agentes-ia-expediente', 'google-meu-negocio', 'social-media', 'aplicativos', 'video-com-ia',
    'cliente-de-volta', 'email-profissional', 'crm', 'aceleriq-os', 'atrai', 'aceleriq-clinica',
    'ja-limpo', 'email-automatico-kiwify', 'aceleriq-de-bolso', 'gatum', 'modelo-funil-generico'
  )),
  criado_em timestamptz not null default now(),
  criado_por uuid default auth.uid(),
  primary key (fluxo_id, produto_slug)
);
create index if not exists automacao_fluxo_produtos_produto_idx on public.automacao_fluxo_produtos (produto_slug);

alter table public.automacao_fluxo_produtos enable row level security;
revoke all on public.automacao_fluxo_produtos from public, anon, authenticated;
grant select, insert, update, delete on public.automacao_fluxo_produtos to authenticated;
grant all on public.automacao_fluxo_produtos to service_role;

-- Mesmo padrão de lab_grupos: a equipe lê, só admin grava.
create policy automacao_fluxo_produtos_equipe_le on public.automacao_fluxo_produtos for select to authenticated
  using (coalesce(public.is_staff((select auth.uid())), false) or public.has_role((select auth.uid()), 'admin'::public.app_role));
create policy automacao_fluxo_produtos_admin_escreve on public.automacao_fluxo_produtos for all to authenticated
  using (public.has_role((select auth.uid()), 'admin'::public.app_role))
  with check (public.has_role((select auth.uid()), 'admin'::public.app_role));

-- 3) Leitura das métricas do funil. SECURITY DEFINER para ler acq_n8n.eventos (julgamento do ACQ-07),
--    mas só devolve algo para admin/manager (mesma regra da RLS de commercial_leads) ou service_role.
create or replace function public.funil_metricas(p_produto_slug text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  _uid uuid := auth.uid();
  _res jsonb;
begin
  if coalesce(auth.role(), '') <> 'service_role'
     and not (coalesce(public.has_role(_uid, 'admin'::public.app_role), false)
              or coalesce(public.has_role(_uid, 'manager'::public.app_role), false)) then
    raise exception 'Somente admin ou manager vê as métricas do funil.' using errcode = '42501';
  end if;

  with base as (
    select l.id, l.stage,
           coalesce(l.monthly_value, 0) as mensal,
           coalesce(l.one_off_value, 0) as avulso,
           (array[l.stage] || array(
              select x from public.commercial_lead_events e, unnest(array[e.from_stage, e.to_stage]) x
               where e.lead_id = l.id and e.kind = 'stage' and x is not null)) as etapas,
           exists (
              select 1 from acq_n8n.eventos v
               where v.workflow_id = 'ACQ-07'
                 and v.payload->>'lead_id' = l.id::text
                 and v.payload->'julgamento'->>'intencao' = 'interessado') as interessado
      from public.commercial_leads l
     where l.archived_at is null
       and (p_produto_slug is null or l.produto_slug = p_produto_slug)
  ),
  m as (
    select b.*,
           (b.etapas && array['novo','contato','diagnostico','proposta','negociacao','ganho','perdido']) as alc_novo,
           (b.etapas && array['contato','diagnostico','proposta','negociacao','ganho']) as alc_contato,
           (b.etapas && array['diagnostico','proposta','negociacao','ganho']) as alc_diagnostico,
           (b.etapas && array['proposta','negociacao','ganho']) as alc_proposta,
           (b.etapas && array['negociacao','ganho']) as alc_negociacao,
           (b.etapas && array['ganho']) as alc_ganho
      from base b
  ),
  c as (
    select count(*) as total,
           count(*) filter (where stage = 'novo') as novo,
           count(*) filter (where stage = 'contato') as contato,
           count(*) filter (where stage = 'diagnostico') as diagnostico,
           count(*) filter (where stage = 'proposta') as proposta,
           count(*) filter (where stage = 'negociacao') as negociacao,
           count(*) filter (where stage = 'ganho') as ganho,
           count(*) filter (where stage = 'perdido') as perdido,
           count(*) filter (where alc_novo) as r_novo,
           count(*) filter (where alc_contato) as r_contato,
           count(*) filter (where alc_diagnostico) as r_diagnostico,
           count(*) filter (where alc_proposta) as r_proposta,
           count(*) filter (where alc_negociacao) as r_negociacao,
           count(*) filter (where alc_ganho) as r_ganho,
           count(*) filter (where stage = 'negociacao') as neg_leads,
           coalesce(sum(mensal) filter (where stage = 'negociacao'), 0) as neg_mensal,
           coalesce(sum(avulso) filter (where stage = 'negociacao'), 0) as neg_avulso,
           count(*) filter (where alc_diagnostico) as q_diag,
           count(*) filter (where interessado) as q_int,
           count(*) filter (where alc_diagnostico or interessado) as q_total
      from m
  )
  select jsonb_build_object(
    'produto_slug', p_produto_slug,
    'escopo', case when p_produto_slug is null then 'todos os leads (com e sem produto)' else 'leads com produto_slug = ' || p_produto_slug end,
    'gerado_em', now(),
    'leads_total', c.total,
    'leads_por_etapa_crm', jsonb_build_object(
        'novo', c.novo, 'contato', c.contato, 'diagnostico', c.diagnostico, 'proposta', c.proposta,
        'negociacao', c.negociacao, 'ganho', c.ganho, 'perdido', c.perdido),
    'mapa_etapas_funil', jsonb_build_object(
        'entrada',   jsonb_build_object('etapas_crm', jsonb_build_array('novo','contato'), 'leads', c.novo + c.contato),
        'principal', jsonb_build_object('etapas_crm', jsonb_build_array('diagnostico','proposta','negociacao'), 'leads', c.diagnostico + c.proposta + c.negociacao),
        'resultado', jsonb_build_object('ganho', c.ganho, 'perdido', c.perdido),
        'upsell',    jsonb_build_object('regra', 'clientes ganhos', 'leads', c.ganho),
        'downsell',  jsonb_build_object('regra', 'clientes ganhos', 'leads', c.ganho)),
    'alcancaram_etapa_crm', jsonb_build_object(
        'novo', c.r_novo, 'contato', c.r_contato, 'diagnostico', c.r_diagnostico, 'proposta', c.r_proposta,
        'negociacao', c.r_negociacao, 'ganho', c.r_ganho),
    'conversao_proxima_etapa', jsonb_build_array(
        jsonb_build_object('de', 'novo', 'para', 'contato', 'alcancaram_de', c.r_novo, 'alcancaram_para', c.r_contato,
                           'taxa', case when c.r_novo > 0 then round(c.r_contato::numeric / c.r_novo, 4) end),
        jsonb_build_object('de', 'contato', 'para', 'diagnostico', 'alcancaram_de', c.r_contato, 'alcancaram_para', c.r_diagnostico,
                           'taxa', case when c.r_contato > 0 then round(c.r_diagnostico::numeric / c.r_contato, 4) end),
        jsonb_build_object('de', 'diagnostico', 'para', 'proposta', 'alcancaram_de', c.r_diagnostico, 'alcancaram_para', c.r_proposta,
                           'taxa', case when c.r_diagnostico > 0 then round(c.r_proposta::numeric / c.r_diagnostico, 4) end),
        jsonb_build_object('de', 'proposta', 'para', 'negociacao', 'alcancaram_de', c.r_proposta, 'alcancaram_para', c.r_negociacao,
                           'taxa', case when c.r_proposta > 0 then round(c.r_negociacao::numeric / c.r_proposta, 4) end),
        jsonb_build_object('de', 'negociacao', 'para', 'ganho', 'alcancaram_de', c.r_negociacao, 'alcancaram_para', c.r_ganho,
                           'taxa', case when c.r_negociacao > 0 then round(c.r_ganho::numeric / c.r_negociacao, 4) end)),
    'valor_em_negociacao', jsonb_build_object('leads', c.neg_leads, 'mensal', c.neg_mensal, 'avulso', c.neg_avulso),
    'qualificados', jsonb_build_object(
        'regra', 'chegou em diagnóstico (etapa atual ou histórico em commercial_lead_events: diagnóstico, proposta, negociação ou ganho) ou julgamento do ACQ-07 com intencao = interessado',
        'total', c.q_total, 'por_diagnostico', c.q_diag, 'por_interessado_acq07', c.q_int),
    'fluxos_n8n', coalesce((
        select jsonb_agg(jsonb_build_object('fluxo_id', f.id, 'nome', f.nome, 'grupo', f.grupo, 'ativo', f.ativo,
                                            'ultima_execucao', f.ultima_execucao, 'erros_24h', f.erros_24h, 'total_24h', f.total_24h)
                         order by f.nome)
          from public.automacao_fluxo_produtos fp
          join public.automacao_fluxos f on f.id = fp.fluxo_id
         where p_produto_slug is not null and fp.produto_slug = p_produto_slug), '[]'::jsonb)
  ) into _res
  from c;

  return _res;
end;
$$;

revoke all on function public.funil_metricas(text) from public, anon;
grant execute on function public.funil_metricas(text) to authenticated, service_role;

comment on function public.funil_metricas(text) is
  'INF-28: métricas só leitura do funil por produto (leads por etapa do CRM, mapa entrada/principal/resultado/upsell/downsell, conversão, valor em negociação, qualificados, fluxos n8n ligados). Só admin/manager/service_role.';

notify pgrst, 'reload schema';
