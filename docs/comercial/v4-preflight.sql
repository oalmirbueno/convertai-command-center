-- Rascunho para revisão. Não faz parte das migrações automáticas.
-- Testar primeiro em banco descartável. Em produção requer revisão de locks, backup e autorização.
begin;
set local lock_timeout='2s';
set local statement_timeout='15s';
create unique index comercial_v4_identidade on public.commercial_leads
 ((qualificacao->>'rota_v4_empresa'),(qualificacao->>'rota_v4_necessidade'))
 where qualificacao ? 'rota_v4';
create function public.comercial_v4_preservar() returns trigger language plpgsql
set search_path = pg_catalog as $$
begin
 if tg_op='UPDATE' then
  if old.qualificacao->'rota_v4' is distinct from new.qualificacao->'rota_v4'
    or (old.qualificacao ? 'rota_v4' and
      (old.qualificacao->'rota_v4_empresa' is distinct from new.qualificacao->'rota_v4_empresa'
       or old.qualificacao->'rota_v4_necessidade' is distinct from new.qualificacao->'rota_v4_necessidade'
       or old.origin is distinct from new.origin))
  then raise exception 'Origem e identidade V4 preservadas'; end if;
 end if;
 if new.qualificacao ? 'rota_v4' and (
   coalesce(new.qualificacao->>'rota_v4','') not like 'rotas-v4/1|origem=%|rota=%|jornada=%|vigencia=%'
   or coalesce(length(btrim(new.company)),0)=0
   or coalesce(length(btrim(new.qualificacao->>'rota_v4_empresa')),0) not between 1 and 240
   or coalesce(length(btrim(new.qualificacao->>'rota_v4_necessidade')),0) not between 1 and 240
 ) then raise exception 'Identidade V4 incompleta'; end if;
 -- Inclui legados arquivados ou ausentes na listagem do painel. Não toca no cadastro antigo.
 if tg_op='INSERT' and new.qualificacao ? 'rota_v4' and exists (
  select 1 from public.commercial_leads l
  where not (l.qualificacao ? 'rota_v4') and l.company is not null
    and btrim(regexp_replace(regexp_replace(regexp_replace(
       translate(lower(l.company),'áàãâäéèêëíìîïóòõôöúùûüç','aaaaaeeeeiiiiooooouuuuc'),
       '[^a-z0-9]+',' ','g'),'\m(ltda|me|epp|eireli|s a|sa|mei|cia)\M',' ','g'),' +',' ','g'))
       = new.qualificacao->>'rota_v4_empresa'
 ) then raise exception 'Empresa com histórico anterior. Revisão interna necessária.'; end if;
 return new;
end $$;
create trigger comercial_v4_preservar before insert or update of qualificacao,origin on public.commercial_leads
 for each row execute function public.comercial_v4_preservar();
commit;
