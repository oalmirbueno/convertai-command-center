-- 03/12/2026 (dono): o grupo do cliente recebia a lista inteira de pendentes a cada peça nova, e a versão nova
-- de peça já aprovada chegava como se fosse outra peça.
--   1) o aviso de peça nova lista só as peças novas; as antigas ficam no lembrete diário (48 h ou mais);
--   2) versão nova de peça aprovada sai com "(ajuste da peça já aprovada)";
--   3) o lembrete diário deixa de ser pulado no dia em que houve aviso de peça nova: só espera 30 minutos.
-- Nenhuma tabela muda. Rollback: recriar as três funções a partir de 20261113150000 e 20261112130000.

create or replace function app_private.peca_base_do_nome(_nome text)
returns text
language sql
immutable
set search_path = ''
as $$
  select lower(btrim(regexp_replace(
           regexp_replace(regexp_replace(coalesce(_nome, ''), '\.(png|jpe?g|webp|pdf|mp4)$', '', 'i'),
                          '[-_ ]v[0-9]+[a-z0-9]*([-_ ][0-9]+)?$', '', 'i'),
           '\s*\(v[0-9][^)]*\)\s*$', '', 'i')))
$$;
revoke all on function app_private.peca_base_do_nome(text) from public, anon, authenticated;

-- Ajuste = já existe, antes dela e do mesmo cliente, uma peça aprovada que é a mesma: revisão ligada, mesmo
-- arquivo principal, mesmo nome sem o "v2" (só quando o nome novo traz a versão) ou mesmo título de post sem o "(v2)".
create or replace function app_private.peca_e_ajuste_de_aprovada(_file_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.files n
      join public.files a on a.client_id = n.client_id and a.id <> n.id and a.parent_file_id is null
                         and a.approval_status = 'approved' and a.created_at < n.created_at
                         and a.created_at > n.created_at - interval '90 days'
     where n.id = _file_id
       and (a.id = n.revision_of_file_id
            or (n.sha256 is not null and a.sha256 = n.sha256)
            or (n.file_name ~* '[-_ ]v[0-9]+[a-z0-9]*([-_ ][0-9]+)?(\.[a-z0-9]+)?$'
                and length(app_private.peca_base_do_nome(n.file_name)) >= 8
                and app_private.peca_base_do_nome(a.file_name) = app_private.peca_base_do_nome(n.file_name))
            or exists (select 1
                         from public.editorial_posts pn
                         join public.editorial_posts pa on pa.client_id = pn.client_id and pa.id <> pn.id
                        where pn.primary_file_id = n.id and pa.primary_file_id = a.id
                          and pn.title ~* '\(v[0-9][^)]*\)\s*$'
                          and app_private.peca_base_do_nome(pn.title) = app_private.peca_base_do_nome(pa.title))))
$$;
revoke all on function app_private.peca_e_ajuste_de_aprovada(uuid) from public, anon, authenticated;

do $$
declare
  d text;
  n text;
  titulo constant text := $t$'titulo', pend.titulo,$t$;
  titulo_novo constant text := $t$'titulo', pend.titulo || CASE WHEN app_private.peca_e_ajuste_de_aprovada(pend.id) THEN ' (ajuste da peça já aprovada)' ELSE '' END,$t$;
begin
  -- 1) aviso de peça nova: só as novas
  d := pg_get_functiondef('app_private.aprovacao_novas_candidatos'::regproc);
  if position(titulo in d) = 0 or position('ORDER BY pend.nova DESC, pend.desde DESC)' in d) = 0
     or position('HAVING bool_or(pend.nova)' in d) = 0 then
    raise exception 'aprovacao_novas_candidatos mudou: confira antes';
  end if;
  n := replace(d, titulo, titulo_novo);
  n := replace(n, 'ORDER BY pend.nova DESC, pend.desde DESC)', 'ORDER BY pend.desde DESC) FILTER (WHERE pend.nova)');
  execute n;

  -- 2) lembrete diário: mesma marca de ajuste
  d := pg_get_functiondef('app_private.lembrete_candidatos'::regproc);
  if position(titulo in d) = 0 then raise exception 'lembrete_candidatos mudou: confira antes'; end if;
  execute replace(d, titulo, titulo_novo);

  -- 3) lembrete diário não some no dia de peça nova
  d := pg_get_functiondef('public.mensagens_automaticas_tick'::regproc);
  if position($t$AND m.dia = _hoje
                               AND (m.executed_at IS NOT NULL OR (m.status = 'aprovado' AND m.valid_until > now()))$t$ in d) = 0 then
    raise exception 'mensagens_automaticas_tick mudou: confira antes';
  end if;
  execute replace(d, $t$AND m.dia = _hoje
                               AND (m.executed_at IS NOT NULL OR (m.status = 'aprovado' AND m.valid_until > now()))$t$,
    $t$AND (m.executed_at > now() - interval '30 minutes'
                                    OR (m.status = 'aprovado' AND m.executed_at IS NULL AND m.valid_until > now()))$t$);
end $$;
