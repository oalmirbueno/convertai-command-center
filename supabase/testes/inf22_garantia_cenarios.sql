-- INF-22: cenários das migrations de garantia (PGlite). Calendário de novembro/2026:
-- segundas 02 (Finados, feriado), 09, 16, 23, 30; sexta 20 (Consciência Negra).
CREATE TABLE public.t_res(n int, teste text, ok boolean, detalhe text);
GRANT ALL ON public.t_res TO PUBLIC;
CREATE FUNCTION public.t_ok(p_n int, p_teste text, p_ok boolean, p_detalhe text DEFAULT NULL)
RETURNS void LANGUAGE sql AS $$ INSERT INTO public.t_res VALUES (p_n, p_teste, coalesce(p_ok,false), p_detalhe) $$;
GRANT EXECUTE ON FUNCTION public.t_ok(int,text,boolean,text) TO PUBLIC;

-- Pessoas e clientes fictícios.
INSERT INTO public.user_roles VALUES
  ('00000000-0000-0000-0000-00000000000a','admin'),
  ('00000000-0000-0000-0000-00000000000b','traffic'),
  ('00000000-0000-0000-0000-00000000000c','client');
INSERT INTO public.profiles(id, modo_aprovacao_do_cliente) VALUES
  ('00000000-0000-0000-0000-0000000000a1','portal'),
  ('00000000-0000-0000-0000-0000000000b1','portal'),
  ('00000000-0000-0000-0000-0000000000c1','dispensada'),
  ('00000000-0000-0000-0000-0000000000d1','portal');
INSERT INTO public.billing(client_id, amount, status) VALUES ('00000000-0000-0000-0000-0000000000a1', 1497, 'paid');

-- 1. Nasce desligada e com os padrões da PROPOSTA.
SELECT public.t_ok(1, 'config nasce com trava DESLIGADA e as definições aprovadas em 04/12 17:07',
  trava_ligada = false AND inicio_dias_uteis = 3 AND relatorio_hora_limite = '18:00' AND relatorio_exige_conteudo
  AND criativo_intervalo_dias = 15 AND ok_escopo_minimo = 'campanha' AND NOT reativar_exige_ok_novo
  AND NOT dispensada_isenta_anuncio AND NOT relatorio_feriado_adia
  AND definicoes_aprovadas_em = '2026-12-04 17:07-03'::timestamptz AND definicoes_nota = 'aprovado pelo Almir via Jori', to_jsonb(c)::text)
FROM public.garantia_config c;

-- 2. Dias úteis: sexta 30/10 + 3 dias úteis pula o fim de semana e Finados (02/11) => 05/11.
SELECT public.t_ok(2, 'dias úteis pulam fim de semana e feriado',
  public.garantia_somar_dias_uteis('2026-10-30', 3) = '2026-11-05'
  AND public.garantia_somar_dias_uteis('2026-11-19', 1) = '2026-11-23',
  public.garantia_somar_dias_uteis('2026-10-30', 3)::text);

-- 3. Prazo do relatório: segunda 18:00 SP, mesmo quando a segunda é feriado (definição aprovada).
SELECT public.t_ok(3, 'prazo do relatório: segunda 18:00 SP, inclusive segunda feriado',
  public.garantia_prazo_relatorio('2026-11-02') = '2026-11-02 18:00-03'::timestamptz
  AND public.garantia_prazo_relatorio('2026-11-09') = '2026-11-09 18:00-03'::timestamptz,
  public.garantia_prazo_relatorio('2026-11-02')::text);

