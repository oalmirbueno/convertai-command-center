-- 2.55.0 (04/12/2026): o Intermediador ganha dois modos opcionais, sem mudar o fluxo de perguntar e esperar.
-- "continuar": a pedido do dono (repassado por um agente), continua a conversa no grupo sem esperar o cliente,
-- lendo as últimas mensagens e mandando só o que falta, sem marcar ninguém a não ser que o pedido mande.
-- "integral": o conteúdo pedido (ex.: roteiro completo) sai como está, só dividido em partes legíveis.

alter table public.intermediador_assuntos
  add column if not exists modo text not null default 'perguntar',
  add column if not exists integral text,
  add column if not exists mencionar boolean not null default true,
  add column if not exists origem jsonb;

alter table public.intermediador_assuntos drop constraint if exists intermediador_assuntos_modo_check;
alter table public.intermediador_assuntos add constraint intermediador_assuntos_modo_check check (modo in ('perguntar', 'continuar'));
alter table public.intermediador_assuntos drop constraint if exists intermediador_assuntos_integral_check;
alter table public.intermediador_assuntos add constraint intermediador_assuntos_integral_check
  check (integral is null or (modo = 'continuar' and char_length(integral) between 3 and 6000));

alter table public.intermediador_assuntos drop constraint if exists intermediador_assuntos_estado_check;
alter table public.intermediador_assuntos add constraint intermediador_assuntos_estado_check check (estado = any (array[
  'na_fila', 'perguntando', 'esperando', 'lembrado', 'respondido', 'respondido_em_parte', 'vencido', 'precisa_do_almir', 'cancelado', 'previa',
  'entregando', 'entregue']));

alter table public.intermediador_envios drop constraint if exists intermediador_envios_tipo_check;
alter table public.intermediador_envios add constraint intermediador_envios_tipo_check check (tipo = any (array[
  'pergunta', 'de_volta', 'lembrete', 'fechamento', 'humano', 'quem_e', 'aviso_dono', 'mencao', 'resposta', 'confirmando', 'continuacao']));

-- Um envio de cada tipo por assunto continua valendo; a continuação pode ir em vários envios (um por bloco).
alter table public.intermediador_envios drop constraint if exists intermediador_envios_assunto_id_tipo_key;
drop index if exists public.intermediador_envios_assunto_id_tipo_key;
create unique index if not exists intermediador_envios_assunto_id_tipo_key on public.intermediador_envios (assunto_id, tipo) where tipo <> 'continuacao';
