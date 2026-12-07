-- INF-22 (07/12/2026): OK do cliente por campanha / conjunto / anúncio, e a
-- trava que a Mesa Ads (inclusive a rotina) consulta antes de deixar algo ACTIVE.
--
-- A TRAVA NASCE DESLIGADA (garantia_config.trava_ligada = false). Desligada,
-- ads_trava_verificar sempre permite, mas registra "teria_bloqueado" quando
-- não havia OK — é isso que a sombra mede. Ligar só com OK do Almir.
-- Esta migration não chama a Meta e não muda nada em anúncio, verba ou conta.

-- ─── 1. OK do cliente (append-only) ────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.ads_aprovacoes (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id        uuid NOT NULL REFERENCES public.profiles(id),
  acao             text NOT NULL DEFAULT 'aprovar' CHECK (acao IN ('aprovar','revogar')),
  escopo           text CHECK (escopo IN ('campanha','conjunto','anuncio')),
  meta_campaign_id text,
  meta_adset_id    text,
  meta_ad_id       text,
  aprovado_em      timestamptz NOT NULL,          -- quando o cliente deu o OK (ou revogou)
  aprovado_por_cliente uuid,                      -- usuário do cliente, quando foi no portal
  canal            text NOT NULL CHECK (canal IN ('portal','whatsapp','email','presencial','outro')),
  prova            text,                           -- link/descrição da prova quando fora do portal
  revoga_aprovacao_id uuid REFERENCES public.ads_aprovacoes(id),
  registrado_em    timestamptz NOT NULL DEFAULT now(),
  registrado_por   uuid,
  idempotency_key  text UNIQUE,
  CONSTRAINT ads_aprovacoes_sem_futuro CHECK (aprovado_em <= registrado_em + interval '5 minutes'),
  CONSTRAINT ads_aprovacoes_alvo CHECK (
    acao = 'revogar' OR (
      (escopo = 'campanha' AND meta_campaign_id IS NOT NULL) OR
      (escopo = 'conjunto' AND meta_adset_id    IS NOT NULL) OR
      (escopo = 'anuncio'  AND meta_ad_id       IS NOT NULL))),
  CONSTRAINT ads_aprovacoes_revogacao CHECK ((acao = 'revogar') = (revoga_aprovacao_id IS NOT NULL)),
  CONSTRAINT ads_aprovacoes_prova_fora_do_portal CHECK (
    acao = 'revogar' OR canal = 'portal' OR length(btrim(coalesce(prova,''))) >= 5)
);
CREATE INDEX IF NOT EXISTS ads_aprovacoes_cliente_idx ON public.ads_aprovacoes (client_id, escopo, aprovado_em);
CREATE INDEX IF NOT EXISTS ads_aprovacoes_revoga_idx  ON public.ads_aprovacoes (revoga_aprovacao_id) WHERE revoga_aprovacao_id IS NOT NULL;

-- ─── 2. Cada consulta da trava (append-only) ───────────────────────────────
CREATE TABLE IF NOT EXISTS public.ads_trava_decisoes (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id        uuid NOT NULL REFERENCES public.profiles(id),
  acao             text NOT NULL CHECK (acao IN ('ativar','reativar','criar_ativo')),
  origem           text NOT NULL CHECK (origem IN ('rotina','equipe','laboratorio','mcp','outro')),
  nivel            text NOT NULL CHECK (nivel IN ('campanha','conjunto','anuncio')),
  meta_campaign_id text,
  meta_adset_id    text,
  meta_ad_id       text,
  trava_ligada     boolean NOT NULL,
  permitido        boolean NOT NULL,
  teria_bloqueado  boolean NOT NULL,
  motivo           text NOT NULL,
  aprovacao_id     uuid REFERENCES public.ads_aprovacoes(id),
  decidido_em      timestamptz NOT NULL DEFAULT now(),
  decidido_por     uuid,
  idempotency_key  text UNIQUE,
  CONSTRAINT ads_trava_decisoes_alvo CHECK (coalesce(meta_ad_id, meta_adset_id, meta_campaign_id) IS NOT NULL),
  CONSTRAINT ads_trava_decisoes_coerente CHECK (permitido OR (trava_ligada AND teria_bloqueado))
);
CREATE INDEX IF NOT EXISTS ads_trava_decisoes_cliente_idx ON public.ads_trava_decisoes (client_id, decidido_em);

CREATE OR REPLACE FUNCTION public.ads_aprovacoes_carimbar()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN NEW.registrado_em := now(); NEW.registrado_por := auth.uid(); RETURN NEW; END $$;
CREATE OR REPLACE FUNCTION public.ads_trava_decisoes_carimbar()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN NEW.decidido_em := now(); NEW.decidido_por := auth.uid(); RETURN NEW; END $$;