-- Como service_role (Mesa Ads / MCP): registra os fatos do cliente A em novembro.
SELECT set_config('request.jwt.claim.role', 'service_role', false);
SET ROLE service_role;
SELECT public.garantia_registrar_evento('00000000-0000-0000-0000-0000000000a1','pagamento_confirmado','2026-10-30 10:00-03','sistema','teste:a:pag', 'billing','b-1');
SELECT public.garantia_registrar_evento('00000000-0000-0000-0000-0000000000a1','operacao_iniciada','2026-11-05 15:00-03','painel','teste:a:op');
SELECT public.garantia_registrar_evento('00000000-0000-0000-0000-0000000000a1','relatorio_segunda_publicado','2026-11-09 10:00-03','painel','teste:a:rel09','reports','r-09',
  p_payload => '{"conversas":12,"custo_por_conversa":18.5,"decisoes":[{"o_que":"cortou o público frio","porque":"custo 2x maior"}]}');
SELECT public.garantia_registrar_evento('00000000-0000-0000-0000-0000000000a1','relatorio_segunda_publicado','2026-11-16 19:00-03','painel','teste:a:rel16','reports','r-16',
  p_payload => '{"conversas":10,"custo_por_conversa":20,"decisoes":[{"o_que":"x","porque":"y"}]}');
SELECT public.garantia_registrar_evento('00000000-0000-0000-0000-0000000000a1','relatorio_segunda_publicado','2026-11-23 09:00-03','painel','teste:a:rel23','reports','r-23',
  p_payload => '{"conversas":8,"custo_por_conversa":22}');
SELECT public.garantia_registrar_evento('00000000-0000-0000-0000-0000000000a1','relatorio_segunda_publicado','2026-11-30 17:59-03','painel','teste:a:rel30','reports','r-30',
  p_payload => '{"conversas":0,"custo_por_conversa":null,"decisoes":[{"o_que":"pausou tudo","porque":"verba acabou"}]}');
SELECT public.garantia_registrar_evento('00000000-0000-0000-0000-0000000000a1','criativo_entregue','2026-11-18 11:00-03','painel','teste:a:cri18','files','f-1');
SELECT public.ads_registrar_aprovacao('00000000-0000-0000-0000-0000000000a1','campanha','2026-11-10 09:00-03','portal','teste:a:okC1', p_meta_campaign_id => 'C1');
SELECT public.garantia_registrar_evento('00000000-0000-0000-0000-0000000000a1','anuncio_ativo','2026-11-12 10:00-03','mesa_ads','teste:a:atA1',
  p_meta_campaign_id => 'C1', p_meta_adset_id => 'S1', p_meta_ad_id => 'A1');
SELECT public.garantia_registrar_evento('00000000-0000-0000-0000-0000000000a1','anuncio_ativo','2026-11-14 10:00-03','rotina','teste:a:atA2',
  p_meta_campaign_id => 'C2', p_meta_adset_id => 'S2', p_meta_ad_id => 'A2');
-- Cliente B: pagou na segunda 23/11 e não abriu até 26/11.
SELECT public.garantia_registrar_evento('00000000-0000-0000-0000-0000000000b1','pagamento_confirmado','2026-11-23 10:00-03','sistema','teste:b:pag');
-- Cliente C (dispensada): anúncio ativo sem OK.
SELECT public.garantia_registrar_evento('00000000-0000-0000-0000-0000000000c1','anuncio_ativo','2026-11-20 10:00-03','rotina','teste:c:at',
  p_meta_campaign_id => 'C9', p_meta_ad_id => 'A9');
RESET ROLE;

-- 4. Idempotência: mesma chave devolve o mesmo id, sem linha nova.
SELECT public.t_ok(4, 'registrar evento é idempotente pela chave',
  public.garantia_registrar_evento('00000000-0000-0000-0000-0000000000a1','operacao_iniciada','2026-11-06 15:00-03','painel','teste:a:op')
    = (SELECT id FROM public.garantia_eventos WHERE idempotency_key = 'teste:a:op')
  AND (SELECT count(*) FROM public.garantia_eventos WHERE tipo = 'operacao_iniciada') = 1);

