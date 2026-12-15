-- Intermediador: fila única por grupo (Prévia, 15/12/2026).
-- NÃO APLICADO. Exige autorização explícita do Almir. Mesmo banco (jjjtkowvxemvituvywvf), SQL incremental.
-- Contrato: docs/intermediador/FILA-UNICA-POR-GRUPO.md

-- ─── PREFLIGHT (somente leitura) ────────────────────────────────
-- 1) A tabela não pode existir ainda.
select to_regclass('public.intermediador_fila') as fila_ja_existe;             -- esperado: null
-- 2) O outbox atual existe (os envios continuam saindo por ele).
select to_regclass('public.intermediador_envios') as outbox;                    -- esperado: intermediador_envios
-- 3) Tipos aceitos hoje em intermediador_envios.tipo.
select conname, pg_get_constraintdef(oid) from pg_constraint where conrelid = 'public.intermediador_envios'::regclass and contype = 'c';

-- ─── APLICAÇÃO ──────────────────────────────────────────────────
begin;

create table public.intermediador_fila (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null,
  group_id text not null,
  tipo text not null check (tipo in ('comum', 'lembrete_aprovacao')),
  origem text not null check (origem in ('nexo_acq_11', 'nexo_acq_03', 'agente', 'painel')),
  idempotency_key text not null,
  texto text not null check (char_length(texto) between 1 and 400),
  estado text not null default 'na_fila' check (estado in ('na_fila', 'reservado', 'preparado', 'enviado', 'barrado', 'segurado', 'cancelado')),
  motivo text,
  peca_id uuid,
  marco smallint check (marco in (1, 7)),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  constraint intermediador_fila_chave_unica unique (idempotency_key)
);

create index if not exists intermediador_fila_grupo_estado on public.intermediador_fila (group_id, estado, criado_em);

-- Só service role (função do servidor) lê e escreve. Nada para anon/authenticated.
alter table public.intermediador_fila enable row level security;
revoke all on public.intermediador_fila from anon, authenticated;

grant select,insert,update on public.intermediador_fila to service_role;
alter table public.intermediador_fila add column envio_id uuid references public.intermediador_envios(id);
-- A ativação do texto novo é explícita e por cliente. Sem linha, nenhuma peça.
create table app_private.inter_fila_aceite (
 client_id uuid primary key references public.profiles(id), aprovado_em timestamptz not null,
 aprovado_por uuid not null references public.profiles(id)
);
revoke all on app_private.inter_fila_aceite from public, anon, authenticated;

create function public.inter_fila_pecas()
returns table(client_id uuid,peca_id uuid,titulo text,enviada_em timestamptz)
language sql stable security definer set search_path='' as $$
 select f.client_id,f.id,regexp_replace(f.file_name,'\.[a-zA-Z0-9]{2,5}$',''),f.approval_requested_at
 from public.files f join public.profiles p on p.id=f.client_id
 join app_private.inter_fila_aceite a on a.client_id=p.id and a.aprovado_em<=now()
 join app_private.aprovacao_validade v on v.file_id=f.id and v.julgado_para=(now() at time zone 'America/Sao_Paulo')::date
 where f.approval_status='pending' and f.agency_approval_status='approved'
 and f.requires_approval and f.visibility='approval' and f.status='ready'
 and f.archived_at is null and f.parent_file_id is null and f.approval_requested_at is not null
 and p.deleted_at is null and coalesce(p.plan_status,'') not in ('inactive','standby') and not public.is_staff(p.id)
 and app_private.aprovacao_peca_vale(f.id,f.approval_requested_at)
 -- O lembrete antigo não pode estar ativo ou ter item pendente, nem ter lembrado hoje.
 and not exists (select from public.mensagem_modelo where tipo='lembrete_aprovacao' and aprovado_texto is not null)
 and not exists (select from public.mensagem_automatica m where m.client_id=f.client_id and m.tipo='lembrete_aprovacao'
    and ((m.status in ('aprovado','pendente') and m.executed_at is null and m.valid_until>now())
         or (m.executed_at at time zone 'America/Sao_Paulo')::date=(now() at time zone 'America/Sao_Paulo')::date))
 and not exists (select from public.aprovacao_email_log l where l.user_id=f.client_id and l.tipo='lembrete'
    and (l.created_at at time zone 'America/Sao_Paulo')::date=(now() at time zone 'America/Sao_Paulo')::date)
 order by f.approval_requested_at, f.id
$$;
revoke all on function public.inter_fila_pecas() from public,anon,authenticated;
grant execute on function public.inter_fila_pecas() to service_role;

alter table public.intermediador_envios
 add column fila_peca_id uuid,
 add column fila_retirado_em timestamptz,
 drop constraint intermediador_envios_tipo_check,
 drop constraint intermediador_envios_dono_do_envio,
 add constraint intermediador_envios_tipo_check check(tipo in ('pergunta','de_volta','lembrete','fechamento','humano','quem_e','aviso_dono','mencao','resposta','confirmando','continuacao','diario','lembrete_aprovacao')),
 add constraint intermediador_envios_dono_do_envio check (
 case when tipo in ('diario','lembrete_aprovacao') then
   assunto_id is null and mencao_id is null and destino='grupo' and group_id is not null and grupo_nome is not null and client_id is not null
   and (tipo='lembrete_aprovacao')=(fila_peca_id is not null)
 else assunto_id is not null or destino='dono' or (mencao_id is not null and group_id is not null and grupo_nome is not null and client_id is not null) end);
