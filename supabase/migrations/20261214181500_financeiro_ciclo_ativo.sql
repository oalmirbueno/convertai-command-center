-- Só serviço ativo pode gerar um novo ciclo. Não preencher retroativamente meses de pausa ao reativar.
-- Não altera títulos nem agenda execuções. cobranca_pausada silencia lembretes, não é status do plano.
-- Rollback lógico: restaurar as funções de 20261030190000 e 20261114190000.
-- Marco definido pelo servidor apenas nas transições. Não reescrever períodos já emitidos.
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS ciclo_reativado_em date;
CREATE OR REPLACE FUNCTION app_private.marcar_reativacao_financeira()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  NEW.ciclo_reativado_em := CASE WHEN OLD.plan_status IS DISTINCT FROM 'active' AND NEW.plan_status = 'active'
    THEN (now() AT TIME ZONE 'America/Sao_Paulo')::date ELSE OLD.ciclo_reativado_em END;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION app_private.marcar_reativacao_financeira() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS marcar_reativacao_financeira ON public.profiles;
CREATE TRIGGER marcar_reativacao_financeira BEFORE UPDATE OF plan_status, ciclo_reativado_em ON public.profiles
FOR EACH ROW EXECUTE FUNCTION app_private.marcar_reativacao_financeira();

CREATE OR REPLACE FUNCTION app_private.renovacao_ao_pagar()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  _perfil record;
  _hoje date := (pg_catalog.now() AT TIME ZONE 'America/Sao_Paulo')::date;
  _nova date;
  _ainda_vencida boolean;
BEGIN
  IF NEW.type IS DISTINCT FROM 'renewal'
     OR NEW.status IS DISTINCT FROM 'paid'
     OR OLD.status IS NOT DISTINCT FROM 'paid' THEN
    RETURN NULL;
  END IF;

  -- Trava o perfil: dois pagamentos do mesmo cliente ao mesmo tempo avançam
  -- um de cada vez.
  SELECT p.id, p.ciclo_reativado_em, p.client_type, p.plan_status, p.plan_renewal_date, p.plan_value, p.plan_name,
         p.overdue_since, p.deleted_at, p.services_config
    INTO _perfil
    FROM public.profiles AS p
   WHERE p.id = NEW.client_id
   FOR UPDATE;

  IF NOT FOUND
     OR _perfil.deleted_at IS NOT NULL
     OR _perfil.plan_renewal_date IS NULL
     OR _perfil.plan_status IS DISTINCT FROM 'active'
     OR _perfil.client_type = 'one_off'
     OR COALESCE((_perfil.services_config ->> 'internal_company')::boolean, false) THEN
    RETURN NULL;
  END IF;

  IF NEW.due_date < _perfil.plan_renewal_date THEN
    RETURN NULL;
  END IF;

  _nova := (GREATEST(_perfil.plan_renewal_date, NEW.due_date) + INTERVAL '1 month')::date;

  IF _nova < _perfil.ciclo_reativado_em THEN
    _nova := app_private.extras_vencimento(_perfil.ciclo_reativado_em, extract(day from _perfil.plan_renewal_date)::integer);
    IF _nova < _perfil.ciclo_reativado_em THEN
      _nova := app_private.extras_vencimento((_nova + interval '1 month')::date, extract(day from _perfil.plan_renewal_date)::integer);
    END IF;
  END IF;

  _ainda_vencida := EXISTS (
    SELECT 1 FROM public.billing AS b
     WHERE b.client_id = NEW.client_id
       AND b.id <> NEW.id
       AND b.status = 'pending'
       AND b.type IS DISTINCT FROM 'ads_recharge'
       AND b.amount > 0
       AND b.due_date < _hoje
  );

  UPDATE public.profiles AS p
     SET plan_renewal_date = _nova,
         overdue_since = CASE WHEN _ainda_vencida THEN p.overdue_since ELSE NULL END
   WHERE p.id = NEW.client_id;

  UPDATE public.projects AS pr
     SET status = 'active'
   WHERE pr.client_id = NEW.client_id
     AND pr.status = 'paused'
     AND pr.deleted_at IS NULL;

  IF NOT EXISTS (
    SELECT 1 FROM public.billing AS b
     WHERE b.client_id = NEW.client_id
       AND b.type = 'renewal'
       AND b.status IS DISTINCT FROM 'cancelled'
       AND b.due_date = _nova
  ) THEN
    INSERT INTO public.billing (client_id, type, amount, due_date, description)
    VALUES (
      NEW.client_id,
      'renewal',
      COALESCE(NULLIF(_perfil.plan_value, 0), NULLIF(NEW.paid_amount, 0), NEW.amount),
      _nova,
      CASE WHEN NULLIF(pg_catalog.btrim(_perfil.plan_name), '') IS NOT NULL
           THEN 'Renovação · ' || pg_catalog.btrim(_perfil.plan_name)
           ELSE 'Renovação Mensal' END
    );
  END IF;

  RETURN NULL;