-- 5. Carimbo do servidor: registrado_em não é escolhido por quem insere.
SET ROLE service_role;
INSERT INTO public.garantia_eventos(client_id, tipo, ocorreu_em, origem, registrado_em, registrado_por, idempotency_key)
VALUES ('00000000-0000-0000-0000-0000000000d1','operacao_iniciada','2026-11-01 10:00-03','sistema','2020-01-01','00000000-0000-0000-0000-00000000000a','teste:d:direto');
RESET ROLE;
SELECT public.t_ok(5, 'registrado_em/registrado_por vêm do servidor',
  registrado_em > '2026-01-01' AND registrado_por IS NULL, registrado_em::text)
FROM public.garantia_eventos WHERE idempotency_key = 'teste:d:direto';

-- 6-13. Append-only e validações.
DO $$ BEGIN
  BEGIN UPDATE public.garantia_eventos SET motivo = 'x' WHERE idempotency_key = 'teste:a:op';
    PERFORM public.t_ok(6, 'UPDATE em garantia_eventos é recusado (até superusuário)', false);
  EXCEPTION WHEN OTHERS THEN PERFORM public.t_ok(6, 'UPDATE em garantia_eventos é recusado (até superusuário)', SQLERRM LIKE 'append_only%', SQLERRM); END;
  BEGIN DELETE FROM public.garantia_eventos WHERE idempotency_key = 'teste:a:op';
    PERFORM public.t_ok(7, 'DELETE em garantia_eventos é recusado', false);
  EXCEPTION WHEN OTHERS THEN PERFORM public.t_ok(7, 'DELETE em garantia_eventos é recusado', SQLERRM LIKE 'append_only%', SQLERRM); END;
  BEGIN TRUNCATE public.garantia_eventos CASCADE;
    PERFORM public.t_ok(8, 'TRUNCATE em garantia_eventos é recusado', false);
  EXCEPTION WHEN OTHERS THEN PERFORM public.t_ok(8, 'TRUNCATE em garantia_eventos é recusado', SQLERRM LIKE 'append_only%', SQLERRM); END;
  BEGIN UPDATE public.ads_aprovacoes SET prova = 'x';
    PERFORM public.t_ok(9, 'UPDATE em ads_aprovacoes é recusado', false);
  EXCEPTION WHEN OTHERS THEN PERFORM public.t_ok(9, 'UPDATE em ads_aprovacoes é recusado', SQLERRM LIKE 'append_only%', SQLERRM); END;
  BEGIN DELETE FROM public.garantia_config;
    PERFORM public.t_ok(10, 'DELETE da garantia_config é recusado', false);
  EXCEPTION WHEN OTHERS THEN PERFORM public.t_ok(10, 'DELETE da garantia_config é recusado', SQLERRM LIKE 'append_only%', SQLERRM); END;
  BEGIN PERFORM public.garantia_registrar_evento('00000000-0000-0000-0000-0000000000a1','criativo_entregue', now() + interval '1 day','painel','teste:futuro');
    PERFORM public.t_ok(11, 'evento no futuro é recusado', false);
  EXCEPTION WHEN check_violation THEN PERFORM public.t_ok(11, 'evento no futuro é recusado', true); END;
  BEGIN PERFORM public.garantia_registrar_evento('00000000-0000-0000-0000-0000000000a1','criativo_entregue','2026-11-01','backfill','teste:backfill');
    PERFORM public.t_ok(12, 'backfill sem motivo é recusado', false);
  EXCEPTION WHEN check_violation THEN PERFORM public.t_ok(12, 'backfill sem motivo é recusado', true); END;
  BEGIN PERFORM public.garantia_registrar_evento('00000000-0000-0000-0000-0000000000a1','relatorio_segunda_publicado','2026-11-02','painel','teste:rel-sem-ref');
    PERFORM public.t_ok(13, 'relatório sem referência é recusado', false);
  EXCEPTION WHEN check_violation THEN PERFORM public.t_ok(13, 'relatório sem referência é recusado', true); END;
END $$;

