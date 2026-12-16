CREATE OR REPLACE FUNCTION acq_n8n.midia_registrar(_provedor text, _msg text, _descricao text, _meta jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'acq_n8n', 'public'
AS $function$
declare _m acq_n8n.mensagens_entrada; _novo boolean := false; _atual jsonb; _entrada jsonb;
begin
  -- _meta precisa ser objeto JSON (null equivale a objeto vazio)
  if _meta is not null and jsonb_typeof(_meta) <> 'object' then
    return jsonb_build_object('ok', false, 'motivo', 'meta_invalida');
  end if;
  select * into _m from acq_n8n.mensagens_entrada where provedor = _provedor and provider_message_id = _msg for update;
  if not found then return jsonb_build_object('ok', false, 'motivo', 'mensagem_nao_registrada'); end if;
  if _m.midia_em is null and _m.media_hash is not null and _meta->>'hash' <> _m.media_hash then
    return jsonb_build_object('ok',false,'motivo','hash_divergente');
  end if;
  if _m.midia_em is null then
    -- _meta nunca define nem troca o vínculo com o arquivo
    _entrada := coalesce(_meta, '{}'::jsonb) - 'arquivo_id' - 'arquivo_em';
    _atual := case when jsonb_typeof(_m.midia) = 'object' then _m.midia else '{}'::jsonb end;
    update acq_n8n.mensagens_entrada
       set descricao_midia = nullif(btrim(left(coalesce(_descricao, ''), 2400)), ''),
           -- metadados preexistentes (inclusive arquivo_id/arquivo_em) prevalecem sobre os da IA
           midia = _entrada || _atual,
           media_hash = coalesce(media_hash, _meta->>'hash'), midia_em = now()
     where id = _m.id;
    _novo := true;
  end if;
  return acq_n8n.midia_ler(_provedor, _msg) || jsonb_build_object('ok', true, 'novo', _novo);
end $function$;
