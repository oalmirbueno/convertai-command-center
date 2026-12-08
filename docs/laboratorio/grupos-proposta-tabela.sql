-- PROPOSTA (INF-26). NÃO APLICADA e fora de supabase/migrations de propósito: só roda com o OK do Almir.
-- Trava no servidor para "só admin altera os grupos": tabela própria, leitura pela equipe, escrita só por admin.
-- Hoje os grupos moram em um projeto de sistema em lab_projetos (ver docs/laboratorio/GRUPOS.md), sem DDL.

create table if not exists public.lab_grupos (
  id text primary key,
  escopo text not null default 'lab' check (escopo in ('lab')),
  nome text not null check (char_length(btrim(nome)) between 1 and 40),
  cor text check (cor is null or cor ~ '^#[0-9a-fA-F]{6}$'),
  ordem integer not null default 0,
  atualizado_em timestamptz not null default now()
);
create table if not exists public.lab_grupo_itens (
  item text primary key,                                    -- id do projeto ou 'produto:<id do seed>'
  grupo_id text not null references public.lab_grupos(id) on delete cascade,   -- apagar o grupo solta os itens
  atualizado_em timestamptz not null default now()
);
alter table public.lab_grupos enable row level security;
alter table public.lab_grupo_itens enable row level security;
revoke all on public.lab_grupos, public.lab_grupo_itens from public, anon, authenticated;
grant select on public.lab_grupos, public.lab_grupo_itens to authenticated;
grant insert, update, delete on public.lab_grupos, public.lab_grupo_itens to authenticated;
create policy lab_grupos_equipe_le on public.lab_grupos for select to authenticated using (coalesce(public.is_staff((select auth.uid())), false));
create policy lab_grupos_admin_escreve on public.lab_grupos for all to authenticated
  using (exists (select 1 from public.user_roles r where r.user_id = (select auth.uid()) and r.role = 'admin'))
  with check (exists (select 1 from public.user_roles r where r.user_id = (select auth.uid()) and r.role = 'admin'));
create policy lab_grupo_itens_equipe_le on public.lab_grupo_itens for select to authenticated using (coalesce(public.is_staff((select auth.uid())), false));
create policy lab_grupo_itens_admin_escreve on public.lab_grupo_itens for all to authenticated
  using (exists (select 1 from public.user_roles r where r.user_id = (select auth.uid()) and r.role = 'admin'))
  with check (exists (select 1 from public.user_roles r where r.user_id = (select auth.uid()) and r.role = 'admin'));
notify pgrst, 'reload schema';
