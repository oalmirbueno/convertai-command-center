-- INF-22 (07/12/2026): registros imutáveis da oferta v4 ("Compromisso de Entrega").
-- Lança SEM crédito na fatura. Estas tabelas só registram; o motor em sombra
-- (20261207110200) só mede. Nada aqui lê ou escreve billing / financial_*.
--
-- Definições (PROPOSTA.md, INF-22) ficam em parâmetros de garantia_config,
-- não em código: mudar uma regra é um UPDATE auditado, não uma migration.
-- Definições aprovadas pelo Almir via Jori em 04/12/2026 17:07 (America/Sao_Paulo).

-- ─── 1. Parâmetros (linha única) ───────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.garantia_config (
  id                         smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  -- Início: relógio começa no dia útil seguinte ao 1º pagamento.
  inicio_dias_uteis          integer  NOT NULL DEFAULT 3  CHECK (inicio_dias_uteis BETWEEN 1 AND 30),
  -- Relatório de segunda: publicado no painel até esta hora (America/Sao_Paulo).
  relatorio_hora_limite      time     NOT NULL DEFAULT '18:00',
  relatorio_exige_conteudo   boolean  NOT NULL DEFAULT true,
  -- Segunda que é feriado: false (aprovado) = prazo continua segunda 18:00;
  -- true = passa para o próximo dia útil, mesma hora.
  relatorio_feriado_adia     boolean  NOT NULL DEFAULT false,
  -- Criativo novo: intervalo máximo entre entregas registradas no painel.
  criativo_intervalo_dias    integer  NOT NULL DEFAULT 15 CHECK (criativo_intervalo_dias BETWEEN 1 AND 90),
  -- Trava de aprovação por anúncio. NASCE DESLIGADA. Ligar só com OK do Almir.
  trava_ligada               boolean  NOT NULL DEFAULT false,
  -- Escopo de OK aceito (PROPOSTA: OK por campanha ou conjunto vale para as variações):
  -- 'campanha' (padrão) aceita OK da campanha, do conjunto ou do anúncio;
  -- 'conjunto' exige OK no conjunto ou no anúncio; 'anuncio', só no anúncio.
  ok_escopo_minimo           text     NOT NULL DEFAULT 'campanha' CHECK (ok_escopo_minimo IN ('campanha','conjunto','anuncio')),
  reativar_exige_ok_novo     boolean  NOT NULL DEFAULT false,
  dispensada_isenta_anuncio  boolean  NOT NULL DEFAULT false,
  -- Percentuais da v4: SÓ para a sombra mostrar. Não geram lançamento.
  sombra_pct_por_item        numeric(5,2) NOT NULL DEFAULT 10 CHECK (sombra_pct_por_item  BETWEEN 0 AND 100),
  sombra_teto_itens_pct      numeric(5,2) NOT NULL DEFAULT 40 CHECK (sombra_teto_itens_pct BETWEEN 0 AND 100),
  sombra_pct_sem_aprovacao   numeric(5,2) NOT NULL DEFAULT 50 CHECK (sombra_pct_sem_aprovacao BETWEEN 0 AND 100),
  definicoes_aprovadas_em    timestamptz,
  definicoes_nota            text,
  atualizado_em              timestamptz NOT NULL DEFAULT now(),
  atualizado_por             uuid
);
INSERT INTO public.garantia_config (id, definicoes_aprovadas_em, definicoes_nota)
VALUES (1, '2026-12-04 17:07-03', 'aprovado pelo Almir via Jori')
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.garantia_config_historico (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  alterado_em timestamptz NOT NULL DEFAULT now(),
  alterado_por uuid,
  motivo      text NOT NULL,
  antes       jsonb NOT NULL,
  depois      jsonb NOT NULL
);

