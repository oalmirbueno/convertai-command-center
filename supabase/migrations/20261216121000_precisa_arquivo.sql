-- Precisa de você: arquivamento auditável por ocorrência (16/12/2026).
-- Incremental e aditivo: cria UMA tabela append-only e três RPCs. Não toca em
-- operator_approvals, operator_task_links, ads_rotina_acoes, pedidos_de_acesso,
-- arquivos, tarefas nem em resumo_do_dia. Arquivar NÃO resolve, NÃO aprova e
-- NÃO muda status de nada: só tira a ocorrência das listas "Precisa de você"
-- (tela Hoje e caixa da Esteira) para quem é admin.
-- Preflight: docs/preview/2026-12-16-precisa-arquivo-preflight.sql
-- Reversão:  docs/preview/2026-12-16-precisa-arquivo-rollback.sql
--
-- Identidade: (lista, chave). A chave é montada no painel por ocorrência
-- (src/lib/precisaArquivo.ts): um pedido novo nasce com chave nova e aparece;
-- pedido sem chave estável nunca é arquivável. Cada lista arquiva de forma
-- independente ('hoje' e 'esteira').
--
-- Estado = último evento da (lista, chave): 'archive' esconde, 'restore' devolve.
-- Data sempre do servidor (now()); autor sempre auth.uid(); motivo obrigatório.
-- Leitura e escrita somente admin; a trilha não aceita update, delete nem truncate.

-- 1) Trilha append-only.
create table if not exists public.precisa_arquivo_eventos (
  seq bigint generated always as identity primary key,
  lista text not null check (lista in ('hoje', 'esteira')),
  chave text not null check (length(chave) between 3 and 300 and chave ~ '^[a-z_]+:[A-Za-z0-9:@._-]+$'),
  acao text not null check (acao in ('archive', 'restore')),
  reason text not null check (length(btrim(reason)) between 3 and 500),
  actor uuid not null,
  created_at timestamptz not null default now()
);
create index if not exists precisa_arquivo_eventos_chave_idx
  on public.precisa_arquivo_eventos (lista, chave, seq desc);

alter table public.precisa_arquivo_eventos enable row level security;
drop policy if exists precisa_arquivo_eventos_select_admin on public.precisa_arquivo_eventos;
create policy precisa_arquivo_eventos_select_admin on public.precisa_arquivo_eventos for select to authenticated
  using (coalesce(public.has_role((select auth.uid()), 'admin'::public.app_role), false));
-- Sem policy nem privilégio de escrita: só as RPCs abaixo gravam.
revoke all on table public.precisa_arquivo_eventos from public, anon;
revoke insert, update, delete, truncate, references, trigger on table public.precisa_arquivo_eventos from authenticated;
grant select on table public.precisa_arquivo_eventos to authenticated;

create or replace function public.precisa_arquivo_imutavel() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'precisa_arquivo_eventos é somente inserção' using errcode = '42501';
end $$;
drop trigger if exists precisa_arquivo_imutavel on public.precisa_arquivo_eventos;
create trigger precisa_arquivo_imutavel before update or delete on public.precisa_arquivo_eventos
  for each row execute function public.precisa_arquivo_imutavel();
drop trigger if exists precisa_arquivo_imutavel_truncate on public.precisa_arquivo_eventos;
create trigger precisa_arquivo_imutavel_truncate before truncate on public.precisa_arquivo_eventos
  for each statement execute function public.precisa_arquivo_imutavel();

-- 2) Gravação única (arquivar ou restaurar), com trava por ocorrência.
create or replace function public.precisa_arquivo_registrar(_lista text, _chave text, _acao text, _reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  _uid uuid := auth.uid();
  _ultima text;
  _ev public.precisa_arquivo_eventos;
begin
  if _uid is null or not coalesce(public.has_role(_uid, 'admin'::public.app_role), false) then
    raise exception 'somente admin pode arquivar ou restaurar' using errcode = '42501';
  end if;
  if _acao not in ('archive', 'restore') then
    raise exception 'ação inválida' using errcode = '22023';
  end if;
  if _lista is null or _lista not in ('hoje', 'esteira') then
    raise exception 'lista inválida' using errcode = '22023';
  end if;
  if _chave is null or length(_chave) not between 3 and 300 or _chave !~ '^[a-z_]+:[A-Za-z0-9:@._-]+$' then
    raise exception 'chave inválida' using errcode = '22023';
  end if;
  if length(btrim(coalesce(_reason, ''))) < 3 then
    raise exception 'motivo obrigatório' using errcode = '22023';
  end if;
  if length(btrim(_reason)) > 500 then
    raise exception 'motivo longo demais (máximo 500)' using errcode = '22023';
  end if;

  -- Dois cliques ou duas abas: só um evento passa por vez para a mesma ocorrência.
  perform pg_advisory_xact_lock(hashtext('precisa_arquivo:' || _lista || ':' || _chave));

  select e.acao into _ultima
    from public.precisa_arquivo_eventos e
   where e.lista = _lista and e.chave = _chave
   order by e.seq desc
   limit 1;

  if _acao = 'archive' and _ultima = 'archive' then
    raise exception 'item já arquivado' using errcode = 'P0002';
  end if;
  if _acao = 'restore' and _ultima is distinct from 'archive' then
    raise exception 'item não está arquivado' using errcode = 'P0002';
  end if;

  insert into public.precisa_arquivo_eventos (lista, chave, acao, reason, actor)
  values (_lista, _chave, _acao, btrim(_reason), _uid)
  returning * into _ev;

  return jsonb_build_object('lista', _ev.lista, 'chave', _ev.chave, 'acao', _ev.acao, 'em', _ev.created_at);
end $$;

create or replace function public.precisa_arquivar(_lista text, _chave text, _reason text)
returns jsonb language sql security definer set search_path = '' as $$
  select public.precisa_arquivo_registrar(_lista, _chave, 'archive', _reason)
$$;

create or replace function public.precisa_restaurar(_lista text, _chave text, _reason text)
returns jsonb language sql security definer set search_path = '' as $$
  select public.precisa_arquivo_registrar(_lista, _chave, 'restore', _reason)
$$;

-- 3) Leitura: as ocorrências arquivadas agora (último evento = archive) da lista.
create or replace function public.precisa_arquivados(_lista text)
returns table (chave text, archived_at timestamptz, reason text, actor uuid)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not coalesce(public.has_role(auth.uid(), 'admin'::public.app_role), false) then
    raise exception 'somente admin' using errcode = '42501';
  end if;
  return query
    select u.chave, u.created_at, u.reason, u.actor
      from (
        select distinct on (e.chave) e.chave, e.acao, e.created_at, e.reason, e.actor
          from public.precisa_arquivo_eventos e
         where e.lista = _lista
         order by e.chave, e.seq desc
      ) u
     where u.acao = 'archive';
end $$;

revoke all on function public.precisa_arquivo_imutavel() from public, anon, authenticated;
revoke all on function public.precisa_arquivo_registrar(text, text, text, text) from public, anon, authenticated;
revoke all on function public.precisa_arquivar(text, text, text) from public, anon;
revoke all on function public.precisa_restaurar(text, text, text) from public, anon;
revoke all on function public.precisa_arquivados(text) from public, anon;
grant execute on function public.precisa_arquivar(text, text, text) to authenticated;
grant execute on function public.precisa_restaurar(text, text, text) to authenticated;
grant execute on function public.precisa_arquivados(text) to authenticated;
