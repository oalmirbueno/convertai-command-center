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

-- Avisos de cobrança, CRM e central de e-mail. Apenas títulos de billing.
-- Reversão incremental conforme docs/financeiro/PLANO-223.md. Nunca devolver a fila
-- de cobrança a um executor sem revalidação nem reabrir saldos perdoáveis por engano.

DO $preflight_avisos$
BEGIN
  IF to_regclass('public.mensagem_automatica') IS NULL
     OR to_regclass('public.mensagem_modelo') IS NULL
     OR to_regclass('public.produto_contas') IS NULL
     OR to_regclass('public.produto_config') IS NULL
     OR to_regclass('public.produto_membros') IS NULL
     OR to_regclass('public.client_extras') IS NULL THEN
    RAISE EXCEPTION 'PREFLIGHT_FINANCEIRO: tabelas da regua ou do produto ausentes';
  END IF;
  IF to_regprocedure('app_private.central_review_admin()') IS NULL
     OR to_regprocedure('app_private.agente_assume_admin(text)') IS NULL
     OR to_regprocedure('app_private.mensagens_janela_aberta(timestamptz)') IS NULL
     OR to_regprocedure('app_private.mensagens_automaticas_conferir()') IS NULL
     OR to_regprocedure('app_private.nome_do_cliente(uuid)') IS NULL
     OR to_regprocedure('public.produto_email_pela_casa()') IS NULL
     OR to_regprocedure('public.produto_email_liberado(uuid)') IS NULL THEN
    RAISE EXCEPTION 'PREFLIGHT_FINANCEIRO: funcoes da regua ou do produto ausentes';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'cobranca_pausada') THEN
    RAISE EXCEPTION 'PREFLIGHT_FINANCEIRO: profiles.cobranca_pausada ausente';
  END IF;
END
$preflight_avisos$;

-- ───────────────────────── 6) "em aberto", uma régua só ─────────────────────────
CREATE OR REPLACE FUNCTION app_private.financeiro_cobranca_em_aberto(_status text, _perdao_id uuid, _valor numeric, _recebido numeric)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $$
  SELECT _perdao_id IS NULL
     AND _status = 'pending'
     AND round(COALESCE(_valor, 0) - GREATEST(COALESCE(_recebido, 0), 0), 2) > 0
$$;
REVOKE ALL ON FUNCTION app_private.financeiro_cobranca_em_aberto(text, uuid, numeric, numeric) FROM PUBLIC, anon, authenticated;