-- 14. service_role não tem UPDATE nem DELETE direto (privilégio).
SET ROLE service_role;
DO $$ BEGIN
  BEGIN UPDATE public.ads_trava_decisoes SET motivo = 'x';
    PERFORM public.t_ok(14, 'service_role sem UPDATE direto', false);
  EXCEPTION WHEN insufficient_privilege THEN PERFORM public.t_ok(14, 'service_role sem UPDATE direto', true); END;
END $$;
RESET ROLE;

-- 15-16. Cliente logado (não staff) e anon não registram nada.
SELECT set_config('request.jwt.claim.role', 'authenticated', false);
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', false);
SET ROLE authenticated;
DO $$ BEGIN
  BEGIN PERFORM public.garantia_registrar_evento('00000000-0000-0000-0000-0000000000a1','criativo_entregue','2026-11-01','painel','teste:cliente');
    PERFORM public.t_ok(15, 'usuário cliente não registra evento', false);
  EXCEPTION WHEN insufficient_privilege THEN PERFORM public.t_ok(15, 'usuário cliente não registra evento', true); END;
  PERFORM public.t_ok(16, 'usuário cliente não lê eventos (RLS)', (SELECT count(*) FROM public.garantia_eventos) = 0);
END $$;
RESET ROLE;
SET ROLE anon;
DO $$ BEGIN
  BEGIN PERFORM public.ads_trava_verificar('00000000-0000-0000-0000-0000000000a1','ativar','rotina','anuncio','C1',NULL,'A1','teste:anon');
    PERFORM public.t_ok(17, 'anon não chama a trava', false);
  EXCEPTION WHEN insufficient_privilege THEN PERFORM public.t_ok(17, 'anon não chama a trava', true); END;
END $$;
RESET ROLE;

-- 18. Staff de tráfego lê eventos e não altera config.
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
SET ROLE authenticated;
DO $$ BEGIN
  PERFORM public.t_ok(18, 'staff lê eventos', (SELECT count(*) FROM public.garantia_eventos) >= 12);
  BEGIN PERFORM public.garantia_config_alterar('{"trava_ligada":true}', 'ligar a trava pelo tráfego');
    PERFORM public.t_ok(19, 'staff não-admin não muda config (nem liga a trava)', false);
  EXCEPTION WHEN insufficient_privilege THEN PERFORM public.t_ok(19, 'staff não-admin não muda config (nem liga a trava)', true); END;
END $$;
RESET ROLE;

-- 20-24. A trava, com o relógio real (decisões caem em dezembro).
SELECT set_config('request.jwt.claim.role', 'service_role', false);
SELECT set_config('request.jwt.claim.sub', '', false);
SELECT public.t_ok(20, 'trava desligada: sem OK => permite, mas marca teria_bloqueado',
  (r->>'permitido')::boolean AND (r->>'teria_bloqueado')::boolean AND NOT (r->>'trava_ligada')::boolean
  AND r->>'motivo' = 'sem_ok_do_cliente', r::text)
FROM (SELECT public.ads_trava_verificar('00000000-0000-0000-0000-0000000000a1','ativar','rotina','anuncio','C2','S2','A2','teste:tv:1') r) x;
SELECT public.t_ok(21, 'OK da campanha cobre anúncio e conjunto dela (variações)',
  NOT (r1->>'teria_bloqueado')::boolean AND NOT (r2->>'teria_bloqueado')::boolean AND r1->>'motivo' = 'ok_do_cliente', r1::text)
FROM (SELECT public.ads_trava_verificar('00000000-0000-0000-0000-0000000000a1','ativar','rotina','anuncio','C1','S1','A7','teste:tv:2') r1,
             public.ads_trava_verificar('00000000-0000-0000-0000-0000000000a1','ativar','equipe','conjunto','C1','S8',NULL,'teste:tv:3') r2) x;
