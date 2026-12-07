-- INF-22 (07/12/2026): esqueleto do motor de crédito EM SOMBRA.
-- Só mede: funções STABLE (o Postgres recusa INSERT/UPDATE/DELETE dentro delas).
-- Não lê nem escreve billing, financial_* ou qualquer fatura; não avisa cliente.
-- O "credito_teria_pct" é o que a regra da v4 daria se valesse — não é cobrado.

-- Conteúdo mínimo do relatório de segunda (payload do evento):
--   conversas (número), custo_por_conversa (número; pode ser null se conversas = 0),
--   decisoes: lista com ao menos 1 item {o_que, porque} (o que foi cortado ou reforçado, e por quê).
CREATE OR REPLACE FUNCTION public.garantia_relatorio_conteudo_ok(p jsonb)
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT coalesce(
       jsonb_typeof(p->'conversas') = 'number'
   AND (jsonb_typeof(p->'custo_por_conversa') = 'number'
        OR ((p->'custo_por_conversa') IS NULL OR jsonb_typeof(p->'custo_por_conversa') = 'null')
           AND (p->>'conversas')::numeric = 0)
   AND jsonb_typeof(p->'decisoes') = 'array'
   AND jsonb_array_length(p->'decisoes') >= 1
   AND NOT EXISTS (
         SELECT 1 FROM jsonb_array_elements(p->'decisoes') x
         WHERE jsonb_typeof(x) <> 'object'
            OR length(btrim(coalesce(x->>'o_que',''))) = 0
            OR length(btrim(coalesce(x->>'porque',''))) = 0), false)
$$;

-- Prazo do relatório da semana que começa na segunda p_segunda:
-- a própria segunda, ou o próximo dia útil se ela for feriado, na hora limite (SP).
CREATE OR REPLACE FUNCTION public.garantia_prazo_relatorio(p_segunda date)
RETURNS timestamptz LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT ((CASE WHEN NOT c.relatorio_feriado_adia OR public.garantia_dia_util(p_segunda) THEN p_segunda
                ELSE public.garantia_somar_dias_uteis(p_segunda, 1) END)
          + c.relatorio_hora_limite)::timestamp AT TIME ZONE 'America/Sao_Paulo'
  FROM public.garantia_config c WHERE c.id = 1
$$;

-- Sombra de UM cliente em UM mês (qualquer dia do mês serve em p_mes).
-- situacao: cumprido | falhou | em_andamento | sem_dado | nao_se_aplica
CREATE OR REPLACE FUNCTION public.garantia_sombra_cliente(
  p_client_id uuid, p_mes date, p_agora timestamptz DEFAULT now())
