-- Preflight somente leitura (rodar antes da migration 20261216120000).
select
  to_regclass('public.tasks') is not null as tem_tasks,
  to_regprocedure('public.has_role(uuid, public.app_role)') is not null as tem_has_role,
  to_regclass('public.task_history') is null as task_history_livre,
  (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'tasks'
     and column_name in ('completed_at', 'archived_at')) as colunas_ja_existentes,
  (select count(*) from public.tasks where status in ('done', 'completed')) as concluidas_ficam_sem_data,
  (select count(*) from pg_trigger where tgrelid = 'public.tasks'::regclass and not tgisinternal) as triggers_atuais,
  (select string_agg(p.proname, ', ') from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname in ('archive_task', 'restore_task', 'tasks_guarda_arquivo')) as funcoes_ja_existentes,
  (select pg_get_userbyid(p.proowner) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = 'has_role' limit 1) as dono_das_funcoes;
-- Esperado: tem_tasks, tem_has_role e task_history_livre = true; colunas_ja_existentes = 0;
-- funcoes_ja_existentes = null; dono_das_funcoes diferente de authenticated/anon (a trava
-- tasks_guarda_arquivo libera a gravação quando o current_user é o dono das RPCs).
-- concluidas_ficam_sem_data: essas tarefas exibem "sem data registrada" (não há backfill do passado).