SELECT public.t_ok(22, 'mesma chave devolve a mesma decisão',
  (r->>'repetido')::boolean AND (SELECT count(*) FROM public.ads_trava_decisoes WHERE idempotency_key = 'teste:tv:1') = 1, r::text)
FROM (SELECT public.ads_trava_verificar('00000000-0000-0000-0000-0000000000a1','ativar','rotina','anuncio','C2','S2','A2','teste:tv:1') r) x;
SELECT public.t_ok(23, 'reativar anúncio com OK não pede OK novo (padrão)',
  NOT (r->>'teria_bloqueado')::boolean, r::text)
FROM (SELECT public.ads_trava_verificar('00000000-0000-0000-0000-0000000000a1','reativar','rotina','anuncio','C1','S1','A1','teste:tv:4') r) x;
SELECT public.t_ok(24, 'cliente dispensada NÃO isenta anúncio (padrão)',
  (r->>'teria_bloqueado')::boolean, r::text)
FROM (SELECT public.ads_trava_verificar('00000000-0000-0000-0000-0000000000c1','ativar','rotina','anuncio','C9',NULL,'A9','teste:tv:5') r) x;

-- 25-29. Mudanças de config (admin, com motivo e histórico), depois tudo volta.
SELECT set_config('request.jwt.claim.role', 'authenticated', false);
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
DO $$ DECLARE r jsonb; BEGIN
  BEGIN PERFORM public.garantia_config_alterar('{"trava_ligada":true}', 'curto');
    PERFORM public.t_ok(25, 'mudar config exige motivo', false);
  EXCEPTION WHEN invalid_parameter_value THEN PERFORM public.t_ok(25, 'mudar config exige motivo', true); END;
  BEGIN PERFORM public.garantia_config_alterar('{"id":2}', 'tentar trocar o id da linha');
    PERFORM public.t_ok(26, 'campo fora da lista é recusado', false);
  EXCEPTION WHEN invalid_parameter_value THEN PERFORM public.t_ok(26, 'campo fora da lista é recusado', true); END;

  PERFORM public.garantia_config_alterar('{"ok_escopo_minimo":"conjunto"}', 'teste: só OK de conjunto ou anúncio');
  PERFORM set_config('request.jwt.claim.role', 'service_role', false);
  r := public.ads_trava_verificar('00000000-0000-0000-0000-0000000000a1','ativar','rotina','anuncio','C1','S1','A7','teste:tv:6');
  PERFORM public.t_ok(27, 'escopo "conjunto": OK só da campanha não basta', (r->>'teria_bloqueado')::boolean, r::text);

  PERFORM set_config('request.jwt.claim.role', 'authenticated', false);
  PERFORM public.garantia_config_alterar('{"ok_escopo_minimo":"campanha","trava_ligada":true}', 'teste: ligar a trava no banco local');
  PERFORM set_config('request.jwt.claim.role', 'service_role', false);
  r := public.ads_trava_verificar('00000000-0000-0000-0000-0000000000a1','ativar','rotina','anuncio','C2','S2','A2','teste:tv:7');
  PERFORM public.t_ok(28, 'trava ligada: sem OK => NÃO permite', NOT (r->>'permitido')::boolean AND (r->>'trava_ligada')::boolean, r::text);

  PERFORM set_config('request.jwt.claim.role', 'authenticated', false);
  PERFORM public.garantia_config_alterar('{"trava_ligada":false}', 'teste: desligar de volta no banco local');
  PERFORM public.t_ok(29, 'histórico guarda cada mudança e a trava termina desligada',
    (SELECT count(*) FROM public.garantia_config_historico) = 3
    AND NOT (SELECT trava_ligada FROM public.garantia_config) AND (SELECT ok_escopo_minimo FROM public.garantia_config) = 'campanha');
END $$;