END;
$function$;

CREATE OR REPLACE FUNCTION app_private.extras_gerar_mensais(_hoje date DEFAULT NULL)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  _dia date := COALESCE(_hoje, (now() AT TIME ZONE 'America/Sao_Paulo')::date);
  _e public.client_extras%ROWTYPE;
  _mes date;
  _ate date;
  _retomada date;
  _vence date;
  _criadas integer := 0;
BEGIN
  FOR _e IN
    SELECT x.* FROM public.client_extras x
      JOIN public.profiles p ON p.id = x.client_id
     WHERE x.cobranca = 'mensal' AND x.status = 'ativo' AND x.inicio IS NOT NULL AND x.valor > 0
       AND p.deleted_at IS NULL AND p.plan_status = 'active'
       AND NOT COALESCE((p.services_config ->> 'internal_company')::boolean, false)
     FOR UPDATE OF p, x
  LOOP
    SELECT ciclo_reativado_em INTO _retomada FROM public.profiles WHERE id = _e.client_id;
    _ate := date_trunc('month', _dia)::date;
    IF app_private.extras_vencimento((_ate + interval '1 month')::date, COALESCE(_e.dia_vencimento, EXTRACT(DAY FROM _e.inicio)::integer)) <= _dia + 10 THEN
      _ate := (_ate + interval '1 month')::date;
    END IF;
    _mes := GREATEST(date_trunc('month', _e.inicio)::date, date_trunc('month', _dia)::date);
    WHILE _mes <= _ate LOOP
      _vence := CASE WHEN _mes = date_trunc('month', _e.inicio)::date THEN _e.inicio
        ELSE app_private.extras_vencimento(_mes, COALESCE(_e.dia_vencimento, EXTRACT(DAY FROM _e.inicio)::integer)) END;
      IF (_e.encerrado_em IS NULL OR _vence <= _e.encerrado_em)
         AND (_retomada IS NULL OR _vence >= _retomada) THEN
        IF app_private.extras_cobranca_do_mes(_e, _mes, false, NULL, _vence) IS NOT NULL THEN
          _criadas := _criadas + 1;
        END IF;
      END IF;
      _mes := (_mes + interval '1 month')::date;
    END LOOP;
  END LOOP;
  RETURN _criadas;
END;
$$;
REVOKE ALL ON FUNCTION app_private.extras_gerar_mensais(date) FROM PUBLIC, anon, authenticated;

-- Projeção do titular. Nunca retorna anotações, comissão interna ou dados de outra conta.
CREATE OR REPLACE FUNCTION public.meus_adicionais_ciclo_v1()
RETURNS TABLE(id uuid, client_id uuid, nome text, cobranca text, valor numeric, inicio date,
 dia_vencimento integer, status text, encerrado_em date)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT x.id,x.client_id,x.nome,x.cobranca,x.valor,x.inicio,x.dia_vencimento,x.status,x.encerrado_em
 FROM public.client_extras x WHERE x.client_id = auth.uid() AND x.cobranca IN ('mensal','unico')
$$;
REVOKE ALL ON FUNCTION public.meus_adicionais_ciclo_v1() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.meus_adicionais_ciclo_v1() TO authenticated;
