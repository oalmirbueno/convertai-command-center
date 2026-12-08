-- INF-26 · Grupos do Laboratório e dos Funis (DDL aprovado pelo Almir em 08/12/2026, só para estas tabelas).
-- Leitura: equipe (is_staff). Escrita: só admin (has_role admin). Sem função nova: o painel grava por REST com a RLS.
-- lab_grupos: os grupos. lab_grupo_itens: item (id do projeto ou 'produto:<id do seed>') -> grupo; apagar o grupo solta os itens.
-- lab_grupo_sementes: produto do seed -> projeto rascunho montado a partir dele (evita montar dois); some se o projeto for excluído.

create table if not exists public.lab_grupos (
  id text primary key check (char_length(id) between 1 and 80),
  escopo text not null default 'lab' check (escopo in ('lab')),
  nome text not null check (char_length(btrim(nome)) between 1 and 40),
  cor text check (cor is null or cor ~ '^#[0-9a-fA-F]{6}$'),
  ordem integer not null default 0,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create unique index if not exists lab_grupos_nome_unico on public.lab_grupos (escopo, lower(btrim(nome)));

create table if not exists public.lab_grupo_itens (
  item text primary key check (char_length(item) between 1 and 120),
  grupo_id text not null references public.lab_grupos(id) on delete cascade,
  atualizado_em timestamptz not null default now()
);
create index if not exists lab_grupo_itens_grupo on public.lab_grupo_itens (grupo_id);

create table if not exists public.lab_grupo_sementes (
  produto_id text primary key check (char_length(produto_id) between 1 and 80),
  projeto_id uuid not null references public.lab_projetos(id) on delete cascade,
  criado_em timestamptz not null default now()
);
create index if not exists lab_grupo_sementes_projeto on public.lab_grupo_sementes (projeto_id);

alter table public.lab_grupos enable row level security;
alter table public.lab_grupo_itens enable row level security;
alter table public.lab_grupo_sementes enable row level security;

revoke all on public.lab_grupos, public.lab_grupo_itens, public.lab_grupo_sementes from public, anon, authenticated;
grant select, insert, update, delete on public.lab_grupos, public.lab_grupo_itens, public.lab_grupo_sementes to authenticated;
grant all on public.lab_grupos, public.lab_grupo_itens, public.lab_grupo_sementes to service_role;

drop policy if exists lab_grupos_equipe_le on public.lab_grupos;
drop policy if exists lab_grupos_admin_escreve on public.lab_grupos;
drop policy if exists lab_grupo_itens_equipe_le on public.lab_grupo_itens;
drop policy if exists lab_grupo_itens_admin_escreve on public.lab_grupo_itens;
drop policy if exists lab_grupo_sementes_equipe_le on public.lab_grupo_sementes;
drop policy if exists lab_grupo_sementes_admin_escreve on public.lab_grupo_sementes;

create policy lab_grupos_equipe_le on public.lab_grupos for select to authenticated
  using (coalesce(public.is_staff((select auth.uid())), false) or public.has_role((select auth.uid()), 'admin'::public.app_role));
create policy lab_grupos_admin_escreve on public.lab_grupos for all to authenticated
  using (public.has_role((select auth.uid()), 'admin'::public.app_role))
  with check (public.has_role((select auth.uid()), 'admin'::public.app_role));

create policy lab_grupo_itens_equipe_le on public.lab_grupo_itens for select to authenticated
  using (coalesce(public.is_staff((select auth.uid())), false) or public.has_role((select auth.uid()), 'admin'::public.app_role));
create policy lab_grupo_itens_admin_escreve on public.lab_grupo_itens for all to authenticated
  using (public.has_role((select auth.uid()), 'admin'::public.app_role))
  with check (public.has_role((select auth.uid()), 'admin'::public.app_role));

create policy lab_grupo_sementes_equipe_le on public.lab_grupo_sementes for select to authenticated
  using (coalesce(public.is_staff((select auth.uid())), false) or public.has_role((select auth.uid()), 'admin'::public.app_role));
create policy lab_grupo_sementes_admin_escreve on public.lab_grupo_sementes for all to authenticated
  using (public.has_role((select auth.uid()), 'admin'::public.app_role))
  with check (public.has_role((select auth.uid()), 'admin'::public.app_role));

-- Migra o registro antigo (projeto de sistema em lab_projetos, INF-26 sem DDL), se existir. Não apaga o projeto.
do $$
declare
  r jsonb;
begin
  select (n->'dados'->'registro') into r
    from public.lab_projetos p, jsonb_array_elements(p.canvas->'nos') n
   where p.nome = '[sistema] Grupos do Laboratório e dos Funis (não apagar)' and p.client_id is null
     and n->>'id' = 'grupos_do_lab' and n->'dados'->>'formato' = 'lab-grupos-v1'
   order by p.created_at limit 1;
  if r is null then return; end if;
  insert into public.lab_grupos (id, nome, cor, ordem)
    select g->>'id', left(btrim(g->>'nome'), 40), nullif(g->>'cor', ''), coalesce((g->>'ordem')::int, 0)
      from jsonb_array_elements(coalesce(r->'grupos', '[]'::jsonb)) g
     where coalesce(g->>'id', '') <> '' and btrim(coalesce(g->>'nome', '')) <> ''
    on conflict (id) do nothing;
  insert into public.lab_grupo_itens (item, grupo_id)
    select a.key, a.value #>> '{}' from jsonb_each(coalesce(r->'atribuicoes', '{}'::jsonb)) a
     where exists (select 1 from public.lab_grupos g where g.id = a.value #>> '{}')
    on conflict (item) do nothing;
  insert into public.lab_grupo_sementes (produto_id, projeto_id)
    select s.key, (s.value #>> '{}')::uuid from jsonb_each(coalesce(r->'sementes', '{}'::jsonb)) s
     where (s.value #>> '{}') ~ '^[0-9a-f-]{36}$' and exists (select 1 from public.lab_projetos p where p.id = (s.value #>> '{}')::uuid)
    on conflict (produto_id) do nothing;
end $$;

notify pgrst, 'reload schema';