-- ───────────────────────── 7a) CRM pelo plano ─────────────────────────
-- Mesmo corpo de 20261207144136, com duas diferenças: (1) vencida/próxima só contam cobrança em aberto
-- (perdoada e baixada saem); (2) cliente ativo com a régua pausada não ganha aviso de atraso (estado
-- 'ativa', atrasada_desde vazio). O pago continua sendo só o "paid": perdão não vira mês pago.
create or replace function public.produto_crm_recalcular(_conta uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  _c public.produto_contas;
  _e public.client_extras;
  _tol integer;
  _pago_ate timestamptz;
  _acesso timestamptz;
  _vencida date;
  _proxima date;
  _ativo boolean;
  _pausada boolean;
  _sem_aviso boolean;
  _hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  _estado text;
begin
  select * into _c from public.produto_contas where id = _conta for update;
  if _c.id is null or _c.extra_id is null then
    return;
  end if;
  select * into _e from public.client_extras where id = _c.extra_id;
  select coalesce(g.tolerancia_dias, 5) into _tol from public.produto_config g where g.id;
  _tol := coalesce(_tol, 5);
  select max(((date_trunc('month', coalesce(b.competencia, b.due_date)::timestamp) + interval '1 month') at time zone 'America/Sao_Paulo'))
    into _pago_ate
    from public.billing b
   where b.extra_id = _c.extra_id and b.status = 'paid';
  _acesso := case when _pago_ate is null then null else _pago_ate + make_interval(days => _tol) end;

  if _e.id is null or _e.status = 'encerrado' then
    update public.produto_contas set
      cobranca_por = 'assinatura',
      estado = case when _acesso is not null and _acesso > now() then 'cancelada' else 'suspensa' end,
      acesso_ate = _acesso,
      atualizado_em = now()
    where id = _conta and cobranca_por = 'plano';
    return;
  end if;

  select coalesce(p.plan_status = 'active', false), coalesce(p.cobranca_pausada, false)
    into _ativo, _pausada
    from public.profiles p where p.id = _c.client_id;
  _ativo := coalesce(_ativo, false);
  _sem_aviso := coalesce(_pausada, false) or not _ativo;

  select min(b.due_date) into _vencida
    from public.billing b
   where b.extra_id = _c.extra_id and b.due_date < _hoje
     and app_private.financeiro_cobranca_em_aberto(b.status, b.perdao_id, b.amount, b.paid_amount);
  select min(b.due_date) into _proxima
    from public.billing b
   where b.extra_id = _c.extra_id and b.due_date >= _hoje
     and app_private.financeiro_cobranca_em_aberto(b.status, b.perdao_id, b.amount, b.paid_amount);

  if _vencida is not null then
    _acesso := ((_vencida + _tol)::timestamp + interval '1 day') at time zone 'America/Sao_Paulo';
    _estado := case when _ativo or _acesso > now()
                    then case when _sem_aviso then 'ativa' else 'atrasada' end
                    else 'suspensa' end;
  elsif _pago_ate is not null then
    if _proxima is not null then
      _acesso := greatest(_acesso, ((_proxima + _tol)::timestamp + interval '1 day') at time zone 'America/Sao_Paulo');
    end if;
    _estado := case when _ativo or _acesso > now() then 'ativa' else 'suspensa' end;
  elsif _ativo and _c.estado in ('ativa','atrasada') and exists (
    select 1 from public.billing b where b.extra_id = _c.extra_id and b.perdao_id is not null
  ) then
    -- Preservar serviço já liberado, sem inventar um período pago nem ativar conta suspensa.
    _estado := 'ativa';
    _acesso := _c.acesso_ate;
  else
    _estado := 'suspensa';
  end if;

  update public.produto_contas set
    cobranca_por = 'plano',
    estado = _estado,
    acesso_ate = _acesso,
    teste_ate = null,
    atrasada_desde = case when _vencida is null or _sem_aviso then null
                          else (_vencida::timestamp at time zone 'America/Sao_Paulo') end,
    plano_id = coalesce(_e.produto_plano_id, plano_id),
    usuarios_contratados = greatest(coalesce(_e.quantidade, usuarios_contratados),
                                    (select count(*)::integer from public.produto_membros m where m.conta_id = _conta and m.estado <> 'removido'), 1),
    atualizado_em = now()
  where id = _conta;
end;
$$;

revoke all on function public.produto_crm_recalcular(uuid) from public, anon, authenticated;
grant execute on function public.produto_crm_recalcular(uuid) to service_role;

-- Pausar ou retomar a régua do cliente recalcula na hora o aviso das contas cobradas pelo plano.
create or replace function app_private.produto_crm_pausa_mudou()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare _conta uuid;
begin
  begin
    for _conta in
      select c.id from public.produto_contas c
       where c.client_id = new.id and c.extra_id is not null and c.cobranca_por = 'plano'
    loop
      perform public.produto_crm_recalcular(_conta);
    end loop;
  exception when others then
    -- A ficha do cliente nunca deixa de salvar por causa do CRM.
    raise warning 'produto crm: recalculo falhou: %', sqlerrm;
  end;
  return new;
end;
$$;
revoke all on function app_private.produto_crm_pausa_mudou() from public, anon, authenticated;

drop trigger if exists produto_crm_pausa_mudou_trg on public.profiles;
create trigger produto_crm_pausa_mudou_trg
  after update of cobranca_pausada on public.profiles
  for each row when (old.cobranca_pausada is distinct from new.cobranca_pausada)
  execute function app_private.produto_crm_pausa_mudou();

-- ───────────────────────── 7b) central do e-mail ─────────────────────────
-- Mesmo corpo de 20261118200000; só o bloco 'cobranca' muda:
--   proximo_vencimento e em_atraso contam só cobrança em aberto (perdoada e baixada saem);
--   em_atraso é o aviso (zero com a régua pausada ou cliente inativo/standby);
--   em_atraso_real, perdoadas e aviso_suspenso guardam o que aconteceu (campos novos, só acrescentados).
create or replace function public.produto_email_central()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  _hoje date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not public.produto_email_pela_casa() then
    raise exception 'Só a administração da Aceleriq.' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(l.j order by l.nome)
      from (
        select c.nome,
               jsonb_build_object(
                 'conta_id', c.id, 'empresa', c.nome, 'estado_da_conta', c.estado, 'client_id', c.client_id,
                 'email_ativo', c.email_ativo, 'liberado', public.produto_email_liberado(c.id),
                 'caixas_contratadas', c.email_caixas_contratadas,
                 'caixas', (select count(*) from public.produto_email_caixas x where x.conta_id = c.id and x.tipo = 'caixa' and x.estado <> 'removida'),
                 'apelidos', (select count(*) from public.produto_email_caixas x where x.conta_id = c.id and x.tipo <> 'caixa' and x.estado <> 'removida'),
                 'caixas_pedidas', (select count(*) from public.produto_email_caixas x where x.conta_id = c.id and x.estado = 'pedida'),
                 'caixas_sem_dono', (select count(*) from public.produto_email_caixas x where x.conta_id = c.id and x.tipo = 'caixa' and x.estado <> 'removida' and x.membro_id is null),
                 'dominios', (select coalesce(jsonb_agg(jsonb_build_object(
                       'id', d.id, 'dominio', d.dominio, 'provedor', d.provedor, 'estado', d.estado,
                       'dns_pronto', case when d.checagem ? 'pronto' then (d.checagem ->> 'pronto')::boolean end,
                       'dns_faltas', (select count(*) from jsonb_array_elements(coalesce(d.checagem -> 'itens', '[]'::jsonb)) i where i ->> 'estado' = 'falta'),
                       'checado_em', d.checado_em, 'zoho_plano', d.zoho_plano, 'zoho_conectado', d.zoho_conectado,
                       'cloudflare', d.cloudflare_zona_id is not null,
                       'dominio_vence_em', d.dominio_vence_em, 'provedor_vence_em', d.provedor_vence_em,
                       'provedor_custo_mensal', d.provedor_custo_mensal,
                       'correio_provedor', d.correio_provedor, 'correio_ligado', d.correio_ligado,
                       'etapas_feitas', (select count(*) from public.produto_email_etapas e where e.dominio_id = d.id and e.feito_em is not null),
                       'etapas_total', (select count(*) from public.produto_email_etapas e where e.dominio_id = d.id)
                     ) order by d.criado_em), '[]'::jsonb)
                   from public.produto_email_dominios d where d.conta_id = c.id),
                 'pedido', (select jsonb_build_object('id', p.id, 'estado', p.estado, 'tipo', p.tipo, 'pago_em', p.pago_em, 'criado_em', p.criado_em,
                                                      'valor_mensal', p.valor_mensal, 'extra_id', p.extra_id)
                              from public.produto_email_pedidos p where p.conta_id = c.id
                             order by (p.estado in ('concluido', 'cancelado')), p.criado_em desc limit 1),
                 'cobranca', (
                   select jsonb_build_object(
                     'por', 'extra', 'mensal', e.valor,
                     'proximo_vencimento', (select min(b.due_date) from public.billing b
                                             where b.extra_id = e.id
                                               and app_private.financeiro_cobranca_em_aberto(b.status, b.perdao_id, b.amount, b.paid_amount)),
                     'em_atraso', case when q.aviso_suspenso is null then q.atraso else 0 end,
                     'em_atraso_real', q.atraso,
                     'perdoadas', (select count(*) from public.billing b
                                    where b.extra_id = e.id and (b.status = 'forgiven' or b.perdao_id is not null)),
                     'aviso_suspenso', q.aviso_suspenso)
                     from public.client_extras e
                     cross join lateral (
                       select (select count(*) from public.billing b
                                where b.extra_id = e.id and b.due_date < _hoje
                                  and app_private.financeiro_cobranca_em_aberto(b.status, b.perdao_id, b.amount, b.paid_amount)) as atraso,
                              (select case when coalesce(pf.cobranca_pausada, false) then 'cobranca_pausada'
                                           when pf.plan_status is distinct from 'active' then 'cliente_inativo' end
                                 from public.profiles pf where pf.id = e.client_id) as aviso_suspenso
                     ) q
                    where c.client_id is not null and e.client_id = c.client_id and e.categoria = 'email' and e.status <> 'encerrado'
                    order by (e.cobranca = 'mensal') desc, e.created_at desc limit 1),
                 'assinatura', (select jsonb_build_object('estado', a.estado, 'proximo_vencimento', a.proximo_vencimento, 'valor_mensal', a.valor_mensal)
                                  from public.produto_assinaturas a where a.conta_id = c.id)
               ) as j
          from public.produto_contas c
         where c.email_ativo
            or exists (select 1 from public.produto_email_dominios d where d.conta_id = c.id)
            or exists (select 1 from public.produto_email_pedidos p where p.conta_id = c.id and p.estado <> 'cancelado')
      ) l
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.produto_email_central() from public, anon;
grant execute on function public.produto_email_central() to authenticated, service_role;