RETURNS TABLE (item text, situacao text, credito_teria_pct numeric, detalhe jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  cfg public.garantia_config;
  mes_ini date := date_trunc('month', p_mes)::date;
  mes_fim date := (date_trunc('month', p_mes) + interval '1 month - 1 day')::date;
  t_ini timestamptz := mes_ini::timestamp AT TIME ZONE 'America/Sao_Paulo';
  t_fim timestamptz;
  ate   timestamptz;
  v_pag timestamptz; v_op timestamptz; v_prazo_dia date; v_prazo timestamptz;
  s_inicio text; s_rel text; s_cri text; s_apr text;
  d_inicio jsonb := '{}'; d_rel jsonb := '[]'; d_cri jsonb := '[]'; d_apr jsonb := '{}';
  seg date; lim timestamptz; ok boolean; achou boolean; pendente boolean := false; avaliadas int := 0;
  prev timestamptz; passo interval; r record;
  n_bloq int; n_sem_ok int; n_atividade int; falhas int := 0; pct_itens numeric; pct_total numeric;
BEGIN
  IF NOT public.garantia_pode_operar() THEN RAISE EXCEPTION 'sem_permissao' USING ERRCODE = '42501'; END IF;
  SELECT * INTO cfg FROM public.garantia_config WHERE id = 1;
  t_fim := public.garantia_fim_do_dia_sp(mes_fim);
  ate   := least(t_fim, p_agora);
  passo := make_interval(days => cfg.criativo_intervalo_dias);

  SELECT min(ocorreu_em) INTO v_pag FROM public.garantia_eventos_validos
   WHERE client_id = p_client_id AND tipo = 'pagamento_confirmado';
  SELECT min(ocorreu_em) INTO v_op FROM public.garantia_eventos_validos
   WHERE client_id = p_client_id AND tipo = 'operacao_iniciada';

  -- 1. Início: abertura até o fim do N-ésimo dia útil depois do 1º pagamento.
  IF v_pag IS NULL THEN
    s_inicio := 'sem_dado'; d_inicio := jsonb_build_object('falta', 'pagamento_confirmado');
  ELSE
    v_prazo_dia := public.garantia_somar_dias_uteis(public.garantia_dia_sp(v_pag), cfg.inicio_dias_uteis);
    v_prazo := public.garantia_fim_do_dia_sp(v_prazo_dia);
    d_inicio := jsonb_build_object('pagamento_em', v_pag, 'prazo_ate', v_prazo, 'operacao_iniciada_em', v_op);
    IF v_prazo_dia NOT BETWEEN mes_ini AND mes_fim THEN s_inicio := 'nao_se_aplica';
    ELSIF v_op IS NOT NULL AND v_op <= v_prazo THEN s_inicio := 'cumprido';
    ELSIF p_agora <= v_prazo THEN s_inicio := 'em_andamento';
    ELSE s_inicio := 'falhou';
    END IF;
  END IF;

  -- 2. Relatório de segunda: uma publicação por segunda depois do início da operação.
  IF v_op IS NULL THEN
    s_rel := 'sem_dado';
  ELSE
    FOR seg IN SELECT g::date FROM generate_series(mes_ini, mes_fim, interval '1 day') g
               WHERE extract(isodow FROM g) = 1 AND g::date > public.garantia_dia_sp(v_op) LOOP
      lim := public.garantia_prazo_relatorio(seg);
      IF lim > p_agora THEN pendente := true; CONTINUE; END IF;
      avaliadas := avaliadas + 1;
      SELECT count(*) > 0, bool_or(NOT cfg.relatorio_exige_conteudo OR public.garantia_relatorio_conteudo_ok(e.payload))
        INTO achou, ok
        FROM public.garantia_eventos_validos e
       WHERE e.client_id = p_client_id AND e.tipo = 'relatorio_segunda_publicado'
         AND e.ocorreu_em >= (seg::timestamp AT TIME ZONE 'America/Sao_Paulo') AND e.ocorreu_em <= lim;
      IF NOT coalesce(achou, false) THEN
        d_rel := d_rel || jsonb_build_object('segunda', seg, 'prazo', lim, 'falha', 'nao_publicado');
      ELSIF NOT coalesce(ok, false) THEN
        d_rel := d_rel || jsonb_build_object('segunda', seg, 'prazo', lim, 'falha', 'sem_conteudo_minimo');
      END IF;
      achou := NULL; ok := NULL;
    END LOOP;
    s_rel := CASE WHEN jsonb_array_length(d_rel) > 0 THEN 'falhou'
                  WHEN pendente THEN 'em_andamento'
                  WHEN avaliadas > 0 THEN 'cumprido'
                  ELSE 'nao_se_aplica' END;
  END IF;

  -- 3. Criativo novo: entre o início (ou a entrega anterior) e a próxima entrega,
  -- no máximo N dias. Depois de um prazo perdido, o relógio recomeça no prazo perdido.
  IF v_op IS NULL THEN
    s_cri := 'sem_dado';
  ELSIF v_op > ate THEN
    s_cri := 'nao_se_aplica';
  ELSE
    prev := v_op;
    FOR r IN SELECT e.ocorreu_em AS em FROM public.garantia_eventos_validos e
             WHERE e.client_id = p_client_id AND e.tipo = 'criativo_entregue'
               AND e.ocorreu_em > v_op AND e.ocorreu_em <= ate ORDER BY e.ocorreu_em LOOP
      WHILE prev + passo < r.em LOOP
        IF prev + passo >= t_ini THEN d_cri := d_cri || jsonb_build_object('prazo', prev + passo, 'falha', 'sem_entrega'); END IF;
        prev := prev + passo;
      END LOOP;
      prev := r.em;
    END LOOP;
    WHILE prev + passo < ate LOOP
      IF prev + passo >= t_ini THEN d_cri := d_cri || jsonb_build_object('prazo', prev + passo, 'falha', 'sem_entrega'); END IF;
      prev := prev + passo;
    END LOOP;
    s_cri := CASE WHEN jsonb_array_length(d_cri) > 0 THEN 'falhou'
                  WHEN prev + passo <= t_fim THEN 'em_andamento'
                  ELSE 'cumprido' END;
    IF s_cri = 'em_andamento' AND p_agora >= t_fim THEN s_cri := 'cumprido'; END IF;
  END IF;

  -- 4. Aprovação: algo ficou (ou ficaria) ACTIVE sem OK do cliente.
  SELECT count(*) FILTER (WHERE teria_bloqueado), count(*) INTO n_bloq, n_atividade
    FROM public.ads_trava_decisoes
   WHERE client_id = p_client_id AND decidido_em >= t_ini AND decidido_em <= ate;
  SELECT count(*) INTO n_sem_ok FROM public.garantia_eventos_validos e
   WHERE e.client_id = p_client_id AND e.tipo = 'anuncio_ativo'
     AND e.ocorreu_em >= t_ini AND e.ocorreu_em <= ate
     AND public.ads_aprovacao_que_cobre(e.client_id, e.meta_campaign_id, e.meta_adset_id, e.meta_ad_id, e.ocorreu_em) IS NULL
     AND NOT (cfg.dispensada_isenta_anuncio AND EXISTS (
           SELECT 1 FROM public.profiles p WHERE p.id = e.client_id AND p.modo_aprovacao_do_cliente = 'dispensada'));
  n_atividade := n_atividade + (SELECT count(*) FROM public.garantia_eventos_validos e
     WHERE e.client_id = p_client_id AND e.tipo = 'anuncio_ativo' AND e.ocorreu_em >= t_ini AND e.ocorreu_em <= ate);
  d_apr := jsonb_build_object('trava_teria_bloqueado', n_bloq, 'ativos_sem_ok', n_sem_ok, 'trava_ligada', cfg.trava_ligada);
  s_apr := CASE WHEN n_bloq + n_sem_ok > 0 THEN 'falhou' WHEN n_atividade > 0 THEN 'cumprido' ELSE 'nao_se_aplica' END;

  -- Crédito que TERIA sido (não cobrado).
  falhas := (s_inicio = 'falhou')::int + (s_rel = 'falhou')::int + (s_cri = 'falhou')::int;
  pct_itens := least(falhas * cfg.sombra_pct_por_item, cfg.sombra_teto_itens_pct);
  pct_total := least(pct_itens + CASE WHEN s_apr = 'falhou' THEN cfg.sombra_pct_sem_aprovacao ELSE 0 END, 100);

  item := 'inicio_operacao';   situacao := s_inicio; credito_teria_pct := CASE WHEN s_inicio = 'falhou' THEN cfg.sombra_pct_por_item ELSE 0 END; detalhe := d_inicio; RETURN NEXT;
  item := 'relatorio_segunda'; situacao := s_rel;    credito_teria_pct := CASE WHEN s_rel = 'falhou' THEN cfg.sombra_pct_por_item ELSE 0 END;    detalhe := jsonb_build_object('falhas', d_rel); RETURN NEXT;
  item := 'criativo_novo';     situacao := s_cri;    credito_teria_pct := CASE WHEN s_cri = 'falhou' THEN cfg.sombra_pct_por_item ELSE 0 END;    detalhe := jsonb_build_object('falhas', d_cri); RETURN NEXT;
  item := 'aprovacao_anuncio'; situacao := s_apr;    credito_teria_pct := CASE WHEN s_apr = 'falhou' THEN cfg.sombra_pct_sem_aprovacao ELSE 0 END; detalhe := d_apr; RETURN NEXT;
  item := 'total';             situacao := 'sombra'; credito_teria_pct := pct_total;
  detalhe := jsonb_build_object('mes', mes_ini, 'itens_falhos', falhas, 'teto_itens_pct', cfg.sombra_teto_itens_pct,
    'modo', 'sombra', 'cobrado', false, 'definicoes_aprovadas_em', cfg.definicoes_aprovadas_em, 'definicoes_nota', cfg.definicoes_nota);
  RETURN NEXT;
END $$;

-- Sombra do mês para todos os clientes que já têm algum registro.
CREATE OR REPLACE FUNCTION public.garantia_sombra_mes(p_mes date, p_agora timestamptz DEFAULT now())
RETURNS TABLE (client_id uuid, item text, situacao text, credito_teria_pct numeric, detalhe jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE c uuid;
BEGIN
  IF NOT public.garantia_pode_operar() THEN RAISE EXCEPTION 'sem_permissao' USING ERRCODE = '42501'; END IF;
  FOR c IN SELECT x.client_id FROM (
             SELECT e.client_id FROM public.garantia_eventos e
             UNION SELECT a.client_id FROM public.ads_aprovacoes a
             UNION SELECT d.client_id FROM public.ads_trava_decisoes d) x ORDER BY 1 LOOP
    RETURN QUERY SELECT c, s.item, s.situacao, s.credito_teria_pct, s.detalhe
                 FROM public.garantia_sombra_cliente(c, p_mes, p_agora) s;
  END LOOP;
END $$;

REVOKE ALL ON FUNCTION public.garantia_sombra_cliente(uuid,date,timestamptz) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.garantia_sombra_mes(date,timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.garantia_sombra_cliente(uuid,date,timestamptz) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.garantia_sombra_mes(date,timestamptz) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.garantia_relatorio_conteudo_ok(jsonb) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.garantia_prazo_relatorio(date) TO authenticated, service_role;
