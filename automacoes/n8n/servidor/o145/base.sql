CREATE OR REPLACE FUNCTION acq_n8n.midia_registrar(_provedor text, _msg text, _descricao text, _meta jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'acq_n8n', 'public'
AS $function$
declare _m acq_n8n.mensagens_entrada; _novo boolean := false;
begin
  select * into _m from acq_n8n.mensagens_entrada where provedor = _provedor and provider_message_id = _msg for update;
  if not found then return jsonb_build_object('ok', false, 'motivo', 'mensagem_nao_registrada'); end if;
  if _m.midia_em is null then
    update acq_n8n.mensagens_entrada
       set descricao_midia = nullif(btrim(left(coalesce(_descricao, ''), 2400)), ''),
           midia = coalesce(_meta, '{}'::jsonb), media_hash = coalesce(media_hash, _meta->>'hash'), midia_em = now()
     where id = _m.id;
    _novo := true;
  end if;
  return acq_n8n.midia_ler(_provedor, _msg) || jsonb_build_object('ok', true, 'novo', _novo);
end $function$;