create unique index inter_fila_uma_peca_pendente on public.intermediador_envios(group_id)
 where tipo='lembrete_aprovacao' and estado='pendente';

create function public.inter_fila_preparar(p_cliente uuid,p_grupo text,p_rotulo text,p_tipo text,p_texto text,p_previa text,p_mencoes text[],p_itens uuid[])
returns uuid language plpgsql security definer set search_path='' as $$
declare
 v_id uuid; v_peca uuid; v_n int; v_agora timestamp:=now() at time zone 'America/Sao_Paulo';
begin
 perform pg_advisory_xact_lock(hashtextextended('inter-fila:'||p_grupo,0));
 if p_tipo not in ('diario','lembrete_aprovacao') or coalesce(cardinality(p_itens),0) not between 1 and 3
 or not exists(select from public.intermediador_grupo_do_cliente(p_cliente) g where g.group_id=p_grupo and g.rotulo=p_rotulo)
 or extract(isodow from v_agora)>5 or extract(hour from v_agora) not between 9 and 17 then
   raise exception 'fila_invalida'; end if;
 perform 1 from public.intermediador_fila where id=any(p_itens) and estado='reservado' and group_id=p_grupo
 and client_id=p_cliente and tipo=case when p_tipo='diario' then 'comum' else 'lembrete_aprovacao' end for update;
 get diagnostics v_n=row_count;
 if v_n<>cardinality(p_itens) then raise exception 'reserva_invalida'; end if;
 if p_tipo='lembrete_aprovacao' then
   select peca_id into v_peca from public.intermediador_fila where id=p_itens[1];
   if v_n<>1 or coalesce(cardinality(p_mencoes),0)<>1 or not exists
     (select from public.inter_fila_pecas() p where p.peca_id=v_peca and p.client_id=p_cliente)
     or position('https://aceleriq.online/aprovacoes?peca='||v_peca::text in p_texto)=0 then raise exception 'peca_invalida'; end if;
 else
   update public.intermediador_fila set envio_id=null where idempotency_key='diario:'||p_grupo||':'||v_agora::date::text
    and client_id=p_cliente and group_id=p_grupo and estado='reservado' and envio_id is null;
   if not found then raise exception 'sem_reserva_do_dia'; end if;
 end if;
 insert into public.intermediador_envios(client_id,group_id,grupo_nome,tipo,destino,texto,texto_previa,mencoes,fila_peca_id)
 values(p_cliente,p_grupo,p_rotulo,p_tipo,'grupo',p_texto,p_previa,p_mencoes,v_peca) returning id into v_id;
 update public.intermediador_fila set estado='preparado',envio_id=v_id,atualizado_em=now()
 where id=any(p_itens) or (p_tipo='diario' and idempotency_key='diario:'||p_grupo||':'||v_agora::date::text);
 return v_id;
end $$;
revoke all on function public.inter_fila_preparar(uuid,text,text,text,text,text,text[],uuid[]) from public,anon,authenticated;
grant execute on function public.inter_fila_preparar(uuid,text,text,text,text,text,text[],uuid[]) to service_role;

create function app_private.inter_fila_confirmar() returns trigger language plpgsql security definer set search_path='' as $$
begin
 update public.intermediador_fila set estado=case new.estado when 'enviado' then 'enviado' when 'cancelado' then 'cancelado' else 'segurado' end,
 motivo=new.estado,atualizado_em=now() where envio_id=new.id and estado='preparado';
 return new;
end $$;
create trigger inter_fila_confirmar after update of estado on public.intermediador_envios
for each row when (old.estado='pendente' and new.estado<>'pendente' and new.tipo in ('diario','lembrete_aprovacao'))
execute function app_private.inter_fila_confirmar();
-- Somente reservas abandonadas sem vínculo com a ponte. Nunca repetir algo preparado ou incerto.
create function public.inter_fila_recuperar() returns integer language plpgsql security definer set search_path='' as $$
declare n int;
begin
 update public.intermediador_fila set
 estado=case when origem='painel' then 'cancelado' else 'na_fila' end,
 idempotency_key=case when origem='painel' then 'reserva-expirada:'||id::text else idempotency_key end,
 atualizado_em=now(),motivo='reserva_sem_envio'
 where estado='reservado' and envio_id is null and atualizado_em<now()-interval '15 minutes';
 get diagnostics n=row_count;
 return n;
end $$;
revoke all on function public.inter_fila_recuperar() from public,anon,authenticated;
grant execute on function public.inter_fila_recuperar() to service_role;
commit;
-- Reversão lógica: desligar a flag, manter o código que retém os novos tipos.
-- Conferir os pendentes e reconciliar os incertos antes de trocar de versão. Preservar fila e histórico.