-- ───────────────────────── 8) régua: ainda vale? ─────────────────────────
-- NULL = ainda vale. Mesma ordem de 20261027100000, com:
--   * lembrete de aprovação preservado, independente da situação financeira.
--   * cobrança, pelo que aconteceu com os títulos do lote:
--       todos em aberto  -> régua pausada = 'cobranca_pausada'; inativo/standby = 'cliente_inativo'; senão vale;
--       sem perdão       -> 'pagou' / 'pagou_parte' (iguais a antes; baixa sem perdão conta como antes);
--       só perdão        -> 'perdoado' / 'perdoado_parte';
--       perdão + pago/baixa (lote misto) -> 'pagou_e_perdoado' / 'pagou_e_perdoado_parte'.
--     "_parte" = sobrou título em aberto: a mensagem (que lista o lote inteiro) não sai, e a próxima nasce
--     só com o que falta.
CREATE OR REPLACE FUNCTION app_private.mensagem_automatica_motivo_para_parar(_m public.mensagem_automatica) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _n integer;
  _total integer := jsonb_array_length(_m.itens);
  _abertas integer;
  _perdoadas integer;
  _pausada boolean;
  _inativo boolean;
BEGIN
  IF EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = _m.client_id AND p.deleted_at IS NOT NULL) THEN
    RETURN 'cliente_removido';
  END IF;
  SELECT COALESCE(p.cobranca_pausada, false), p.plan_status IS DISTINCT FROM 'active'
    INTO _pausada, _inativo
    FROM public.profiles p WHERE p.id = _m.client_id;
  _pausada := COALESCE(_pausada, false);
  _inativo := COALESCE(_inativo, true);

  IF _m.tipo = 'lembrete_aprovacao' THEN
    IF _m.executed_at IS NULL AND _m.aprovado_via = 'modelo'
       AND NOT EXISTS (SELECT 1 FROM public.mensagem_modelo mm WHERE mm.tipo = 'lembrete_aprovacao' AND mm.aprovado_texto IS NOT NULL) THEN
      RETURN 'modelo_pausado';
    END IF;
    SELECT count(*) INTO _n
      FROM jsonb_array_elements(_m.itens) i
      JOIN public.files f ON f.id = (i->>'file_id')::uuid
     WHERE f.approval_status = 'pending' AND f.visibility = 'approval' AND f.archived_at IS NULL;
    IF _n = _total THEN
      RETURN NULL;
    END IF;
    IF EXISTS (SELECT 1 FROM public.file_approval_events e
                WHERE e.file_id IN (SELECT (i->>'file_id')::uuid FROM jsonb_array_elements(_m.itens) i)
                  AND e.event_type = 'client_approved_offline' AND e.created_at >= _m.created_at) THEN
      RETURN 'aprovado_por_fora';
    END IF;
    RETURN 'cliente_decidiu';
  END IF;

  -- Conferir a composição aprovada, inclusive alterações que não mudam o status.
  IF _total IS NULL OR _total = 0 OR _total <> (
    SELECT count(DISTINCT b.id)
    FROM jsonb_array_elements(_m.itens) i
    JOIN public.billing b ON b.id = (i->>'billing_id')::uuid AND b.client_id = _m.client_id
    WHERE b.status IN ('paid','partial','forgiven') OR b.perdao_id IS NOT NULL OR
      (b.status = 'pending' AND b.paid_date IS NULL AND COALESCE(b.paid_amount,0) = 0
       AND b.amount > 0 AND b.amount = (i->>'valor')::numeric
       AND b.due_date = (i->>'vencimento')::date AND b.due_date < (now() AT TIME ZONE 'America/Sao_Paulo')::date)
  ) THEN RETURN 'titulo_alterado'; END IF;
  SELECT count(*) FILTER (WHERE b.id IS NOT NULL
                            AND app_private.financeiro_cobranca_em_aberto(b.status, b.perdao_id, b.amount, b.paid_amount)),
         count(*) FILTER (WHERE b.id IS NOT NULL AND (b.status = 'forgiven' OR b.perdao_id IS NOT NULL))
    INTO _abertas, _perdoadas
    FROM jsonb_array_elements(_m.itens) i
    LEFT JOIN public.billing b ON b.id = (i->>'billing_id')::uuid;
  IF _abertas = _total THEN
    IF _pausada THEN RETURN 'cobranca_pausada'; END IF;
    IF _inativo THEN RETURN 'cliente_inativo'; END IF;
    RETURN NULL;
  END IF;
  IF _perdoadas = 0 THEN
    RETURN CASE WHEN _abertas = 0 THEN 'pagou' ELSE 'pagou_parte' END;
  END IF;
  IF _perdoadas + _abertas = _total THEN
    RETURN CASE WHEN _abertas = 0 THEN 'perdoado' ELSE 'perdoado_parte' END;
  END IF;
  RETURN CASE WHEN _abertas = 0 THEN 'pagou_e_perdoado' ELSE 'pagou_e_perdoado_parte' END;
