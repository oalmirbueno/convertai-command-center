-- HYPE DO MÊS: OPORTUNIDADES REGISTRADAS. ROLLBACK LÓGICO (PROPOSTA, NÃO APLICADA) (02/12/2026)
--
-- Par de docs/mesa/HYPE-OPORTUNIDADES-proposta.sql. Também não é migration e nenhum workflow o aplica.
-- Só faz sentido depois que a proposta tiver sido aplicada num lote autorizado.
--
-- Nada de dado é perdido: a tabela e as linhas ficam. Não há DROP nem TRUNCATE aqui, de propósito.
-- O MCP (aceleriq_mesa_hype) e a tela (Mês > Radar do nicho) tratam "sem permissão" e "tabela ausente" como
-- "sem oportunidades": a leitura gerada de mesa_hypes segue igual.
--
-- Passo 1 (basta para parar a escrita): ninguém mais registra. A ferramenta do MCP passa a responder
-- rpc_recusada, sem efeito nenhum no banco.

REVOKE EXECUTE ON FUNCTION public.mesa_hype_registrar_oportunidade(uuid, date, text, text, text, date, date, text, text, numeric)
  FROM authenticated;

-- Passo 2 (opcional, só se for preciso tirar as oportunidades da tela e da leitura do MCP): descomente.
-- As linhas continuam guardadas; voltar é repetir os GRANT da proposta.
--
-- REVOKE SELECT ON public.mesa_hype_oportunidades FROM authenticated, service_role;

-- Desfazer o rollback (voltar a registrar):
--
-- GRANT EXECUTE ON FUNCTION public.mesa_hype_registrar_oportunidade(uuid, date, text, text, text, date, date, text, text, numeric)
--   TO authenticated;
