-- Preflight somente leitura (rodar antes da migration 20261216121000_precisa_arquivo).
select
  to_regprocedure('public.has_role(uuid, public.app_role)') is not null as tem_has_role,
  to_regtype('public.app_role') is not null as tem_app_role,
  exists (select 1 from pg_enum e join pg_type t on t.oid = e.enumtypid
           where t.typname = 'app_role' and e.enumlabel = 'admin') as app_role_tem_admin,
  to_regclass('public.precisa_arquivo_eventos') is null as tabela_livre,
  (select string_agg(p.proname, ', ') from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in ('precisa_arquivar', 'precisa_restaurar', 'precisa_arquivados',
                         'precisa_arquivo_registrar', 'precisa_arquivo_imutavel')) as funcoes_ja_existentes,
  (select count(*) from public.user_roles where role = 'admin'::public.app_role) as admins;
-- Esperado: tem_has_role, tem_app_role, app_role_tem_admin e tabela_livre = true;
-- funcoes_ja_existentes = null; admins >= 1 (só admin lê, arquiva e restaura).
-- A migration é idempotente (if not exists / create or replace), mas uma tabela
-- já existente com outro formato deve ser investigada antes de aplicar.
