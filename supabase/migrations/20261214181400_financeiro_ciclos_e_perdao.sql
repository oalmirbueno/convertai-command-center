-- Financeiro: ciclos por serviço e perdão auditável de saldo (14/12/2026).
--
-- O que entra (incremental, no mesmo banco; não mexe em linha existente):
--   1. public.financeiro_perdoes: registro append-only de cada perdão (título, saldo, autor, data, motivo).
--   2. billing.perdao_id e payment_installments.perdao_id: o título sabe que foi perdoado.
--   3. app_private.financeiro_protege_titulo(): gatilho que impede forjar ou desfazer perdão por gravação
--      direta (API, painel, SQL de sessão) e que impede apagar ou alterar título perdoado.
--   4. public.financeiro_perdoar_titulo(): RPC transacional, só admin autenticado validado no servidor, com
--      confirmação explícita do título e do saldo, trava de linha, trava por chave de idempotência e índice
--      único contra perdão duplicado.
--   5. app_private.financeiro_desfazer_perdao(): rollback lógico de UM perdão, sem apagar histórico. Não é
--      exposto a anon/authenticated; só quem opera o banco com autorização explícita.
--
-- Regras do perdão:
--   * Cobrança (billing) "pending" vira "forgiven". A parcial original não é tocada (o saldo dela mora na
--     linha "pending" de "Saldo restante", que é a perdoável).
--   * Parcela de projeto "pending" sem recebido vira "forgiven"; parcela com recebido parcial continua
--     "partial" (o recebido anterior segue no caixa) e ganha perdao_id, que zera o saldo.
--   * Não marca como pago, não grava paid_date/paid_amount, não cria entrada de caixa, não envia aviso.
--   * Sai de abertos e atrasados: tudo que lê "pending" (régua, renovação, telas) deixa de ver a cobrança.
--   * profiles.overdue_since é limpo só quando não sobra cobrança vencida em aberto (mesma regra da renovação).
--
-- Preflight: aborta antes de qualquer mudança se faltar pré-requisito ou se o status "forgiven" já estiver
-- em uso sem esta migration (dado desconhecido).
--
-- Rollback lógico (forward-only):
--   * Parar novos perdões:  REVOKE EXECUTE ON FUNCTION public.financeiro_perdoar_titulo(text, uuid, numeric, text, text, text) FROM authenticated;
--   * Desfazer um perdão:   SELECT app_private.financeiro_desfazer_perdao('<id>', '<motivo>');  -- volta o título
--     para o status anterior, preserva o registro e marca desfeito_em/desfeito_por.
--   * Remover o schema só com autorização explícita e sem perdão ativo; ver docs/financeiro/CICLOS-E-PERDAO.md.
--   * O front funciona antes e depois desta migration (lê com "*", e o botão de perdão avisa se a RPC não existe).

-- ───────────────────────── 0) preflight ─────────────────────────
DO $preflight$
BEGIN
  IF to_regclass('public.billing') IS NULL
     OR to_regclass('public.payment_installments') IS NULL
     OR to_regclass('public.project_payments') IS NULL
     OR to_regclass('public.payment_audit_log') IS NULL
     OR to_regclass('public.profiles') IS NULL THEN
    RAISE EXCEPTION 'PREFLIGHT_FINANCEIRO: tabelas de cobrança ausentes';
  END IF;
  IF to_regprocedure('public.has_role(uuid, public.app_role)') IS NULL THEN
    RAISE EXCEPTION 'PREFLIGHT_FINANCEIRO: public.has_role ausente';
  END IF;
  IF to_regprocedure('auth.uid()') IS NULL THEN
    RAISE EXCEPTION 'PREFLIGHT_FINANCEIRO: auth.uid ausente';
  END IF;
  IF to_regclass('public.financeiro_perdoes') IS NULL AND (
       EXISTS (SELECT 1 FROM public.billing WHERE status = 'forgiven')
       OR EXISTS (SELECT 1 FROM public.payment_installments WHERE status = 'forgiven')) THEN
    RAISE EXCEPTION 'PREFLIGHT_FINANCEIRO: status forgiven ja usado antes desta migration';
  END IF;
END
$preflight$;

CREATE SCHEMA IF NOT EXISTS app_private;