END $$;
REVOKE ALL ON FUNCTION app_private.mensagem_automatica_motivo_para_parar(public.mensagem_automatica) FROM PUBLIC, anon, authenticated;

-- ───────────────────────── 9a) fila legada do Hermes: sem cobrança ─────────────────────────
-- Mesmo corpo de 20261027100000, filtrando tipo = 'cobranca' das listas. O Hermes externo lê a fila e
-- envia depois, sem conferir de novo: um perdão (ou pagamento, pausa) entre a leitura e o envio passaria.
-- Cobranças aprovadas continuam aprovadas no painel (nada é desfeito); só não saem por este caminho.
CREATE OR REPLACE FUNCTION public.mensagens_automaticas_fila_para_agente(_operator_slug text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _aberta boolean;
  _aprovados jsonb;
  _aguardando integer;
  _enviados jsonb;
BEGIN
  PERFORM app_private.agente_assume_admin(_operator_slug);
  PERFORM app_private.mensagens_automaticas_conferir();
  _aberta := app_private.mensagens_janela_aberta(now());
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'mensagem_id', m.id, 'tipo', m.tipo, 'client_id', m.client_id, 'cliente', app_private.nome_do_cliente(m.client_id),
           'mensagem', m.mensagem, 'destino', m.destino, 'enviar_ate', m.valid_until, 'aprovado_via', m.aprovado_via)
           ORDER BY m.created_at), '[]'::jsonb),
         count(*)
    INTO _aprovados, _aguardando
    FROM public.mensagem_automatica m
   WHERE m.status = 'aprovado' AND m.executed_at IS NULL AND m.valid_until > now()
     AND m.tipo <> 'cobranca';
  SELECT COALESCE(jsonb_agg(x ORDER BY x.executed_at DESC), '[]'::jsonb) INTO _enviados FROM (
    SELECT m.id AS mensagem_id, m.tipo, m.client_id, app_private.nome_do_cliente(m.client_id) AS cliente, m.executed_at, m.execution_evidence
      FROM public.mensagem_automatica m
     WHERE m.executed_at IS NOT NULL AND m.tipo <> 'cobranca' ORDER BY m.executed_at DESC LIMIT 20) x;
  RETURN jsonb_build_object(
    'janela_aberta', _aberta,
    'aprovados_para_enviar', CASE WHEN _aberta THEN _aprovados ELSE '[]'::jsonb END,
    'aguardando_a_janela', CASE WHEN _aberta THEN 0 ELSE _aguardando END,
    'enviados_recentes', _enviados,
    'como_agir', jsonb_build_array(
      'aprovados_para_enviar: o dono já aprovou. Envie o texto EXATO de mensagem no grupo de destino.recipient (WhatsApp) e registre na hora com aceleriq_mensagens_automaticas_marcar_enviado, com a evidência (grupo, data e hora, id da mensagem se houver). Sem o registro, o painel considera não enviado.',
      'Só envie com janela_aberta=true (dia útil, 9h às 18h em São Paulo). Fora dela a lista vem vazia: não insista; leia de novo na próxima hora útil.',
      'Nunca escreva outra mensagem de cobrança ou lembrete por conta própria e nunca reenvie o que já está em enviados_recentes. Lista vazia não é erro.',
      'Cobranças não passam por esta fila: elas exigem conferência imediata antes do envio, feita pelo painel.',
      'Se o cliente responder no grupo (pagou, aprovou, pediu ajuste), registre no diário do cliente; o painel para sozinho quando o pagamento ou a aprovação entra.'));
