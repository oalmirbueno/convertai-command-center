-- 03/12/2026 (pedido do Almir): o assistente não deixa o cliente no vácuo. Além da marcação com @, ele é chamado quando
-- o cliente responde citando uma mensagem do número ou escreve o nome dele; e pode mandar uma foto do próprio cliente.
-- Os gatilhos novos só valem para mensagens recebidas depois desta migration (nada antigo é respondido).

ALTER TABLE public.intermediador_envios
  ADD COLUMN IF NOT EXISTS foto_id uuid REFERENCES public.files(id) ON DELETE SET NULL;

CREATE OR REPLACE FUNCTION public.intermediador_chamadas_novas(p_desde timestamptz, p_marcas text[])
RETURNS TABLE (
  id text, client_id uuid, group_id text, rotulo text, remetente text, remetente_nome text, papel text, tipo text,
  texto text, transcricao text, transcricao_status text, descricao_midia text, resposta_a text,
  occurred_at timestamptz, received_at timestamptz, gatilho text, citada text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT c.provider_message_id, c.client_id, c.group_id, c.rotulo, c.remetente, c.remetente_nome, c.papel, c.tipo,
         c.texto, c.transcricao, c.transcricao_status, c.descricao_midia, c.resposta_a, c.occurred_at, c.received_at,
         c.gatilho, c.citada
    FROM (
      SELECT m.provider_message_id, g.client_id, m.group_id, g.rotulo, m.remetente, m.remetente_nome, m.papel, m.tipo,
             m.texto, m.transcricao, m.transcricao_status, m.descricao_midia, m.resposta_a, m.occurred_at, m.received_at,
             b.texto AS citada,
             CASE
               WHEN EXISTS (SELECT 1 FROM unnest(p_marcas) k WHERE coalesce(m.texto, '') LIKE '%@' || k || '%' OR coalesce(m.transcricao, '') LIKE '%@' || k || '%') THEN 'marca'
               WHEN m.papel LIKE 'cliente%' AND m.received_at > timestamptz '2026-12-03 16:00:00+00' AND b.provider_message_id IS NOT NULL THEN 'citou'
               WHEN m.papel LIKE 'cliente%' AND m.received_at > timestamptz '2026-12-03 16:00:00+00'
                 AND (coalesce(m.texto, '') || ' ' || coalesce(m.transcricao, '')) ~* '\m(acell?eri(q|c|que)|aceriq|assistente)\M' THEN 'nome'
             END AS gatilho
        FROM acq_n8n.mensagens_entrada m
        JOIN acq_n8n.grupos_cliente g ON g.group_id = m.group_id AND g.leitura_liberada IS TRUE
        LEFT JOIN LATERAL (
          SELECT x.provider_message_id, x.texto FROM acq_n8n.mensagens_entrada x
           WHERE x.provider_message_id = m.resposta_a AND x.group_id = m.group_id AND x.papel = 'bot' LIMIT 1) b ON true
       WHERE m.received_at > p_desde AND m.papel IS DISTINCT FROM 'bot'
    ) c
   WHERE c.gatilho IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM public.intermediador_mencoes x
        WHERE x.provider_message_id = c.provider_message_id
          AND NOT (x.estado = 'nova' AND x.tentativas < 8 AND x.atualizado_em < now() - interval '15 minutes'))
   ORDER BY c.received_at
   LIMIT 20;
$$;
REVOKE ALL ON FUNCTION public.intermediador_chamadas_novas(timestamptz, text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.intermediador_chamadas_novas(timestamptz, text[]) TO service_role;