-- ─── 2. Feriados nacionais (dias úteis) ────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.garantia_feriados (
  dia  date PRIMARY KEY,
  nome text NOT NULL
);
INSERT INTO public.garantia_feriados (dia, nome) VALUES
  ('2026-01-01','Confraternização Universal'), ('2026-04-03','Sexta-feira Santa'),
  ('2026-04-21','Tiradentes'), ('2026-05-01','Dia do Trabalho'),
  ('2026-09-07','Independência'), ('2026-10-12','Nossa Senhora Aparecida'),
  ('2026-11-02','Finados'), ('2026-11-15','Proclamação da República'),
  ('2026-11-20','Consciência Negra'), ('2026-12-25','Natal'),
  ('2027-01-01','Confraternização Universal'), ('2027-03-26','Sexta-feira Santa'),
  ('2027-04-21','Tiradentes'), ('2027-05-01','Dia do Trabalho'),
  ('2027-09-07','Independência'), ('2027-10-12','Nossa Senhora Aparecida'),
  ('2027-11-02','Finados'), ('2027-11-15','Proclamação da República'),
  ('2027-11-20','Consciência Negra'), ('2027-12-25','Natal')
ON CONFLICT (dia) DO NOTHING;

CREATE OR REPLACE FUNCTION public.garantia_dia_util(p_dia date)
RETURNS boolean LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT extract(isodow FROM p_dia) < 6
     AND NOT EXISTS (SELECT 1 FROM public.garantia_feriados f WHERE f.dia = p_dia)
$$;

-- O n-ésimo dia útil DEPOIS de p_dia (p_dia não conta).
CREATE OR REPLACE FUNCTION public.garantia_somar_dias_uteis(p_dia date, p_n integer)
RETURNS date LANGUAGE plpgsql STABLE SET search_path = public AS $$
DECLARE d date := p_dia; faltam integer := greatest(p_n, 0);
BEGIN
  WHILE faltam > 0 LOOP
    d := d + 1;
    IF public.garantia_dia_util(d) THEN faltam := faltam - 1; END IF;
  END LOOP;
  RETURN d;
END $$;

CREATE OR REPLACE FUNCTION public.garantia_dia_sp(p_ts timestamptz)
RETURNS date LANGUAGE sql IMMUTABLE AS $$ SELECT (p_ts AT TIME ZONE 'America/Sao_Paulo')::date $$;