END $$;
REVOKE ALL ON FUNCTION public.mensagens_automaticas_fila_para_agente(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mensagens_automaticas_fila_para_agente(text) TO service_role;

-- ───────────────────────── 9b) conferência por ID imediatamente antes do envio ─────────────────────────
-- A conferência antiga só pode liberar lembretes. Cobrança exige reserva e consumo no servidor.
CREATE OR REPLACE FUNCTION public.mensagem_automatica_conferir_para_envio(_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _m public.mensagem_automatica%ROWTYPE;
  _motivo text;
BEGIN
  PERFORM app_private.central_review_admin();
  SELECT * INTO _m FROM public.mensagem_automatica WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'MENSAGEM_NAO_ENCONTRADA'; END IF;
  IF _m.executed_at IS NOT NULL THEN
    RETURN jsonb_build_object('mensagem_id', _m.id, 'pode_enviar', false, 'motivo', 'ja_enviada');
  END IF;
  IF _m.status <> 'aprovado' THEN
    RETURN jsonb_build_object('mensagem_id', _m.id, 'pode_enviar', false, 'motivo', COALESCE(_m.cancelado_motivo, _m.status));
  END IF;
  _motivo := app_private.mensagem_automatica_motivo_para_parar(_m);
  IF _motivo IS NOT NULL THEN
    UPDATE public.mensagem_automatica SET status = 'cancelado', cancelado_motivo = _motivo, cancelado_em = now() WHERE id = _m.id;
    RETURN jsonb_build_object('mensagem_id', _m.id, 'pode_enviar', false, 'motivo', _motivo);
  END IF;
  IF _m.valid_until <= now() THEN
    UPDATE public.mensagem_automatica SET status = 'expirado' WHERE id = _m.id;
    RETURN jsonb_build_object('mensagem_id', _m.id, 'pode_enviar', false, 'motivo', 'vencida');
  END IF;
  IF NOT app_private.mensagens_janela_aberta(now()) THEN
    RETURN jsonb_build_object('mensagem_id', _m.id, 'pode_enviar', false, 'motivo', 'janela_fechada');
  END IF;
  IF _m.tipo = 'cobranca' THEN
    RETURN jsonb_build_object('mensagem_id', _m.id, 'pode_enviar', false, 'motivo', 'reserva_obrigatoria');
  END IF;
  RETURN jsonb_build_object('mensagem_id', _m.id, 'pode_enviar', true, 'tipo', _m.tipo, 'mensagem', _m.mensagem,
                            'destino', _m.destino, 'payload_hash', _m.payload_hash, 'conferido_em', now());
END $$;
REVOKE ALL ON FUNCTION public.mensagem_automatica_conferir_para_envio(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mensagem_automatica_conferir_para_envio(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.mensagem_automatica_conferir_para_envio_por_agente(_operator_slug text, _id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM app_private.agente_assume_admin(_operator_slug);
  RETURN public.mensagem_automatica_conferir_para_envio(_id);
END $$;
REVOKE ALL ON FUNCTION public.mensagem_automatica_conferir_para_envio_por_agente(text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mensagem_automatica_conferir_para_envio_por_agente(text, uuid) TO service_role;

-- 9c. Uma reserva por aviso. Expira somente antes do consumo.
-- Consumo é autorização irrepetível, não evidência de entrega.
CREATE TABLE IF NOT EXISTS app_private.reserva_aviso_cobranca (
  aviso uuid PRIMARY KEY REFERENCES public.mensagem_automatica(id) ON DELETE RESTRICT,
  operador text NOT NULL,
  ficha uuid NOT NULL UNIQUE,
  expira_em timestamptz NOT NULL,
  consumida_em timestamptz
);
ALTER TABLE app_private.reserva_aviso_cobranca ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON app_private.reserva_aviso_cobranca FROM PUBLIC, anon, authenticated, service_role;

-- Somente backend confiável. O operador vem da identidade verificada pelo servidor.
-- NULL reserva sem entregar conteúdo. Uma ficha válida solicita a única saída.
CREATE OR REPLACE FUNCTION public.cobranca_despacho_v1(_operator_slug text, _id uuid, _ficha uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _m public.mensagem_automatica%ROWTYPE;
  _r app_private.reserva_aviso_cobranca%ROWTYPE;
  _op text := lower(btrim(_operator_slug));
  _motivo text;
  _agora timestamptz;
BEGIN
  PERFORM app_private.agente_assume_admin(_op);
  PERFORM app_private.central_review_admin();
  SELECT * INTO _m FROM public.mensagem_automatica WHERE id = _id FOR UPDATE;
  IF NOT FOUND OR _m.tipo IS DISTINCT FROM 'cobranca' OR _m.status IS DISTINCT FROM 'aprovado'
     OR _m.executed_at IS NOT NULL THEN
    RETURN jsonb_build_object('pode_enviar',false,'motivo','indisponivel');
  END IF;
  SELECT * INTO _r FROM app_private.reserva_aviso_cobranca WHERE aviso = _id FOR UPDATE;
  IF _r.consumida_em IS NOT NULL THEN
    RETURN jsonb_build_object('pode_enviar',false,'motivo','consumida');
  END IF;
  IF _ficha IS NULL THEN
    _agora := clock_timestamp();
    IF _r.expira_em > _agora OR _m.valid_until IS NULL OR _m.valid_until <= _agora THEN
      RETURN jsonb_build_object('pode_enviar',false,'motivo','indisponivel');
    END IF;
    INSERT INTO app_private.reserva_aviso_cobranca(aviso,operador,ficha,expira_em)
      VALUES (_id,_op,gen_random_uuid(),least(_m.valid_until,_agora + interval '30 seconds'))
      ON CONFLICT (aviso) DO UPDATE SET operador=excluded.operador, ficha=excluded.ficha, expira_em=excluded.expira_em
      RETURNING * INTO _r;
    RETURN jsonb_build_object('pode_enviar',false,'ficha',_r.ficha,'expira_em',_r.expira_em);
  END IF;
  IF _r.ficha IS DISTINCT FROM _ficha OR _r.operador IS DISTINCT FROM _op THEN
    RETURN jsonb_build_object('pode_enviar',false,'motivo','reserva_invalida');
  END IF;

  -- Aguardar baixas e perdões concorrentes. Reconsultar em outra instrução, com
  -- visão atualizada após a espera. Ordem estável para avisos com vários títulos.
  PERFORM b.id FROM public.billing b
    WHERE b.id IN (SELECT (i->>'billing_id')::uuid FROM jsonb_array_elements(_m.itens) i)
    ORDER BY b.id FOR UPDATE;
  PERFORM 1 FROM public.profiles WHERE id = _m.client_id FOR SHARE;
  _motivo := app_private.mensagem_automatica_motivo_para_parar(_m);
  IF _motivo IS NOT NULL THEN
    UPDATE public.mensagem_automatica SET status='cancelado',cancelado_motivo=_motivo,
      cancelado_em=clock_timestamp() WHERE id=_id;
    RETURN jsonb_build_object('pode_enviar',false,'motivo',_motivo);
  END IF;
  _agora := clock_timestamp();
  IF _agora >= _r.expira_em OR _agora >= _m.valid_until
     OR app_private.mensagens_janela_aberta(_agora) IS NOT TRUE THEN
    RETURN jsonb_build_object('pode_enviar',false,'motivo','fora_do_prazo');
  END IF;
  UPDATE app_private.reserva_aviso_cobranca SET consumida_em=_agora
    WHERE aviso=_id AND ficha=_ficha AND consumida_em IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'RESERVA_PERDIDA'; END IF;
  RETURN jsonb_build_object('pode_enviar',true,'mensagem_id',_id,'tipo',_m.tipo,
    'mensagem',_m.mensagem,'destino',_m.destino,'payload_hash',_m.payload_hash,
    'chave','cobranca:' || _id::text,'expira_em',_r.expira_em);
END $$;
REVOKE ALL ON FUNCTION public.cobranca_despacho_v1(text,uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cobranca_despacho_v1(text,uuid,uuid) TO service_role;