-- ───────────────────────── 1) registro do perdão ─────────────────────────
CREATE TABLE IF NOT EXISTS public.financeiro_perdoes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Sem FK: o registro sobrevive mesmo se o cliente ou o título forem apagados em cascata.
  client_id uuid NOT NULL,
  origem text NOT NULL CHECK (origem IN ('cobranca', 'parcela')),
  titulo_id uuid NOT NULL,
  descricao text,
  competencia date,
  vencimento date,
  valor_do_titulo numeric(12, 2) NOT NULL CHECK (valor_do_titulo >= 0),
  recebido_antes numeric(12, 2) NOT NULL DEFAULT 0 CHECK (recebido_antes >= 0),
  saldo_perdoado numeric(12, 2) NOT NULL CHECK (saldo_perdoado > 0),
  status_anterior text NOT NULL,
  motivo text CHECK (motivo IS NULL OR length(motivo) <= 500),
  chave text CHECK (chave IS NULL OR length(chave) BETWEEN 8 AND 120),
  perdoado_por uuid NOT NULL,
  perdoado_em timestamptz NOT NULL DEFAULT now(),
  desfeito_em timestamptz,
  desfeito_por uuid,
  desfeito_motivo text CHECK (desfeito_motivo IS NULL OR length(desfeito_motivo) <= 500)
);
COMMENT ON TABLE public.financeiro_perdoes IS
  'Perdão de saldo de cobrança/parcela. Append-only; só a RPC financeiro_perdoar_titulo grava. Leitura só admin.';

-- Um perdão ativo por título (o desfeito libera um novo, se um dia for preciso).
CREATE UNIQUE INDEX IF NOT EXISTS financeiro_perdoes_titulo_ativo_uidx
  ON public.financeiro_perdoes (origem, titulo_id) WHERE desfeito_em IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS financeiro_perdoes_chave_uidx
  ON public.financeiro_perdoes (chave) WHERE chave IS NOT NULL;
CREATE INDEX IF NOT EXISTS financeiro_perdoes_cliente_idx
  ON public.financeiro_perdoes (client_id, perdoado_em DESC);

ALTER TABLE public.financeiro_perdoes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS financeiro_perdoes_admin_le ON public.financeiro_perdoes;
CREATE POLICY financeiro_perdoes_admin_le ON public.financeiro_perdoes
  FOR SELECT TO authenticated
  USING (public.has_role((SELECT auth.uid()), 'admin'::public.app_role));
REVOKE ALL ON public.financeiro_perdoes FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.financeiro_perdoes TO authenticated;

-- Append-only: nada se apaga; a única mudança é marcar desfeito (uma vez, pela função de rollback).
CREATE OR REPLACE FUNCTION app_private.financeiro_perdoes_append_only()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'PERDAO_E_HISTORICO: registro de perdao nao se apaga' USING ERRCODE = '42501';
  END IF;
  IF current_setting('aceleriq.perdao_em_curso', true) IS DISTINCT FROM pg_catalog.txid_current()::text
     OR OLD.desfeito_em IS NOT NULL
     OR (pg_catalog.to_jsonb(NEW) - ARRAY['desfeito_em', 'desfeito_por', 'desfeito_motivo'])
        IS DISTINCT FROM (pg_catalog.to_jsonb(OLD) - ARRAY['desfeito_em', 'desfeito_por', 'desfeito_motivo']) THEN
    RAISE EXCEPTION 'PERDAO_E_HISTORICO: registro de perdao nao se altera' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION app_private.financeiro_perdoes_append_only() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS financeiro_perdoes_append_only ON public.financeiro_perdoes;
CREATE TRIGGER financeiro_perdoes_append_only
  BEFORE UPDATE OR DELETE ON public.financeiro_perdoes
  FOR EACH ROW EXECUTE FUNCTION app_private.financeiro_perdoes_append_only();

-- ───────────────────────── 2) o título sabe do perdão ─────────────────────────
ALTER TABLE public.billing ADD COLUMN IF NOT EXISTS perdao_id uuid REFERENCES public.financeiro_perdoes(id) ON DELETE RESTRICT;
ALTER TABLE public.payment_installments ADD COLUMN IF NOT EXISTS perdao_id uuid REFERENCES public.financeiro_perdoes(id) ON DELETE RESTRICT;
CREATE INDEX IF NOT EXISTS billing_perdao_idx ON public.billing (perdao_id) WHERE perdao_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS payment_installments_perdao_idx ON public.payment_installments (perdao_id) WHERE perdao_id IS NOT NULL;

