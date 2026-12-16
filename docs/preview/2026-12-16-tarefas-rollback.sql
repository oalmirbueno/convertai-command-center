-- Reversão lógica da migration 20261216120000 SEM perder dados.
-- Desliga o comportamento (triggers e RPCs); mantém colunas e task_history como registro.
-- O painel detecta a ausência das RPCs/colunas e esconde as ações de arquivo sem quebrar.
-- Tarefas arquivadas continuam com archived_at preenchido (seguem fora das listas
-- operacionais). Para devolvê-las, só com autorização explícita:
--   update public.tasks set archived_at = null where archived_at is not null;
begin;
drop trigger if exists tasks_guarda_arquivo on public.tasks;
drop trigger if exists tasks_registrar_conclusao on public.tasks;
drop trigger if exists tasks_conclusao_no_insert on public.tasks;
drop function if exists public.tasks_guarda_arquivo();
drop function if exists public.tasks_registrar_conclusao();
drop function if exists public.tasks_conclusao_no_insert();
drop function if exists public.archive_task(uuid, text);
drop function if exists public.restore_task(uuid, text);
commit;
-- Remoção física (só com autorização explícita e após exportar task_history e as 2 colunas):
-- drop table public.task_history;
-- alter table public.tasks drop column completed_at, drop column archived_at;
