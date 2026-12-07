-- CRM pelo plano: cliente ativo nunca tem o CRM pausado sozinho (07/12/2026, pedido do dono).
--
-- "O cliente já pagou ... estenda a renovação para o dia 15 de cada mês e não pare, só avise que está
--  atrasado e em quantos dias será pausado os serviços, mas isso enquanto estiver ativo não pode acontecer."
--
-- O que estava errado: o pagamento de um mês liberava só até o fim do mês do calendário + a tolerância.
-- A HS pagou o CRM de 11/2026 em 29/11 (vencimento 27/11) e foi suspensa em 07/12, com a cobrança de
-- 12/2026 ainda a vencer em 27/12.
--
-- Regra nova para a conta cobrada no plano:
--   * em dia (nenhuma cobrança do extra vencida e em aberto): ativa;
--   * cobrança vencida e em aberto: atrasada, atrasada_desde = o vencimento mais antigo em aberto,
--     acesso_ate = atrasada_desde + a tolerância (a data em que a pausa seria aplicada);
--   * cliente da Aceleriq ativo (profiles.plan_status = 'active') e extra vivo: o acesso NUNCA é cortado
--     automaticamente; a tela só avisa do atraso e da data da pausa;
--   * cliente inativo: passada a tolerância, suspensa (como antes);
--   * nunca pagou e nada vencido: espera o primeiro pagamento (como antes).

create or replace function public.produto_crm_recalcular(_conta uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  _c public.produto_contas;
  _e public.client_extras;
  _tol integer;
  _pago_ate timestamptz;
  _acesso timestamptz;
  _vencida date;
  _proxima date;
  _ativo boolean;
  _hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  _estado text;
begin
  select * into _c from public.produto_contas where id = _conta for update;
  if _c.id is null or _c.extra_id is null then
    return;
  end if;
  select * into _e from public.client_extras where id = _c.extra_id;
  select coalesce(g.tolerancia_dias, 5) into _tol from public.produto_config g where g.id;
  _tol := coalesce(_tol, 5);
  select max(((date_trunc('month', coalesce(b.competencia, b.due_date)::timestamp) + interval '1 month') at time zone 'America/Sao_Paulo'))
    into _pago_ate
    from public.billing b
   where b.extra_id = _c.extra_id and b.status = 'paid';
  _acesso := case when _pago_ate is null then null else _pago_ate + make_interval(days => _tol) end;

  if _e.id is null or _e.status = 'encerrado' then
    -- Saiu do plano: vale o que foi pago e a empresa pode passar a assinar no cartao.
    update public.produto_contas set
      cobranca_por = 'assinatura',
      estado = case when _acesso is not null and _acesso > now() then 'cancelada' else 'suspensa' end,
      acesso_ate = _acesso,
      atualizado_em = now()
    where id = _conta and cobranca_por = 'plano';
    return;
  end if;

  select coalesce(p.plan_status = 'active', false) into _ativo from public.profiles p where p.id = _c.client_id;
  _ativo := coalesce(_ativo, false);

  select min(b.due_date) into _vencida
    from public.billing b
   where b.extra_id = _c.extra_id and b.status not in ('paid', 'cancelled') and b.due_date < _hoje;
  select min(b.due_date) into _proxima
    from public.billing b
   where b.extra_id = _c.extra_id and b.status not in ('paid', 'cancelled') and b.due_date >= _hoje;

  if _vencida is not null then
    -- Atrasada: a pausa seria no vencimento + a tolerância; cliente ativo segue liberado mesmo assim.
    _acesso := ((_vencida + _tol)::timestamp + interval '1 day') at time zone 'America/Sao_Paulo';
    _estado := case when _ativo or _acesso > now() then 'atrasada' else 'suspensa' end;
  elsif _pago_ate is not null then
    -- Em dia: vale até o próximo vencimento (mais a tolerância), nunca menos do que o mês pago.
    if _proxima is not null then
      _acesso := greatest(_acesso, ((_proxima + _tol)::timestamp + interval '1 day') at time zone 'America/Sao_Paulo');
    end if;
    _estado := case when _ativo or _acesso > now() then 'ativa' else 'suspensa' end;
  else
    _estado := 'suspensa';
  end if;

  update public.produto_contas set
    cobranca_por = 'plano',
    estado = _estado,
    acesso_ate = _acesso,
    teste_ate = null,
    atrasada_desde = case when _vencida is null then null else (_vencida::timestamp at time zone 'America/Sao_Paulo') end,
    plano_id = coalesce(_e.produto_plano_id, plano_id),
    usuarios_contratados = greatest(coalesce(_e.quantidade, usuarios_contratados),
                                    (select count(*)::integer from public.produto_membros m where m.conta_id = _conta and m.estado <> 'removido'), 1),
    atualizado_em = now()
  where id = _conta;
end;
$$;

revoke all on function public.produto_crm_recalcular(uuid) from public, anon, authenticated;
grant execute on function public.produto_crm_recalcular(uuid) to service_role;

-- Liberação: conta pelo plano de cliente ativo, ativa ou atrasada, não é cortada pela data.
create or replace function public.produto_conta_liberada(_conta uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.produto_contas c, public.produto_config g
     where c.id = _conta
       and (
         (c.estado = 'cortesia' or (c.estado = 'ativa' and (c.cobranca_por <> 'plano' or (c.acesso_ate is not null and c.acesso_ate > now()))))
         or (c.cobranca_por = 'plano' and c.estado in ('ativa', 'atrasada')
             and exists (select 1 from public.profiles p where p.id = c.client_id and p.plan_status = 'active')
             and exists (select 1 from public.client_extras x where x.id = c.extra_id and x.status <> 'encerrado'))
         or (c.estado = 'teste' and c.teste_ate is not null and c.teste_ate > now())
         or (c.estado = 'atrasada' and coalesce(c.atrasada_desde, now()) + make_interval(days => g.tolerancia_dias) > now())
         or (c.estado = 'cancelada' and c.acesso_ate is not null and c.acesso_ate > now())
       )
  )
$$;
