-- Somente banco local vazio, sem conexão de rede. Executar via psql -X -v ON_ERROR_STOP=1.
do $$ begin if inet_server_addr() is not null or to_regclass('public.profiles') is not null then raise exception 'somente banco vazio em socket local'; end if; end $$;
create role anon;
create role authenticated;
create role service_role;
create schema app_private;
create table public.profiles(id uuid primary key,deleted_at timestamptz,plan_status text);
create table public.files(id uuid,client_id uuid,file_name text,approval_requested_at timestamptz,approval_status text,agency_approval_status text,requires_approval boolean,visibility text,status text,archived_at timestamptz,parent_file_id uuid);
create table public.mensagem_modelo(tipo text, aprovado_texto text);
create table public.mensagem_automatica(client_id uuid,tipo text,status text,executed_at timestamptz,valid_until timestamptz);
create table public.aprovacao_email_log(user_id uuid,tipo text,created_at timestamptz);
create table app_private.aprovacao_validade(file_id uuid,julgado_para date);
create function public.is_staff(uuid) returns boolean language sql as 'select false';
create function app_private.aprovacao_peca_vale(uuid,timestamptz) returns boolean language sql as 'select true';
create function public.intermediador_grupo_do_cliente(uuid) returns table(group_id text,rotulo text) language sql as $$ select 'g','teste' $$;
create table public.intermediador_envios(id uuid primary key default gen_random_uuid(),client_id uuid,group_id text,grupo_nome text,assunto_id uuid,mencao_id uuid,tipo text,destino text,texto text,texto_previa text,mencoes text[],estado text default 'pendente',constraint intermediador_envios_tipo_check check(true),constraint intermediador_envios_dono_do_envio check(true));
\ir intermediador-fila-unica.sql
do $$
declare c uuid:=gen_random_uuid(); f uuid:=gen_random_uuid(); i uuid; e uuid; t text:='@teste, pode conferir? https://aceleriq.online/aprovacoes?peca='||f;
begin
 insert into profiles values(c,null,'active');
 insert into files values(f,c,'teste.png',now()-interval '2 days','pending','approved',true,'approval','ready',null,null);
 insert into app_private.aprovacao_validade values(f,(now() at time zone 'America/Sao_Paulo')::date);
 assert not exists(select from inter_fila_pecas());
 insert into app_private.inter_fila_aceite values(c,now(),c);
 assert exists(select from inter_fila_pecas());
 insert into mensagem_modelo values('lembrete_aprovacao','modelo ativo');
 assert not exists(select from inter_fila_pecas());
 update mensagem_modelo set aprovado_texto=null;
 insert into intermediador_fila(client_id,group_id,tipo,origem,idempotency_key,texto,estado,peca_id,marco)
 values(c,'g','lembrete_aprovacao','painel','teste',t,'reservado',f,1) returning id into i;
 if extract(isodow from now() at time zone 'America/Sao_Paulo')<6 and extract(hour from now() at time zone 'America/Sao_Paulo') between 9 and 17 then
   e:=inter_fila_preparar(c,'g','teste','lembrete_aprovacao',t,t,array['00000000000'],array[i]);
   assert (select estado='preparado' from intermediador_fila where id=i);
   begin
     perform inter_fila_preparar(c,'g','teste','lembrete_aprovacao',t,t,array['00000000000'],array[i]);
     raise exception 'Duplicou';
   exception when others then if sqlerrm<>'reserva_invalida' then raise; end if; end;
   update intermediador_envios set estado='enviado' where id=e;
   assert (select estado='enviado' from intermediador_fila where id=i);
   raise notice 'preparo, repetição e confirmação OK';
 end if;
 insert into intermediador_fila(client_id,group_id,tipo,origem,idempotency_key,texto,estado,atualizado_em)
 values(c,'g','comum','nexo_acq_03','chave-teste','teste de fila','reservado',now()-interval '16 minutes'),
 (c,'g','comum','painel','diario:g:teste','marcador','reservado',now()-interval '16 minutes');
 assert inter_fila_recuperar()=2;
 assert inter_fila_recuperar()=0;
 assert (select estado='na_fila' from intermediador_fila where idempotency_key='chave-teste');
 assert not exists(select from intermediador_fila where idempotency_key='diario:g:teste');
 update files set approval_status='approved';
 assert not exists(select from inter_fila_pecas());
 assert not has_function_privilege('authenticated','public.inter_fila_pecas()','EXECUTE');
 assert not has_table_privilege('anon','public.intermediador_fila','select');
end $$;