DROP TRIGGER IF EXISTS ads_aprovacoes_carimbo ON public.ads_aprovacoes;
CREATE TRIGGER ads_aprovacoes_carimbo BEFORE INSERT ON public.ads_aprovacoes
  FOR EACH ROW EXECUTE FUNCTION public.ads_aprovacoes_carimbar();
DROP TRIGGER IF EXISTS ads_trava_decisoes_carimbo ON public.ads_trava_decisoes;
CREATE TRIGGER ads_trava_decisoes_carimbo BEFORE INSERT ON public.ads_trava_decisoes
  FOR EACH ROW EXECUTE FUNCTION public.ads_trava_decisoes_carimbar();

DROP TRIGGER IF EXISTS ads_aprovacoes_imutavel ON public.ads_aprovacoes;
CREATE TRIGGER ads_aprovacoes_imutavel BEFORE UPDATE OR DELETE ON public.ads_aprovacoes
  FOR EACH ROW EXECUTE FUNCTION public.garantia_bloquear_alteracao();
DROP TRIGGER IF EXISTS ads_aprovacoes_sem_truncate ON public.ads_aprovacoes;
CREATE TRIGGER ads_aprovacoes_sem_truncate BEFORE TRUNCATE ON public.ads_aprovacoes
  FOR EACH STATEMENT EXECUTE FUNCTION public.garantia_bloquear_alteracao();
DROP TRIGGER IF EXISTS ads_trava_decisoes_imutavel ON public.ads_trava_decisoes;
CREATE TRIGGER ads_trava_decisoes_imutavel BEFORE UPDATE OR DELETE ON public.ads_trava_decisoes
  FOR EACH ROW EXECUTE FUNCTION public.garantia_bloquear_alteracao();
DROP TRIGGER IF EXISTS ads_trava_decisoes_sem_truncate ON public.ads_trava_decisoes;
CREATE TRIGGER ads_trava_decisoes_sem_truncate BEFORE TRUNCATE ON public.ads_trava_decisoes
  FOR EACH STATEMENT EXECUTE FUNCTION public.garantia_bloquear_alteracao();

-- ─── 3. Que OK cobre este alvo neste instante? ─────────────────────────────
-- Respeita ok_escopo_minimo: 'campanha' aceita OK de campanha, conjunto ou anúncio;
-- 'conjunto' aceita conjunto ou anúncio; 'anuncio' só anúncio.
-- p_depois_de: se informado, o OK precisa ser posterior (reativação com OK novo).
CREATE OR REPLACE FUNCTION public.ads_aprovacao_que_cobre(
  p_client_id uuid, p_campaign text, p_adset text, p_ad text, p_em timestamptz,
  p_depois_de timestamptz DEFAULT NULL)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  WITH cfg AS (SELECT ok_escopo_minimo FROM public.garantia_config WHERE id = 1)
  SELECT a.id
  FROM public.ads_aprovacoes a, cfg
  WHERE a.client_id = p_client_id
    AND a.acao = 'aprovar'
    AND a.aprovado_em <= p_em
    AND (p_depois_de IS NULL OR a.aprovado_em > p_depois_de)
    AND NOT EXISTS (SELECT 1 FROM public.ads_aprovacoes r
                    WHERE r.revoga_aprovacao_id = a.id AND r.aprovado_em <= p_em)
    AND (
      (a.escopo = 'anuncio'  AND p_ad IS NOT NULL       AND a.meta_ad_id = p_ad) OR
      (a.escopo = 'conjunto' AND cfg.ok_escopo_minimo IN ('campanha','conjunto')
                             AND p_adset IS NOT NULL    AND a.meta_adset_id = p_adset) OR
      (a.escopo = 'campanha' AND cfg.ok_escopo_minimo = 'campanha'
                             AND p_campaign IS NOT NULL AND a.meta_campaign_id = p_campaign))
  ORDER BY a.aprovado_em DESC
  LIMIT 1
$$;

