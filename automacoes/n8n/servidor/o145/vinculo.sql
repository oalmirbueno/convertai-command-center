-- Revisão manual, substitui apenas a função existente na janela de aplicação.
CREATE OR REPLACE FUNCTION acq_n8n.midia_arquivo(_provedor text, _msg text, _file_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'acq_n8n', 'public'
AS $function$
declare
  msg acq_n8n.mensagens_entrada;
  sha text;
begin
  select * into msg from acq_n8n.mensagens_entrada
   where provedor=_provedor and provider_message_id=_msg for update;
  if not found then return jsonb_build_object('ok',false,'motivo','mensagem_nao_registrada'); end if;
  if msg.papel is null or msg.papel not like 'cliente%' or msg.tipo not in ('imagem','video','documento') then return jsonb_build_object('ok',false,'motivo','origem_recusada'); end if;
  if nullif(msg.midia->>'arquivo_id','') <> _file_id::text then
    return jsonb_build_object('ok',false,'motivo','vinculo_divergente');
  end if;
  select f.sha256 into sha from public.files f
    join storage.objects o on o.bucket_id=f.storage_bucket and o.name=f.storage_path
   where f.id=_file_id and f.client_id=msg.client_id and f.archived_at is null
     and f.status='ready' and f.folder='materiais' and f.visibility='internal'
     and f.requires_approval is false and f.size_bytes>0
     and f.size_bytes::text=o.metadata->>'size'
     and f.sha256 ~ '^[a-f0-9]{64}$' and (msg.media_hash is null or msg.media_hash=f.sha256);
  if not found then return jsonb_build_object('ok',false,'motivo','arquivo_nao_confirmado'); end if;
  if msg.midia->>'arquivo_id' is distinct from _file_id::text then
    update acq_n8n.mensagens_entrada set midia=coalesce(midia,'{}'::jsonb) ||
      jsonb_build_object('arquivo_id',_file_id,'arquivo_em',now()), media_hash=sha where id=msg.id;
  end if;
  return jsonb_build_object('ok',true,'arquivo_id',_file_id);
end $function$;
