CREATE OR REPLACE FUNCTION acq_n8n.midia_arquivo(_provedor text, _msg text, _file_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'acq_n8n', 'public'
AS $function$
begin
  update acq_n8n.mensagens_entrada
     set midia = coalesce(midia, '{}'::jsonb) || jsonb_build_object('arquivo_id', _file_id, 'arquivo_em', now())
   where provedor = _provedor and provider_message_id = _msg;
  if not found then return jsonb_build_object('ok', false, 'motivo', 'mensagem_nao_registrada'); end if;
  return jsonb_build_object('ok', true, 'arquivo_id', _file_id);
end $function$;