-- ───────────────────────── 3) proteção contra gravação direta ─────────────────────────
-- Autorizado só quando a RPC (ou o rollback) marcou ESTA transação. Fora disso:
--   * ninguém cria título já perdoado nem grava perdao_id/forgiven;
--   * título perdoado não muda valor, status, vencimento, recebido nem dono (só a descrição acompanha o
--     nome do serviço). Mudança em lote (ex.: editar o valor de um extra) passa pelos outros títulos e
--     deixa o perdoado como estava;
--   * título perdoado não se apaga diretamente. Apagar o cliente inteiro (cascata) continua possível; o
--     registro em financeiro_perdoes fica.
CREATE OR REPLACE FUNCTION app_private.financeiro_protege_titulo()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
DECLARE
  _autorizado boolean := current_user = pg_catalog.pg_get_userbyid((SELECT relowner FROM pg_catalog.pg_class WHERE oid = 'public.financeiro_perdoes'::regclass))
    AND current_setting('aceleriq.perdao_em_curso', true) IS NOT DISTINCT FROM pg_catalog.txid_current()::text;
  _ignorar text[] := ARRAY['description', 'reminder_count', 'updated_at'];
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status = 'forgiven' OR NEW.perdao_id IS NOT NULL THEN
      RAISE EXCEPTION 'PERDAO_SO_PELO_SERVIDOR: use financeiro_perdoar_titulo' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    IF (OLD.status = 'forgiven' OR OLD.perdao_id IS NOT NULL) AND pg_catalog.pg_trigger_depth() <= 1 AND NOT _autorizado THEN
      RAISE EXCEPTION 'TITULO_PERDOADO_E_HISTORICO: titulo perdoado nao se apaga' USING ERRCODE = '42501';
    END IF;
    RETURN OLD;
  END IF;

  IF _autorizado THEN
    RETURN NEW;
  END IF;
  IF NEW.perdao_id IS DISTINCT FROM OLD.perdao_id
     OR (NEW.status = 'forgiven' AND OLD.status IS DISTINCT FROM 'forgiven') THEN
    RAISE EXCEPTION 'PERDAO_SO_PELO_SERVIDOR: use financeiro_perdoar_titulo' USING ERRCODE = '42501';
  END IF;
  IF (OLD.status = 'forgiven' OR OLD.perdao_id IS NOT NULL)
     AND (pg_catalog.to_jsonb(NEW) - _ignorar) IS DISTINCT FROM (pg_catalog.to_jsonb(OLD) - _ignorar) THEN
    -- Mantém o título perdoado como estava (só a descrição pode acompanhar o nome do serviço). Não levanta
    -- erro para não derrubar edição em lote legítima dos outros títulos (ex.: extra_editar).
    RETURN pg_catalog.jsonb_populate_record(OLD, pg_catalog.jsonb_build_object('description', pg_catalog.to_jsonb(NEW)->'description'));
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION app_private.financeiro_protege_titulo() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS billing_protege_perdao ON public.billing;
CREATE TRIGGER billing_protege_perdao
  BEFORE INSERT OR UPDATE OR DELETE ON public.billing
  FOR EACH ROW EXECUTE FUNCTION app_private.financeiro_protege_titulo();

DROP TRIGGER IF EXISTS payment_installments_protege_perdao ON public.payment_installments;
CREATE TRIGGER payment_installments_protege_perdao
  BEFORE INSERT OR UPDATE OR DELETE ON public.payment_installments
  FOR EACH ROW EXECUTE FUNCTION app_private.financeiro_protege_titulo();