-- Fim do dia (23:59:59.999999) em São Paulo, como timestamptz.
CREATE OR REPLACE FUNCTION public.garantia_fim_do_dia_sp(p_dia date)
RETURNS timestamptz LANGUAGE sql IMMUTABLE AS $$
  SELECT ((p_dia + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo') - interval '1 microsecond'
$$;

-- ─── 3. Eventos imutáveis (append-only) ────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.garantia_eventos (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id        uuid NOT NULL REFERENCES public.profiles(id),
  tipo             text NOT NULL CHECK (tipo IN (
                     'pagamento_confirmado',        -- 1º pagamento (marco do relógio de início)
                     'operacao_iniciada',           -- abertura da operação
                     'relatorio_segunda_publicado', -- relatório de segunda no portal
                     'criativo_entregue',           -- criativo novo entregue no painel
                     'anuncio_ativo')),             -- algo ficou ACTIVE na Meta
  ocorreu_em       timestamptz NOT NULL,            -- quando o fato aconteceu
  registrado_em    timestamptz NOT NULL DEFAULT now(),
  registrado_por   uuid,
  origem           text NOT NULL CHECK (origem IN ('painel','mcp','mesa_ads','rotina','laboratorio','sistema','backfill')),
  referencia_tabela text,
  referencia_id    text,
  meta_campaign_id text,
  meta_adset_id    text,
  meta_ad_id       text,
  payload          jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(payload) = 'object'),
  -- Correção sem apagar: uma linha nova anula a antiga (e, se for o caso, outra linha registra o certo).
  anula_evento_id  uuid REFERENCES public.garantia_eventos(id),
  motivo           text,
  idempotency_key  text UNIQUE,
  CONSTRAINT garantia_eventos_sem_futuro CHECK (ocorreu_em <= registrado_em + interval '5 minutes'),
  CONSTRAINT garantia_eventos_anulacao_tem_motivo CHECK (anula_evento_id IS NULL OR length(btrim(coalesce(motivo,''))) >= 5),
  CONSTRAINT garantia_eventos_backfill_tem_motivo CHECK (origem <> 'backfill' OR length(btrim(coalesce(motivo,''))) >= 5),
  CONSTRAINT garantia_eventos_relatorio_tem_ref CHECK (tipo <> 'relatorio_segunda_publicado' OR anula_evento_id IS NOT NULL OR referencia_id IS NOT NULL),
  CONSTRAINT garantia_eventos_anuncio_tem_alvo CHECK (tipo <> 'anuncio_ativo' OR anula_evento_id IS NOT NULL
                     OR coalesce(meta_ad_id, meta_adset_id, meta_campaign_id) IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS garantia_eventos_cliente_tipo_idx ON public.garantia_eventos (client_id, tipo, ocorreu_em);
CREATE INDEX IF NOT EXISTS garantia_eventos_anula_idx ON public.garantia_eventos (anula_evento_id) WHERE anula_evento_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS garantia_eventos_ad_idx ON public.garantia_eventos (client_id, meta_ad_id) WHERE meta_ad_id IS NOT NULL;

-- Carimbo do servidor: quem insere não escolhe registrado_em nem registrado_por.
CREATE OR REPLACE FUNCTION public.garantia_carimbar()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW.registrado_em := now();
  NEW.registrado_por := auth.uid();
  RETURN NEW;
END $$;

-- Append-only: vale para qualquer papel, inclusive service_role.
CREATE OR REPLACE FUNCTION public.garantia_bloquear_alteracao()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'append_only: % não aceita %; registre uma linha nova (anulação/correção).', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'P0001';
END $$;

DROP TRIGGER IF EXISTS garantia_eventos_carimbo ON public.garantia_eventos;
CREATE TRIGGER garantia_eventos_carimbo BEFORE INSERT ON public.garantia_eventos
  FOR EACH ROW EXECUTE FUNCTION public.garantia_carimbar();
DROP TRIGGER IF EXISTS garantia_eventos_imutavel ON public.garantia_eventos;
CREATE TRIGGER garantia_eventos_imutavel BEFORE UPDATE OR DELETE ON public.garantia_eventos
  FOR EACH ROW EXECUTE FUNCTION public.garantia_bloquear_alteracao();
DROP TRIGGER IF EXISTS garantia_eventos_sem_truncate ON public.garantia_eventos;
CREATE TRIGGER garantia_eventos_sem_truncate BEFORE TRUNCATE ON public.garantia_eventos
  FOR EACH STATEMENT EXECUTE FUNCTION public.garantia_bloquear_alteracao();

DROP TRIGGER IF EXISTS garantia_config_historico_imutavel ON public.garantia_config_historico;
CREATE TRIGGER garantia_config_historico_imutavel BEFORE UPDATE OR DELETE ON public.garantia_config_historico
  FOR EACH ROW EXECUTE FUNCTION public.garantia_bloquear_alteracao();
DROP TRIGGER IF EXISTS garantia_config_historico_sem_truncate ON public.garantia_config_historico;
CREATE TRIGGER garantia_config_historico_sem_truncate BEFORE TRUNCATE ON public.garantia_config_historico
  FOR EACH STATEMENT EXECUTE FUNCTION public.garantia_bloquear_alteracao();

-- A config não some e só muda pela RPC (que grava histórico).
DROP TRIGGER IF EXISTS garantia_config_sem_delete ON public.garantia_config;
CREATE TRIGGER garantia_config_sem_delete BEFORE DELETE ON public.garantia_config
  FOR EACH ROW EXECUTE FUNCTION public.garantia_bloquear_alteracao();
DROP TRIGGER IF EXISTS garantia_config_sem_truncate ON public.garantia_config;
CREATE TRIGGER garantia_config_sem_truncate BEFORE TRUNCATE ON public.garantia_config
  FOR EACH STATEMENT EXECUTE FUNCTION public.garantia_bloquear_alteracao();

-- Evento valendo = não é anulação e não foi anulado.
CREATE OR REPLACE VIEW public.garantia_eventos_validos
WITH (security_invoker = true) AS
SELECT e.*
FROM public.garantia_eventos e
WHERE e.anula_evento_id IS NULL
  AND NOT EXISTS (SELECT 1 FROM public.garantia_eventos a WHERE a.anula_evento_id = e.id);

-- ─── 4. Quem pode: staff ou service_role ───────────────────────────────────
CREATE OR REPLACE FUNCTION public.garantia_pode_operar()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT coalesce(auth.role() = 'service_role', false)
      OR coalesce(public.is_staff(auth.uid()), false)
$$;

-- ─── 5. RPC: registrar evento (idempotente) ────────────────────────────────
CREATE OR REPLACE FUNCTION public.garantia_registrar_evento(
  p_client_id uuid, p_tipo text, p_ocorreu_em timestamptz, p_origem text,
  p_idempotency_key text,
  p_referencia_tabela text DEFAULT NULL, p_referencia_id text DEFAULT NULL,
  p_meta_campaign_id text DEFAULT NULL, p_meta_adset_id text DEFAULT NULL, p_meta_ad_id text DEFAULT NULL,
  p_payload jsonb DEFAULT '{}'::jsonb, p_motivo text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_id uuid;
BEGIN
  IF NOT public.garantia_pode_operar() THEN
    RAISE EXCEPTION 'sem_permissao' USING ERRCODE = '42501';
  END IF;
  IF p_idempotency_key IS NULL OR length(btrim(p_idempotency_key)) < 8 THEN
    RAISE EXCEPTION 'idempotency_key obrigatória (mín. 8 caracteres)' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.garantia_eventos (client_id, tipo, ocorreu_em, origem, referencia_tabela, referencia_id,
    meta_campaign_id, meta_adset_id, meta_ad_id, payload, motivo, idempotency_key)
  VALUES (p_client_id, p_tipo, p_ocorreu_em, p_origem, p_referencia_tabela, p_referencia_id,
    p_meta_campaign_id, p_meta_adset_id, p_meta_ad_id, coalesce(p_payload,'{}'::jsonb), p_motivo, p_idempotency_key)
  ON CONFLICT (idempotency_key) DO NOTHING
  RETURNING id INTO v_id;
  IF v_id IS NULL THEN
    -- Repetição (ou corrida): devolve a linha existente, se for o mesmo fato.
    SELECT e.id INTO v_id FROM public.garantia_eventos e
     WHERE e.idempotency_key = p_idempotency_key AND e.client_id = p_client_id AND e.tipo = p_tipo;
    IF v_id IS NULL THEN
      RAISE EXCEPTION 'idempotency_key já usada para outro cliente ou tipo' USING ERRCODE = '23505';
    END IF;
  END IF;
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.garantia_anular_evento(p_evento_id uuid, p_motivo text, p_idempotency_key text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_id uuid; o public.garantia_eventos%ROWTYPE;
BEGIN
  IF NOT public.garantia_pode_operar() THEN
    RAISE EXCEPTION 'sem_permissao' USING ERRCODE = '42501';
  END IF;
  IF p_idempotency_key IS NULL OR length(btrim(p_idempotency_key)) < 8 THEN
    RAISE EXCEPTION 'idempotency_key obrigatória (mín. 8 caracteres)' USING ERRCODE = '22023';
  END IF;
  SELECT e.id INTO v_id FROM public.garantia_eventos e
   WHERE e.idempotency_key = p_idempotency_key AND e.anula_evento_id = p_evento_id;
  IF v_id IS NOT NULL THEN RETURN v_id; END IF;
  SELECT * INTO o FROM public.garantia_eventos WHERE id = p_evento_id;
  IF NOT FOUND OR o.anula_evento_id IS NOT NULL THEN
    RAISE EXCEPTION 'evento inexistente ou já é uma anulação' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.garantia_eventos (client_id, tipo, ocorreu_em, origem, anula_evento_id, motivo, idempotency_key)
  VALUES (o.client_id, o.tipo, now(), 'painel', o.id, p_motivo, p_idempotency_key)
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

-- Só admin muda parâmetro, sempre com motivo; o histórico guarda antes/depois.
CREATE OR REPLACE FUNCTION public.garantia_config_alterar(p_mudancas jsonb, p_motivo text)
RETURNS public.garantia_config LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE antes public.garantia_config; depois public.garantia_config; chave text;
  permitidas text[] := ARRAY['inicio_dias_uteis','relatorio_hora_limite','relatorio_exige_conteudo','relatorio_feriado_adia',
    'criativo_intervalo_dias','trava_ligada','ok_escopo_minimo','reativar_exige_ok_novo','dispensada_isenta_anuncio',
    'sombra_pct_por_item','sombra_teto_itens_pct','sombra_pct_sem_aprovacao','definicoes_aprovadas_em','definicoes_nota'];
BEGIN
  IF NOT coalesce(public.has_role(auth.uid(), 'admin'::public.app_role), false) THEN
    RAISE EXCEPTION 'só admin altera a garantia_config' USING ERRCODE = '42501';
  END IF;
  IF length(btrim(coalesce(p_motivo,''))) < 10 THEN
    RAISE EXCEPTION 'motivo obrigatório (mín. 10 caracteres)' USING ERRCODE = '22023';
  END IF;
  FOR chave IN SELECT jsonb_object_keys(p_mudancas) LOOP
    IF NOT chave = ANY (permitidas) THEN RAISE EXCEPTION 'campo não alterável: %', chave USING ERRCODE = '22023'; END IF;
  END LOOP;
  SELECT * INTO antes FROM public.garantia_config WHERE id = 1 FOR UPDATE;
  depois := jsonb_populate_record(antes, p_mudancas);
  depois.id := 1; depois.atualizado_em := now(); depois.atualizado_por := auth.uid();
  UPDATE public.garantia_config SET
    inicio_dias_uteis = depois.inicio_dias_uteis, relatorio_hora_limite = depois.relatorio_hora_limite, relatorio_feriado_adia = depois.relatorio_feriado_adia,
    relatorio_exige_conteudo = depois.relatorio_exige_conteudo, criativo_intervalo_dias = depois.criativo_intervalo_dias,
    trava_ligada = depois.trava_ligada, ok_escopo_minimo = depois.ok_escopo_minimo,
    reativar_exige_ok_novo = depois.reativar_exige_ok_novo, dispensada_isenta_anuncio = depois.dispensada_isenta_anuncio,
    sombra_pct_por_item = depois.sombra_pct_por_item, sombra_teto_itens_pct = depois.sombra_teto_itens_pct,
    sombra_pct_sem_aprovacao = depois.sombra_pct_sem_aprovacao, definicoes_aprovadas_em = depois.definicoes_aprovadas_em, definicoes_nota = depois.definicoes_nota,
    atualizado_em = depois.atualizado_em, atualizado_por = depois.atualizado_por
  WHERE id = 1;
  INSERT INTO public.garantia_config_historico (alterado_por, motivo, antes, depois)
  VALUES (auth.uid(), p_motivo, to_jsonb(antes), to_jsonb(depois));
  RETURN depois;
END $$;

-- ─── 6. RLS e permissões ───────────────────────────────────────────────────
ALTER TABLE public.garantia_config           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.garantia_config_historico ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.garantia_feriados         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.garantia_eventos          ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS garantia_config_staff_le ON public.garantia_config;
CREATE POLICY garantia_config_staff_le ON public.garantia_config FOR SELECT TO authenticated
  USING (public.is_staff(auth.uid()));
DROP POLICY IF EXISTS garantia_config_historico_staff_le ON public.garantia_config_historico;
CREATE POLICY garantia_config_historico_staff_le ON public.garantia_config_historico FOR SELECT TO authenticated
  USING (public.is_staff(auth.uid()));
DROP POLICY IF EXISTS garantia_feriados_staff_le ON public.garantia_feriados;
CREATE POLICY garantia_feriados_staff_le ON public.garantia_feriados FOR SELECT TO authenticated
  USING (public.is_staff(auth.uid()));
DROP POLICY IF EXISTS garantia_eventos_staff_le ON public.garantia_eventos;
CREATE POLICY garantia_eventos_staff_le ON public.garantia_eventos FOR SELECT TO authenticated
  USING (public.is_staff(auth.uid()));

REVOKE ALL ON public.garantia_config, public.garantia_config_historico, public.garantia_feriados,
  public.garantia_eventos, public.garantia_eventos_validos FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.garantia_config, public.garantia_config_historico, public.garantia_feriados,
  public.garantia_eventos, public.garantia_eventos_validos TO authenticated, service_role;
GRANT INSERT ON public.garantia_eventos TO service_role;

REVOKE ALL ON FUNCTION public.garantia_registrar_evento(uuid,text,timestamptz,text,text,text,text,text,text,text,jsonb,text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.garantia_anular_evento(uuid,text,text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.garantia_config_alterar(jsonb,text) FROM PUBLIC, anon, service_role;
REVOKE ALL ON FUNCTION public.garantia_pode_operar() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.garantia_registrar_evento(uuid,text,timestamptz,text,text,text,text,text,text,text,jsonb,text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.garantia_anular_evento(uuid,text,text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.garantia_config_alterar(jsonb,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.garantia_pode_operar() TO authenticated, service_role;