-- ─── 4. RPC: registrar OK / revogação ──────────────────────────────────────
CREATE OR REPLACE FUNCTION public.ads_registrar_aprovacao(
  p_client_id uuid, p_escopo text, p_aprovado_em timestamptz, p_canal text, p_idempotency_key text,
  p_meta_campaign_id text DEFAULT NULL, p_meta_adset_id text DEFAULT NULL, p_meta_ad_id text DEFAULT NULL,
  p_prova text DEFAULT NULL, p_aprovado_por_cliente uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_id uuid;
BEGIN
  IF NOT public.garantia_pode_operar() THEN RAISE EXCEPTION 'sem_permissao' USING ERRCODE = '42501'; END IF;
  IF p_idempotency_key IS NULL OR length(btrim(p_idempotency_key)) < 8 THEN
    RAISE EXCEPTION 'idempotency_key obrigatória (mín. 8 caracteres)' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.ads_aprovacoes (client_id, acao, escopo, meta_campaign_id, meta_adset_id, meta_ad_id,
    aprovado_em, aprovado_por_cliente, canal, prova, idempotency_key)
  VALUES (p_client_id, 'aprovar', p_escopo, p_meta_campaign_id, p_meta_adset_id, p_meta_ad_id,
    p_aprovado_em, p_aprovado_por_cliente, p_canal, p_prova, p_idempotency_key)
  ON CONFLICT (idempotency_key) DO NOTHING
  RETURNING id INTO v_id;
  IF v_id IS NULL THEN
    SELECT a.id INTO v_id FROM public.ads_aprovacoes a
     WHERE a.idempotency_key = p_idempotency_key AND a.client_id = p_client_id AND a.acao = 'aprovar';
    IF v_id IS NULL THEN RAISE EXCEPTION 'idempotency_key já usada para outro cliente ou ação' USING ERRCODE = '23505'; END IF;
  END IF;
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.ads_revogar_aprovacao(
  p_aprovacao_id uuid, p_revogado_em timestamptz, p_canal text, p_prova text, p_idempotency_key text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_id uuid; o public.ads_aprovacoes%ROWTYPE;
BEGIN
  IF NOT public.garantia_pode_operar() THEN RAISE EXCEPTION 'sem_permissao' USING ERRCODE = '42501'; END IF;
  IF p_idempotency_key IS NULL OR length(btrim(p_idempotency_key)) < 8 THEN
    RAISE EXCEPTION 'idempotency_key obrigatória (mín. 8 caracteres)' USING ERRCODE = '22023';
  END IF;
  SELECT r.id INTO v_id FROM public.ads_aprovacoes r
   WHERE r.idempotency_key = p_idempotency_key AND r.revoga_aprovacao_id = p_aprovacao_id;
  IF v_id IS NOT NULL THEN RETURN v_id; END IF;
  SELECT * INTO o FROM public.ads_aprovacoes WHERE id = p_aprovacao_id AND acao = 'aprovar';
  IF NOT FOUND THEN RAISE EXCEPTION 'aprovação inexistente' USING ERRCODE = '22023'; END IF;
  INSERT INTO public.ads_aprovacoes (client_id, acao, escopo, meta_campaign_id, meta_adset_id, meta_ad_id,
    aprovado_em, canal, prova, revoga_aprovacao_id, idempotency_key)
  VALUES (o.client_id, 'revogar', o.escopo, o.meta_campaign_id, o.meta_adset_id, o.meta_ad_id,
    p_revogado_em, p_canal, p_prova, o.id, p_idempotency_key)
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

-- ─── 5. A trava: a Mesa Ads chama ANTES de escrever ACTIVE na Meta ─────────
-- Devolve {permitido, teria_bloqueado, trava_ligada, motivo, aprovacao_id, decisao_id}.
-- Desligada: permitido sempre true; teria_bloqueado diz o que aconteceria.
CREATE OR REPLACE FUNCTION public.ads_trava_verificar(
  p_client_id uuid, p_acao text, p_origem text, p_nivel text,
  p_meta_campaign_id text, p_meta_adset_id text, p_meta_ad_id text,
  p_idempotency_key text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  cfg public.garantia_config;
  d   public.ads_trava_decisoes%ROWTYPE;
  v_modo text; v_aprov uuid; v_motivo text; v_ultimo_ativo timestamptz; v_teria boolean;
BEGIN
  IF NOT public.garantia_pode_operar() THEN RAISE EXCEPTION 'sem_permissao' USING ERRCODE = '42501'; END IF;
  IF p_idempotency_key IS NOT NULL THEN
    SELECT * INTO d FROM public.ads_trava_decisoes WHERE idempotency_key = p_idempotency_key;
    IF FOUND AND d.client_id <> p_client_id THEN
      RAISE EXCEPTION 'idempotency_key já usada para outro cliente' USING ERRCODE = '23505';
    END IF;
    IF FOUND THEN
      RETURN jsonb_build_object('permitido', d.permitido, 'teria_bloqueado', d.teria_bloqueado,
        'trava_ligada', d.trava_ligada, 'motivo', d.motivo, 'aprovacao_id', d.aprovacao_id, 'decisao_id', d.id, 'repetido', true);
    END IF;
  END IF;
  SELECT * INTO cfg FROM public.garantia_config WHERE id = 1;
  SELECT modo_aprovacao_do_cliente INTO v_modo FROM public.profiles WHERE id = p_client_id;

  IF p_acao = 'reativar' AND cfg.reativar_exige_ok_novo AND p_meta_ad_id IS NOT NULL THEN
    SELECT max(ocorreu_em) INTO v_ultimo_ativo FROM public.garantia_eventos_validos
     WHERE client_id = p_client_id AND tipo = 'anuncio_ativo' AND meta_ad_id = p_meta_ad_id;
  END IF;

  v_aprov := public.ads_aprovacao_que_cobre(p_client_id, p_meta_campaign_id, p_meta_adset_id, p_meta_ad_id, now(), v_ultimo_ativo);

  IF v_aprov IS NOT NULL THEN
    v_teria := false; v_motivo := 'ok_do_cliente';
  ELSIF v_modo = 'dispensada' AND cfg.dispensada_isenta_anuncio THEN
    v_teria := false; v_motivo := 'cliente_dispensada_isento';
  ELSE
    v_teria := true;
    v_motivo := CASE WHEN v_ultimo_ativo IS NOT NULL THEN 'sem_ok_novo_para_reativar' ELSE 'sem_ok_do_cliente' END;
  END IF;

  INSERT INTO public.ads_trava_decisoes (client_id, acao, origem, nivel, meta_campaign_id, meta_adset_id, meta_ad_id,
    trava_ligada, permitido, teria_bloqueado, motivo, aprovacao_id, idempotency_key)
  VALUES (p_client_id, p_acao, p_origem, p_nivel, p_meta_campaign_id, p_meta_adset_id, p_meta_ad_id,
    cfg.trava_ligada, NOT (cfg.trava_ligada AND v_teria), v_teria, v_motivo, v_aprov, p_idempotency_key)
  ON CONFLICT (idempotency_key) DO NOTHING
  RETURNING * INTO d;
  IF NOT FOUND THEN
    -- Corrida com a mesma chave: vale a decisão que entrou primeiro.
    SELECT * INTO d FROM public.ads_trava_decisoes WHERE idempotency_key = p_idempotency_key AND client_id = p_client_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'idempotency_key já usada para outro cliente' USING ERRCODE = '23505'; END IF;
    RETURN jsonb_build_object('permitido', d.permitido, 'teria_bloqueado', d.teria_bloqueado,
      'trava_ligada', d.trava_ligada, 'motivo', d.motivo, 'aprovacao_id', d.aprovacao_id, 'decisao_id', d.id, 'repetido', true);
  END IF;

  RETURN jsonb_build_object('permitido', d.permitido, 'teria_bloqueado', d.teria_bloqueado,
    'trava_ligada', d.trava_ligada, 'motivo', d.motivo, 'aprovacao_id', d.aprovacao_id, 'decisao_id', d.id, 'repetido', false);
END $$;

-- ─── 6. RLS e permissões ───────────────────────────────────────────────────
ALTER TABLE public.ads_aprovacoes     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ads_trava_decisoes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ads_aprovacoes_staff_le ON public.ads_aprovacoes;
CREATE POLICY ads_aprovacoes_staff_le ON public.ads_aprovacoes FOR SELECT TO authenticated
  USING (public.is_staff(auth.uid()));
DROP POLICY IF EXISTS ads_trava_decisoes_staff_le ON public.ads_trava_decisoes;
CREATE POLICY ads_trava_decisoes_staff_le ON public.ads_trava_decisoes FOR SELECT TO authenticated
  USING (public.is_staff(auth.uid()));

REVOKE ALL ON public.ads_aprovacoes, public.ads_trava_decisoes FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.ads_aprovacoes, public.ads_trava_decisoes TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.ads_aprovacao_que_cobre(uuid,text,text,text,timestamptz,timestamptz) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.ads_registrar_aprovacao(uuid,text,timestamptz,text,text,text,text,text,text,uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.ads_revogar_aprovacao(uuid,timestamptz,text,text,text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.ads_trava_verificar(uuid,text,text,text,text,text,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ads_aprovacao_que_cobre(uuid,text,text,text,timestamptz,timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.ads_registrar_aprovacao(uuid,text,timestamptz,text,text,text,text,text,text,uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.ads_revogar_aprovacao(uuid,timestamptz,text,text,text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.ads_trava_verificar(uuid,text,text,text,text,text,text,text) TO authenticated, service_role;