-- ───────────────────────── 4) a RPC do perdão ─────────────────────────
-- _origem: 'cobranca' (billing) ou 'parcela' (payment_installments)
-- _saldo_confirmado: o saldo que o admin viu e confirmou; precisa bater com o saldo atual (centavos).
-- _confirmacao: literalmente 'PERDOAR'.
-- _chave: idempotência do pedido (o mesmo clique repetido devolve o mesmo perdão).
CREATE OR REPLACE FUNCTION public.financeiro_perdoar_titulo(
  _origem text,
  _titulo_id uuid,
  _saldo_confirmado numeric,
  _confirmacao text,
  _motivo text DEFAULT NULL,
  _chave text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  _uid uuid := auth.uid();
  _b public.billing%ROWTYPE;
  _i public.payment_installments%ROWTYPE;
  _p public.financeiro_perdoes%ROWTYPE;
  _cliente uuid;
  _valor numeric;
  _recebido numeric;
  _saldo numeric;
  _status_anterior text;
  _status_novo text;
  _descricao text;
  _competencia date;
  _vencimento date;
  _hoje date := (pg_catalog.now() AT TIME ZONE 'America/Sao_Paulo')::date;
  _txt text := pg_catalog.txid_current()::text;
BEGIN
  IF _uid IS NULL THEN
    RAISE EXCEPTION 'PERDAO_EXIGE_LOGIN' USING ERRCODE = '42501';
  END IF;
  IF public.has_role(_uid, 'admin'::public.app_role) IS NOT TRUE THEN
    RAISE EXCEPTION 'PERDAO_SO_ADMIN' USING ERRCODE = '42501';
  END IF;
  IF _origem IS NULL OR _origem NOT IN ('cobranca', 'parcela') THEN
    RAISE EXCEPTION 'ORIGEM_INVALIDA' USING ERRCODE = '22023';
  END IF;
  IF _titulo_id IS NULL THEN
    RAISE EXCEPTION 'TITULO_OBRIGATORIO' USING ERRCODE = '22023';
  END IF;
  IF _confirmacao IS DISTINCT FROM 'PERDOAR' THEN
    RAISE EXCEPTION 'CONFIRMACAO_OBRIGATORIA' USING ERRCODE = '22023';
  END IF;
  IF _saldo_confirmado IS NULL OR _saldo_confirmado <= 0 THEN
    RAISE EXCEPTION 'SALDO_CONFIRMADO_OBRIGATORIO' USING ERRCODE = '22023';
  END IF;
  _motivo := NULLIF(pg_catalog.btrim(COALESCE(_motivo, '')), '');
  IF _motivo IS NOT NULL AND length(_motivo) > 500 THEN
    RAISE EXCEPTION 'MOTIVO_LONGO' USING ERRCODE = '22023';
  END IF;
  _chave := NULLIF(pg_catalog.btrim(COALESCE(_chave, '')), '');
  IF _chave IS NOT NULL AND length(_chave) NOT BETWEEN 8 AND 120 THEN
    RAISE EXCEPTION 'CHAVE_INVALIDA' USING ERRCODE = '22023';
  END IF;

  -- Idempotência: dois pedidos com a mesma chave esperam um pelo outro; o segundo recebe o mesmo perdão.
  IF _chave IS NOT NULL THEN
    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('financeiro_perdao:chave:' || _chave, 0));
    SELECT * INTO _p FROM public.financeiro_perdoes WHERE chave = _chave;
    IF FOUND THEN
      IF _p.origem <> _origem OR _p.titulo_id <> _titulo_id THEN
        RAISE EXCEPTION 'CHAVE_JA_USADA_EM_OUTRO_TITULO' USING ERRCODE = '23505';
      END IF;
      RETURN pg_catalog.jsonb_build_object('id', _p.id, 'repetido', true, 'saldo_perdoado', _p.saldo_perdoado,
                                           'perdoado_em', _p.perdoado_em);
    END IF;
  END IF;
  -- Corrida no mesmo título (chaves diferentes ou sem chave): uma de cada vez.
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('financeiro_perdao:titulo:' || _origem || ':' || _titulo_id::text, 0));

  IF _origem = 'cobranca' THEN
    SELECT * INTO _b FROM public.billing WHERE id = _titulo_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'TITULO_NAO_ENCONTRADO' USING ERRCODE = 'P0002'; END IF;
    IF _b.type IN ('ads_recharge', 'freela') THEN RAISE EXCEPTION 'TITULO_FORA_DO_PERDAO' USING ERRCODE = '22023'; END IF;
    IF _b.status = 'forgiven' OR _b.perdao_id IS NOT NULL THEN RAISE EXCEPTION 'TITULO_JA_PERDOADO' USING ERRCODE = '23505'; END IF;
    IF _b.status <> 'pending' THEN RAISE EXCEPTION 'TITULO_SEM_SALDO' USING ERRCODE = '22023'; END IF;
    _cliente := _b.client_id;
    _valor := COALESCE(_b.amount, 0);
    _recebido := GREATEST(COALESCE(_b.paid_amount, 0), 0);
    _saldo := GREATEST(round(_valor - _recebido, 2), 0);
    _status_anterior := _b.status;
    _status_novo := 'forgiven';
    _descricao := _b.description;
    _competencia := COALESCE(_b.competencia, date_trunc('month', _b.due_date)::date);
    _vencimento := _b.due_date;
  ELSE
    SELECT * INTO _i FROM public.payment_installments WHERE id = _titulo_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'TITULO_NAO_ENCONTRADO' USING ERRCODE = 'P0002'; END IF;
    IF _i.status = 'forgiven' OR _i.perdao_id IS NOT NULL THEN RAISE EXCEPTION 'TITULO_JA_PERDOADO' USING ERRCODE = '23505'; END IF;
    IF _i.status NOT IN ('pending', 'partial') THEN RAISE EXCEPTION 'TITULO_SEM_SALDO' USING ERRCODE = '22023'; END IF;
    SELECT pp.client_id INTO _cliente FROM public.project_payments pp WHERE pp.id = _i.payment_id FOR KEY SHARE;
    _valor := COALESCE(_i.amount, 0);
    _recebido := LEAST(GREATEST(COALESCE(_i.paid_amount, 0), 0), _valor);
    _saldo := GREATEST(round(_valor - _recebido, 2), 0);
    _status_anterior := _i.status;
    _status_novo := CASE WHEN _recebido > 0 THEN _i.status ELSE 'forgiven' END;
    _descricao := _i.description;
    _competencia := date_trunc('month', _i.due_date)::date;
    _vencimento := _i.due_date;
  END IF;

  IF _cliente IS NULL OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = _cliente) THEN
    RAISE EXCEPTION 'CLIENTE_NAO_ENCONTRADO' USING ERRCODE = 'P0002';
  END IF;
  IF _saldo <= 0 THEN
    RAISE EXCEPTION 'TITULO_SEM_SALDO' USING ERRCODE = '22023';
  END IF;
  IF abs(_saldo - round(_saldo_confirmado, 2)) >= 0.005 THEN
    RAISE EXCEPTION 'SALDO_MUDOU: saldo atual %', _saldo USING ERRCODE = '40001';
  END IF;

  PERFORM pg_catalog.set_config('aceleriq.perdao_em_curso', _txt, true);

  INSERT INTO public.financeiro_perdoes
    (client_id, origem, titulo_id, descricao, competencia, vencimento, valor_do_titulo, recebido_antes,
     saldo_perdoado, status_anterior, motivo, chave, perdoado_por)
  VALUES
    (_cliente, _origem, _titulo_id, _descricao, _competencia, _vencimento, round(_valor, 2), round(_recebido, 2),
     _saldo, _status_anterior, _motivo, _chave, _uid)
  RETURNING * INTO _p;

  IF _origem = 'cobranca' THEN
    UPDATE public.billing SET status = _status_novo, perdao_id = _p.id WHERE id = _titulo_id;
  ELSE
    UPDATE public.payment_installments SET status = _status_novo, perdao_id = _p.id WHERE id = _titulo_id;
  END IF;

  INSERT INTO public.payment_audit_log (entity_type, entity_id, action, old_status, new_status, old_amount, new_amount, notes, performed_by)
  VALUES (CASE WHEN _origem = 'cobranca' THEN 'billing' ELSE 'installment' END, _titulo_id, 'forgiven',
          _status_anterior, CASE WHEN _status_novo = 'forgiven' THEN 'forgiven' ELSE _status_novo || '+forgiven' END,
          _saldo, 0, 'Perdão de saldo' || COALESCE(': ' || _motivo, ''), _uid);

  -- Atraso do cliente: limpa só se não sobrou cobrança vencida em aberto.
  IF _origem = 'cobranca' AND NOT EXISTS (
       SELECT 1 FROM public.billing b
        WHERE b.client_id = _cliente AND b.status = 'pending' AND b.type IS DISTINCT FROM 'ads_recharge'
          AND b.amount > 0 AND b.due_date < _hoje) THEN
    BEGIN
      UPDATE public.profiles SET overdue_since = NULL WHERE id = _cliente AND overdue_since IS NOT NULL;
    EXCEPTION WHEN undefined_column THEN NULL;
    END;
  END IF;

  PERFORM pg_catalog.set_config('aceleriq.perdao_em_curso', '', true);

  RETURN pg_catalog.jsonb_build_object('id', _p.id, 'repetido', false, 'saldo_perdoado', _p.saldo_perdoado,
                                       'status', _status_novo, 'perdoado_em', _p.perdoado_em);