-- 30. Revogação: depois de revogado, o OK não cobre mais.
SELECT set_config('request.jwt.claim.role', 'service_role', false);
SELECT public.ads_revogar_aprovacao((SELECT id FROM public.ads_aprovacoes WHERE idempotency_key = 'teste:a:okC1'),
  now(), 'whatsapp', 'cliente pediu para parar a campanha C1', 'teste:a:revC1');
SELECT public.t_ok(30, 'OK revogado deixa de cobrir',
  (r->>'teria_bloqueado')::boolean, r::text)
FROM (SELECT public.ads_trava_verificar('00000000-0000-0000-0000-0000000000a1','ativar','rotina','anuncio','C1','S1','A1','teste:tv:8') r) x;

-- 31-37. Motor em sombra, novembro/2026, "agora" = 01/12 08:00 SP.
CREATE TEMP TABLE s_a AS SELECT * FROM public.garantia_sombra_cliente('00000000-0000-0000-0000-0000000000a1','2026-11-15','2026-12-01 08:00-03');
SELECT public.t_ok(31, 'A: início cumprido (pagou 30/10, abriu 05/11 dentro dos 3 dias úteis)',
  situacao = 'cumprido', detalhe::text) FROM s_a WHERE item = 'inicio_operacao';
SELECT public.t_ok(32, 'A: relatório falhou em 16/11 (atrasado) e 23/11 (sem conteúdo mínimo)',
  situacao = 'falhou' AND jsonb_array_length(detalhe->'falhas') = 2
  AND detalhe->'falhas'->0->>'falha' = 'nao_publicado' AND detalhe->'falhas'->1->>'falha' = 'sem_conteudo_minimo', detalhe::text)
FROM s_a WHERE item = 'relatorio_segunda';
SELECT public.t_ok(33, 'A: criativo cumprido (entrega em 13 dias; próximo prazo em dezembro)',
  situacao = 'cumprido', detalhe::text) FROM s_a WHERE item = 'criativo_novo';
SELECT public.t_ok(34, 'A: anúncio A2 ativo sem OK => aprovação falhou',
  situacao = 'falhou' AND (detalhe->>'ativos_sem_ok')::int = 1, detalhe::text) FROM s_a WHERE item = 'aprovacao_anuncio';
SELECT public.t_ok(35, 'A: total da sombra 10% (1 item) + 50% (sem OK) = 60%, não cobrado',
  credito_teria_pct = 60 AND (detalhe->>'cobrado')::boolean = false, credito_teria_pct::text) FROM s_a WHERE item = 'total';
SELECT public.t_ok(36, 'B: não abriu em 3 dias úteis => início falhou, 10%',
  bool_and(CASE item WHEN 'inicio_operacao' THEN situacao = 'falhou'
                     WHEN 'relatorio_segunda' THEN situacao = 'sem_dado'
                     WHEN 'total' THEN credito_teria_pct = 10 ELSE true END), string_agg(item||'='||situacao, ', '))
FROM public.garantia_sombra_cliente('00000000-0000-0000-0000-0000000000b1','2026-11-01','2026-12-01 08:00-03');
SELECT public.t_ok(37, 'C (dispensada): anúncio sem OK conta como falha na sombra',
  situacao = 'falhou', detalhe::text)
FROM public.garantia_sombra_cliente('00000000-0000-0000-0000-0000000000c1','2026-11-01','2026-12-01 08:00-03') WHERE item = 'aprovacao_anuncio';

-- 38. Anulação: o evento anulado sai da conta (relatório de 09/11 anulado => 3 falhas).
SELECT public.garantia_anular_evento((SELECT id FROM public.garantia_eventos WHERE idempotency_key = 'teste:a:rel09'),
  'publicado no cliente errado', 'teste:a:anula09');
SELECT public.t_ok(38, 'evento anulado não conta (e o original continua guardado)',
  jsonb_array_length(s.detalhe->'falhas') = 3 AND (SELECT count(*) FROM public.garantia_eventos WHERE idempotency_key = 'teste:a:rel09') = 1,
  s.detalhe::text)
