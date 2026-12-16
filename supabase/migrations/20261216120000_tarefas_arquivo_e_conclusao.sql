-- Tarefas: arquivamento auditável e data real de conclusão (16/12/2026).
-- Incremental e aditivo: não altera status, prazos nem linhas existentes.
-- completed_at NÃO é preenchido para o passado (sem backfill): nasce nulo e só
-- é gravado pela próxima transição real para done/completed.
-- Preflight: docs/preview/2026-12-16-tarefas-preflight.sql
-- Reversão:  docs/preview/2026-12-16-tarefas-rollback.sql
--
-- Segurança:
-- * Motivo e autor do arquivamento ficam SÓ em task_history (leitura somente
--   admin). A linha de tasks é lida pelo portal do cliente, por isso ela guarda
--   apenas archived_at (o suficiente para filtrar), nunca o motivo nem quem fez.
-- * archived_at não pode ser gravado direto pela API (roles authenticated/anon):
--   só archive_task/restore_task (SECURITY DEFINER, exigem admin e motivo).
-- * completed_at é sempre decidido pelo banco; valor enviado pelo cliente é ignorado.

-- 1) Colunas novas, todas anuláveis.
alter table public.tasks add column if not exists completed_at timestamptz;
alter table public.tasks add column if not exists archived_at timestamptz;

create index if not exists tasks_archived_at_idx on public.tasks (archived_at) where archived_at is not null;
create index if not exists tasks_completed_at_idx on public.tasks (completed_at) where completed_at is not null;

-- 2) Histórico append-only (arquivar, restaurar, concluir, reabrir).
create table if not exists public.task_history (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null, -- sem FK: o histórico sobrevive a exclusões físicas legadas
  action text not null check (action in ('archive', 'restore', 'complete', 'reopen')),
  reason text,
  actor uuid,
  created_at timestamptz not null default now(),
  constraint task_history_reason_archive check (action not in ('archive', 'restore') or length(btrim(coalesce(reason, ''))) >= 3)
);
create index if not exists task_history_task_idx on public.task_history (task_id, created_at desc);

alter table public.task_history enable row level security;
-- Leitura somente admin (motivo e autor não vazam para equipe nem cliente).
drop policy if exists task_history_select_staff on public.task_history;
drop policy if exists task_history_select_admin on public.task_history;
create policy task_history_select_admin on public.task_history for select to authenticated
  using (coalesce(public.has_role((select auth.uid()), 'admin'::public.app_role), false));
-- Sem policy de insert/update/delete e sem privilégio de escrita: só as funções abaixo gravam.
revoke all on table public.task_history from public, anon;
revoke insert, update, delete, truncate, references, trigger on table public.task_history from authenticated;
grant select on table public.task_history to authenticated;

create or replace function public.task_history_imutavel() returns trigger
language plpgsql as $$
begin
  raise exception 'task_history é somente inserção';
end $$;
drop trigger if exists task_history_imutavel on public.task_history;
create trigger task_history_imutavel before update or delete on public.task_history
  for each row execute function public.task_history_imutavel();

-- 3) Conclusão real: gravada só na transição; reabertura limpa e registra.
create or replace function public.tasks_registrar_conclusao() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  feito_novo boolean := new.status in ('done', 'completed');
  feito_antigo boolean := old.status in ('done', 'completed');
begin
  if feito_novo and not feito_antigo then
    new.completed_at := now();
    insert into public.task_history (task_id, action, actor) values (new.id, 'complete', auth.uid());
  elsif feito_antigo and not feito_novo then
    new.completed_at := null;
    insert into public.task_history (task_id, action, actor) values (new.id, 'reopen', auth.uid());
  elsif feito_novo and feito_antigo then
    new.completed_at := old.completed_at; -- não reescreve a data real
  else
    new.completed_at := null;              -- tarefa aberta não tem conclusão
  end if;
  return new;
end $$;
drop trigger if exists tasks_registrar_conclusao on public.tasks;
create trigger tasks_registrar_conclusao before update of status, completed_at on public.tasks
  for each row execute function public.tasks_registrar_conclusao();

create or replace function public.tasks_conclusao_no_insert() returns trigger
language plpgsql as $$
begin
  new.completed_at := case when new.status in ('done', 'completed') then now() else null end;
  return new;
end $$;
drop trigger if exists tasks_conclusao_no_insert on public.tasks;
create trigger tasks_conclusao_no_insert before insert on public.tasks
  for each row execute function public.tasks_conclusao_no_insert();

-- 4) Trava: archived_at só muda pelas RPCs. SECURITY INVOKER de propósito: lê o
--    current_user de quem gravou. Pela API ele é authenticated/anon (bloqueado);
--    dentro de archive_task/restore_task é o dono da função (liberado).
create or replace function public.tasks_guarda_arquivo() returns trigger
language plpgsql as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' and new.archived_at is not null then
      raise exception 'arquivar só pela ação Arquivar (archive_task)' using errcode = '42501';
    elsif tg_op = 'UPDATE' and new.archived_at is distinct from old.archived_at then
      raise exception 'arquivar ou restaurar só pelas ações do painel (archive_task/restore_task)' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists tasks_guarda_arquivo on public.tasks;
create trigger tasks_guarda_arquivo before insert or update on public.tasks
  for each row execute function public.tasks_guarda_arquivo();

-- 5) Arquivar / restaurar: admin, motivo obrigatório, não mexe em status nem prazo.
create or replace function public.archive_task(_task_id uuid, _reason text)
returns public.tasks language plpgsql security definer set search_path = public as $$
declare _uid uuid := auth.uid(); _row public.tasks;
begin
  if not coalesce(public.has_role(_uid, 'admin'::public.app_role), false) then
    raise exception 'somente admin pode arquivar' using errcode = '42501';
  end if;
  if length(btrim(coalesce(_reason, ''))) < 3 then
    raise exception 'motivo obrigatório' using errcode = '22023';
  end if;
  update public.tasks set archived_at = now()
   where id = _task_id and archived_at is null and deleted_at is null
  returning * into _row;
  if _row.id is null then raise exception 'tarefa inexistente ou já arquivada' using errcode = 'P0002'; end if;
  insert into public.task_history (task_id, action, reason, actor) values (_task_id, 'archive', btrim(_reason), _uid);
  return _row;
end $$;

create or replace function public.restore_task(_task_id uuid, _reason text)
returns public.tasks language plpgsql security definer set search_path = public as $$
declare _uid uuid := auth.uid(); _row public.tasks;
begin
  if not coalesce(public.has_role(_uid, 'admin'::public.app_role), false) then
    raise exception 'somente admin pode restaurar' using errcode = '42501';
  end if;
  if length(btrim(coalesce(_reason, ''))) < 3 then
    raise exception 'motivo obrigatório' using errcode = '22023';
  end if;
  update public.tasks set archived_at = null
   where id = _task_id and archived_at is not null and deleted_at is null
  returning * into _row;
  if _row.id is null then raise exception 'tarefa não está arquivada' using errcode = 'P0002'; end if;
  insert into public.task_history (task_id, action, reason, actor) values (_task_id, 'restore', btrim(_reason), _uid);
  return _row;
end $$;

revoke all on function public.archive_task(uuid, text) from public, anon;
revoke all on function public.restore_task(uuid, text) from public, anon;
grant execute on function public.archive_task(uuid, text) to authenticated;
grant execute on function public.restore_task(uuid, text) to authenticated;