EXCEPTION
  WHEN unique_violation THEN
    -- Outro pedido perdoou o mesmo título entre a leitura e a gravação.
    IF SQLERRM LIKE 'CHAVE_JA_USADA%' OR SQLERRM LIKE 'TITULO_JA_PERDOADO%' THEN RAISE; END IF;
    RAISE EXCEPTION 'TITULO_JA_PERDOADO' USING ERRCODE = '23505';
END;
$$;
REVOKE ALL ON FUNCTION public.financeiro_perdoar_titulo(text, uuid, numeric, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.financeiro_perdoar_titulo(text, uuid, numeric, text, text, text) TO authenticated;
COMMENT ON FUNCTION public.financeiro_perdoar_titulo(text, uuid, numeric, text, text, text) IS
  'Perdoa o saldo de uma cobrança/parcela. Só admin; confirma título e saldo; não marca pago nem mexe no caixa.';

-- ───────────────────────── 5) rollback lógico de um perdão ─────────────────────────
CREATE OR REPLACE FUNCTION app_private.financeiro_desfazer_perdao(_perdao_id uuid, _motivo text, _por uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  _p public.financeiro_perdoes%ROWTYPE;
BEGIN
  IF NULLIF(pg_catalog.btrim(COALESCE(_motivo, '')), '') IS NULL THEN
    RAISE EXCEPTION 'MOTIVO_OBRIGATORIO' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO _p FROM public.financeiro_perdoes WHERE id = _perdao_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'PERDAO_NAO_ENCONTRADO' USING ERRCODE = 'P0002'; END IF;
  IF _p.desfeito_em IS NOT NULL THEN RAISE EXCEPTION 'PERDAO_JA_DESFEITO' USING ERRCODE = '23505'; END IF;

  PERFORM pg_catalog.set_config('aceleriq.perdao_em_curso', pg_catalog.txid_current()::text, true);
  IF _p.origem = 'cobranca' THEN
    UPDATE public.billing SET status = _p.status_anterior, perdao_id = NULL WHERE id = _p.titulo_id AND perdao_id = _p.id;
  ELSE
    UPDATE public.payment_installments SET status = _p.status_anterior, perdao_id = NULL WHERE id = _p.titulo_id AND perdao_id = _p.id;
  END IF;
  UPDATE public.financeiro_perdoes
     SET desfeito_em = pg_catalog.now(), desfeito_por = COALESCE(_por, auth.uid()), desfeito_motivo = pg_catalog.btrim(_motivo)
   WHERE id = _perdao_id;
  INSERT INTO public.payment_audit_log (entity_type, entity_id, action, old_status, new_status, old_amount, new_amount, notes, performed_by)
  VALUES (CASE WHEN _p.origem = 'cobranca' THEN 'billing' ELSE 'installment' END, _p.titulo_id, 'forgiveness_reverted',
          'forgiven', _p.status_anterior, 0, _p.saldo_perdoado, 'Perdão desfeito: ' || pg_catalog.btrim(_motivo), COALESCE(_por, auth.uid()));
  PERFORM pg_catalog.set_config('aceleriq.perdao_em_curso', '', true);
  RETURN pg_catalog.jsonb_build_object('id', _perdao_id, 'desfeito', true);
END;
$$;
REVOKE ALL ON FUNCTION app_private.financeiro_desfazer_perdao(uuid, text, uuid) FROM PUBLIC, anon, authenticated;
