-- Acompanhar as vendas dos clientes no CRM (08/12/2026, pedido do dono).
--
-- "Como eu consigo ver os resultados dos clientes no CRM deles? Tem que ter uma opção de eu ver pelo
--  admin para acompanhar as vendas deles e o CRM."
--
-- produto_admin_monitor_conta (Produto > CRM > Visão geral > a empresa) passa a devolver:
--   meses:   os últimos 6 meses (leads novos, leads do anúncio, vendas, valor vendido, perdidos);
--   vendas:  as últimas 30 vendas (valor, vendedor, se veio do anúncio, dias até fechar), sem nome nem
--            contato do lead, como o resto do monitor;
--   pessoas: + valor vendido no mês e leads novos no mês de cada vendedor.

create or replace function public.produto_admin_monitor_conta(_conta uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  _mes timestamptz := date_trunc('month', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';
begin
  if not public.produto_dono() then
    raise exception 'Só a administração.' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'gerado_em', now(),
    'funil', (
      select coalesce(jsonb_agg(jsonb_build_object('etapa', f.stage, 'negocios', f.n, 'valor', f.v) order by f.n desc), '[]'::jsonb)
        from (select x.stage, count(*) as n, coalesce(sum(coalesce(x.monthly_value, 0) + coalesce(x.one_off_value, 0)), 0) as v
                from public.crm_leads x
               where x.conta_id = _conta and x.archived_at is null
                 and (x.stage not in ('ganho', 'perdido') or x.closed_at >= _mes)
               group by x.stage) f
    ),
    'pessoas', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', m.id, 'nome', m.nome, 'papel', m.papel, 'cargo', m.cargo, 'estado', m.estado,
               'ultimo_acesso', (select u.last_sign_in_at from auth.users u where u.id = m.user_id),
               'abertos', (select count(*) from public.crm_leads x where x.conta_id = _conta and x.owner_id = m.user_id and x.archived_at is null and x.stage not in ('ganho', 'perdido')),
               'ganhos_mes', (select count(*) from public.crm_leads x where x.conta_id = _conta and x.owner_id = m.user_id and x.stage = 'ganho' and x.closed_at >= _mes),
               'valor_ganho_mes', (select coalesce(sum(coalesce(x.monthly_value, 0) + coalesce(x.one_off_value, 0)), 0) from public.crm_leads x where x.conta_id = _conta and x.owner_id = m.user_id and x.stage = 'ganho' and x.closed_at >= _mes),
               'leads_mes', (select count(*) from public.crm_leads x where x.conta_id = _conta and x.owner_id = m.user_id and x.created_at >= _mes),
               'movimentos_7d', (select count(*) from public.crm_lead_events ev where ev.conta_id = _conta and ev.created_by = m.user_id and ev.created_at > now() - interval '7 days'),
               'tarefas_atrasadas', (select count(*) from public.crm_activities t where t.conta_id = _conta and t.owner_id = m.user_id and t.done_at is null and t.due_at < now()),
               'ultimo_movimento', (select max(ev.created_at) from public.crm_lead_events ev where ev.conta_id = _conta and ev.created_by = m.user_id)
             ) order by m.estado, m.nome), '[]'::jsonb)
        from public.produto_membros m where m.conta_id = _conta and m.estado <> 'removido'
    ),
    'meses', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'mes', to_char(s.inicio at time zone 'America/Sao_Paulo', 'YYYY-MM'),
               'leads', (select count(*) from public.crm_leads x where x.conta_id = _conta and x.created_at >= s.inicio and x.created_at < s.fim),
               'leads_anuncio', (select count(*) from public.crm_leads x where x.conta_id = _conta and x.created_at >= s.inicio and x.created_at < s.fim
                                   and public.crm_lead_trafego_pago(x.origin, x.ads_campaign_id, x.origem_clique)),
               'vendas', (select count(*) from public.crm_leads x where x.conta_id = _conta and x.stage = 'ganho' and x.closed_at >= s.inicio and x.closed_at < s.fim),
               'valor', (select coalesce(sum(coalesce(x.monthly_value, 0) + coalesce(x.one_off_value, 0)), 0) from public.crm_leads x where x.conta_id = _conta and x.stage = 'ganho' and x.closed_at >= s.inicio and x.closed_at < s.fim),
               'perdidos', (select count(*) from public.crm_leads x where x.conta_id = _conta and x.stage = 'perdido' and x.closed_at >= s.inicio and x.closed_at < s.fim)
             ) order by s.inicio desc), '[]'::jsonb)
        from (select (_mes - make_interval(months => k)) as inicio, (_mes - make_interval(months => k - 1)) as fim from generate_series(0, 5) k) s
    ),
    'vendas', (
      select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'quando', v.closed_at, 'valor', v.valor, 'quem', v.quem, 'anuncio', v.anuncio, 'dias', v.dias) order by v.closed_at desc), '[]'::jsonb)
        from (select x.id, x.closed_at, coalesce(x.monthly_value, 0) + coalesce(x.one_off_value, 0) as valor,
                     (select m.nome from public.produto_membros m where m.conta_id = _conta and m.user_id = x.owner_id limit 1) as quem,
                     public.crm_lead_trafego_pago(x.origin, x.ads_campaign_id, x.origem_clique) as anuncio,
                     greatest(0, extract(day from x.closed_at - x.created_at))::integer as dias
                from public.crm_leads x
               where x.conta_id = _conta and x.stage = 'ganho' and x.closed_at is not null
               order by x.closed_at desc limit 30) v
    ),
    'movimentos', (
      select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'quando', v.created_at, 'tipo', v.kind, 'de', v.from_stage, 'para', v.to_stage, 'quem', v.quem) order by v.created_at desc), '[]'::jsonb)
        from (select ev.id, ev.created_at, ev.kind, ev.from_stage, ev.to_stage,
                     (select m.nome from public.produto_membros m where m.conta_id = _conta and m.user_id = ev.created_by limit 1) as quem
                from public.crm_lead_events ev where ev.conta_id = _conta
               order by ev.created_at desc limit 40) v
    )
  );
end;
$$;

revoke all on function public.produto_admin_monitor_conta(uuid) from public, anon;
grant execute on function public.produto_admin_monitor_conta(uuid) to authenticated, service_role;