FROM public.garantia_sombra_cliente('00000000-0000-0000-0000-0000000000a1','2026-11-15','2026-12-01 08:00-03') s WHERE s.item = 'relatorio_segunda';

-- 39. Criativo: sem entrega por mais de 15 dias => falha com o prazo perdido.
SELECT public.t_ok(39, 'D: operação desde 01/11 sem criativo => 1 prazo perdido em novembro (16/11)',
  situacao = 'falhou' AND jsonb_array_length(detalhe->'falhas') = 1, detalhe::text)
FROM public.garantia_sombra_cliente('00000000-0000-0000-0000-0000000000d1','2026-11-01','2026-12-01 08:00-03') WHERE item = 'criativo_novo';

-- 40. A sombra roda numa transação SÓ LEITURA (prova de que não escreve) e não mexe em billing.
DO $$ BEGIN
  PERFORM public.t_ok(40, 'sombra do mês lista os 4 clientes com registro',
    (SELECT count(DISTINCT client_id) FROM public.garantia_sombra_mes('2026-11-01','2026-12-01 08:00-03')) = 4);
END $$;
BEGIN TRANSACTION READ ONLY;
SELECT count(*) FROM public.garantia_sombra_mes('2026-11-01','2026-12-01 08:00-03');
COMMIT;
SELECT public.t_ok(41, 'sombra roda em transação READ ONLY e billing fica igual',
  (SELECT count(*) FROM public.billing) = 1 AND (SELECT status FROM public.billing) = 'paid');

-- 42–44. Chave de idempotência presa ao mesmo cliente (revisão própria, 07/12).
SELECT set_config('request.jwt.claim.role', 'service_role', false);
SET ROLE service_role;
DO $$ BEGIN
  BEGIN PERFORM public.garantia_registrar_evento('00000000-0000-0000-0000-0000000000b1','operacao_iniciada','2026-11-06 15:00-03','painel','teste:a:op');
    PERFORM public.t_ok(42, 'chave de evento reusada para outro cliente é recusada', false);
  EXCEPTION WHEN unique_violation THEN PERFORM public.t_ok(42, 'chave de evento reusada para outro cliente é recusada', true); END;
  BEGIN PERFORM public.ads_registrar_aprovacao('00000000-0000-0000-0000-0000000000b1','campanha','2026-11-10 09:00-03','portal','teste:a:okC1', p_meta_campaign_id => 'C1');
    PERFORM public.t_ok(43, 'chave de aprovação reusada para outro cliente é recusada', false);
  EXCEPTION WHEN unique_violation THEN PERFORM public.t_ok(43, 'chave de aprovação reusada para outro cliente é recusada', true); END;
  BEGIN PERFORM public.ads_trava_verificar('00000000-0000-0000-0000-0000000000b1','ativar','rotina','anuncio','C2','S2','A2','teste:tv:1');
    PERFORM public.t_ok(44, 'chave de decisão da trava reusada para outro cliente é recusada', false);
  EXCEPTION WHEN unique_violation THEN PERFORM public.t_ok(44, 'chave de decisão da trava reusada para outro cliente é recusada', true); END;
END $$;
RESET ROLE;

-- 45. Reativar o que NUNCA teve OK continua pedindo OK (só o que já foi aprovado dispensa OK novo).
SELECT set_config('request.jwt.claim.role', 'service_role', false);
SELECT public.t_ok(45, 'reativar anúncio que nunca teve OK => teria bloqueado',
  (r->>'teria_bloqueado')::boolean AND (r->>'permitido')::boolean AND r->>'motivo' = 'sem_ok_do_cliente', r::text)
FROM (SELECT public.ads_trava_verificar('00000000-0000-0000-0000-0000000000a1','reativar','rotina','anuncio','C2','S2','A2','teste:tv:45') r) x;

SELECT n, teste, ok, detalhe FROM public.t_res ORDER BY n;
