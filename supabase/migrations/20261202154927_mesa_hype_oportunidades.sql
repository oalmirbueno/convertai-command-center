-- HYPE DO MÊS: OPORTUNIDADES REGISTRADAS (02/12/2026, MCP 2.51.0, pedido do Radar)
--
-- Migration incremental, só de acréscimo, no mesmo banco. Do preflight para baixo o SQL é, linha a linha, o de
-- docs/mesa/HYPE-OPORTUNIDADES-proposta.sql (lá estão o porquê de cada decisão; os testes de banco descartável
-- são HYPE-OPORTUNIDADES-teste.sql e -teste-concorrencia.sql). src/test/hype-oportunidades.test.tsx trava essa
-- igualdade. Aplicação só pelo workflow forward-only, com backup restaurável e autorização explícita.
--
-- O que cria (nenhuma tabela, coluna, índice, política ou função existente muda; mesa_hypes fica como está):
--   1. public.mesa_hype_oportunidades: uma linha por oportunidade, à parte da leitura gerada.
--   2. public.mesa_hype_registrar_oportunidade(...): a única porta de escrita, como a pessoa da credencial.
--
-- Idempotência: UNIQUE (client_id, fonte, titulo), sem a semana, decidida no INSERT ... ON CONFLICT DO NOTHING.
-- Repetir devolve a linha que já existe (criada=false) e nada nela muda; não há UPDATE nem DELETE.
-- Cliente: só a equipe (is_staff) com acesso a ESTE cliente (can_access_client) e cliente não apagado.
-- Só registra: não envia mensagem, não gera conteúdo, não cria tarefa, não agenda e não publica.
--
-- Rodar duas vezes: o preflight falha fechado se a tabela já existir (este SQL só cria, nunca recria).
-- Rollback lógico, sem perder dado: docs/mesa/HYPE-OPORTUNIDADES-rollback.sql (tira o EXECUTE da função).

-- ─── Preflight (falha fechado: nada é criado se o banco não for o esperado) ───

DO $preflight$
BEGIN
  IF to_regclass('public.mesa_hypes') IS NULL THEN
    RAISE EXCEPTION 'preflight: public.mesa_hypes não existe neste banco';
  END IF;
  IF to_regclass('public.profiles') IS NULL THEN
    RAISE EXCEPTION 'preflight: public.profiles não existe neste banco';
  END IF;
  IF to_regprocedure('public.is_staff(uuid)') IS NULL OR to_regprocedure('public.can_access_client(uuid)') IS NULL THEN
    RAISE EXCEPTION 'preflight: is_staff(uuid) ou can_access_client(uuid) ausente';
  END IF;
  IF to_regprocedure('auth.uid()') IS NULL THEN
    RAISE EXCEPTION 'preflight: auth.uid() ausente';
  END IF;
  -- Este SQL não recria nem altera: se a tabela já existe, pare e confira à mão.
  IF to_regclass('public.mesa_hype_oportunidades') IS NOT NULL THEN
    RAISE EXCEPTION 'preflight: public.mesa_hype_oportunidades já existe; este SQL só cria';
  END IF;
END
$preflight$;

-- ─── 1) Tabela ───────────────────────────────────────────────────────────

CREATE TABLE public.mesa_hype_oportunidades (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  -- Segunda-feira da semana (fuso de São Paulo), como mesa_hypes.semana.
  semana date NOT NULL,
  titulo text NOT NULL,
  tipo text NOT NULL,
  -- Quanto serve a este cliente, de 0 a 10 (a mesma escala da nota do Jev nos itens de mesa_hypes). Opcional.
  nota numeric(3, 1),
  fonte text NOT NULL,
  data_fonte date NOT NULL,
  -- Último dia em que a oportunidade ainda vale.
  validade date NOT NULL,
  destino text NOT NULL,
  gancho text NOT NULL,
  -- Quem registrou: sempre auth.uid() da credencial (a função não aceita outro valor).
  criado_por uuid NOT NULL,
  criado_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT mesa_hype_oportunidades_semana_segunda CHECK (extract(isodow FROM semana) = 1),
  CONSTRAINT mesa_hype_oportunidades_titulo_ok CHECK (
    titulo = btrim(regexp_replace(titulo, '\s+', ' ', 'g')) AND char_length(titulo) BETWEEN 3 AND 160
  ),
  CONSTRAINT mesa_hype_oportunidades_tipo_ok CHECK (tipo IN ('hype', 'nicho')),
  CONSTRAINT mesa_hype_oportunidades_nota_ok CHECK (nota IS NULL OR (nota >= 0 AND nota <= 10)),
  -- Só https, ASCII visível (a URL chega codificada), sem usuário e senha, até 1000 caracteres.
  CONSTRAINT mesa_hype_oportunidades_fonte_https CHECK (
    char_length(fonte) BETWEEN 12 AND 1000
    AND fonte ~ '^https://[!-~]+$'
    AND fonte !~ '^https://[^/?#]*@'
  ),
  CONSTRAINT mesa_hype_oportunidades_datas_ok CHECK (validade >= data_fonte AND validade >= semana),
  CONSTRAINT mesa_hype_oportunidades_destino_ok CHECK (destino IN ('orion', 'vega', 'corte', 'gancho', 'trafe', 'prisma')),
  CONSTRAINT mesa_hype_oportunidades_gancho_ok CHECK (
    gancho = btrim(regexp_replace(gancho, '\s+', ' ', 'g')) AND char_length(gancho) BETWEEN 3 AND 300
  ),
  -- A idempotência do pedido: a mesma fonte com o mesmo título é uma oportunidade só, em qualquer semana.
  -- Cabe no índice: 16 bytes + até 1000 (ASCII) + até 160 caracteres (640 bytes em UTF-8).
  CONSTRAINT mesa_hype_oportunidades_unica UNIQUE (client_id, fonte, titulo)
);

CREATE INDEX mesa_hype_oportunidades_semana_idx
  ON public.mesa_hype_oportunidades (client_id, semana DESC, criado_em DESC);

COMMENT ON TABLE public.mesa_hype_oportunidades IS
  'Oportunidades registradas no Hype do Mês (MCP aceleriq_mesa_hype_registrar_oportunidade). Só acréscimo: à parte da linha gerada de mesa_hypes, que o gerador sobrescreve. Escrita só pela função mesa_hype_registrar_oportunidade; nenhuma linha é alterada depois de criada.';
COMMENT ON COLUMN public.mesa_hype_oportunidades.semana IS 'Segunda-feira da semana (segunda a domingo, America/Sao_Paulo).';
COMMENT ON COLUMN public.mesa_hype_oportunidades.destino IS 'Para quem vai a sugestão: orion, vega, corte, gancho, trafe ou prisma. Só rótulo: nada é enviado.';

ALTER TABLE public.mesa_hype_oportunidades ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.mesa_hype_oportunidades FROM PUBLIC, anon, authenticated, service_role;

-- A equipe lê as do cliente a que tem acesso (a mesma política de mesa_hypes). O cliente do portal não lê.
CREATE POLICY mesa_hype_oportunidades_equipe_le ON public.mesa_hype_oportunidades
FOR SELECT TO authenticated
USING (public.is_staff((select auth.uid())) AND public.can_access_client(client_id));

GRANT SELECT ON public.mesa_hype_oportunidades TO authenticated;
-- A leitura do MCP usa a chave de serviço (e confere o cliente no código). Só SELECT: nem a chave de serviço
-- insere, altera ou apaga direto; a escrita passa pela função abaixo.
GRANT SELECT ON public.mesa_hype_oportunidades TO service_role;

-- ─── 2) A única porta de escrita ─────────────────────────────────────────

CREATE FUNCTION public.mesa_hype_registrar_oportunidade(
  p_client_id uuid,
  p_semana date,
  p_titulo text,
  p_tipo text,
  p_fonte text,
  p_data_fonte date,
  p_validade date,
  p_destino text,
  p_gancho text,
  p_nota numeric DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  _ator uuid := auth.uid();
  _hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  _titulo text := btrim(regexp_replace(COALESCE(p_titulo, ''), '\s+', ' ', 'g'));
  _gancho text := btrim(regexp_replace(COALESCE(p_gancho, ''), '\s+', ' ', 'g'));
  _fonte text := btrim(COALESCE(p_fonte, ''));
  _tipo text := lower(btrim(COALESCE(p_tipo, '')));
  _destino text := lower(btrim(COALESCE(p_destino, '')));
  _linha public.mesa_hype_oportunidades%ROWTYPE;
  _criada boolean := false;
BEGIN
  -- Só a equipe autenticada, e só no cliente a que ela tem acesso. O cliente do portal nunca passa daqui.
  IF _ator IS NULL OR NOT public.is_staff(_ator) THEN
    RAISE EXCEPTION 'só a equipe da agência registra oportunidade no Hype' USING ERRCODE = '42501';
  END IF;
  IF p_client_id IS NULL OR NOT public.can_access_client(p_client_id) THEN
    RAISE EXCEPTION 'cliente não encontrado ou sem acesso a este cliente' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = p_client_id AND p.deleted_at IS NULL) THEN
    RAISE EXCEPTION 'cliente não encontrado ou sem acesso a este cliente' USING ERRCODE = '42501';
  END IF;

  IF p_semana IS NULL OR extract(isodow FROM p_semana) <> 1 THEN
    RAISE EXCEPTION 'semana é a segunda-feira da semana (AAAA-MM-DD, segunda a domingo em São Paulo)' USING ERRCODE = '22023';
  END IF;
  IF p_semana > _hoje + 371 THEN
    RAISE EXCEPTION 'semana longe demais: no máximo um ano à frente' USING ERRCODE = '22023';
  END IF;
  IF char_length(_titulo) NOT BETWEEN 3 AND 160 THEN
    RAISE EXCEPTION 'titulo precisa ter de 3 a 160 caracteres' USING ERRCODE = '22023';
  END IF;
  IF _tipo NOT IN ('hype', 'nicho') THEN
    RAISE EXCEPTION 'tipo é hype ou nicho' USING ERRCODE = '22023';
  END IF;
  IF p_nota IS NOT NULL AND (p_nota < 0 OR p_nota > 10) THEN
    RAISE EXCEPTION 'nota vai de 0 a 10' USING ERRCODE = '22023';
  END IF;
  IF char_length(_fonte) NOT BETWEEN 12 AND 1000 OR _fonte !~ '^https://[!-~]+$' OR _fonte ~ '^https://[^/?#]*@' THEN
    RAISE EXCEPTION 'fonte precisa ser uma URL https, sem usuário e senha, com até 1000 caracteres' USING ERRCODE = '22023';
  END IF;
  IF p_data_fonte IS NULL OR p_validade IS NULL THEN
    RAISE EXCEPTION 'data_fonte e validade são obrigatórias (AAAA-MM-DD)' USING ERRCODE = '22023';
  END IF;
  -- Um dia de folga: a fonte pode ter saído "amanhã" em outro fuso.
  IF p_data_fonte > _hoje + 1 THEN
    RAISE EXCEPTION 'data_fonte não pode estar no futuro' USING ERRCODE = '22023';
  END IF;
  IF p_validade < p_data_fonte OR p_validade < p_semana THEN
    RAISE EXCEPTION 'validade não pode ser antes da data da fonte nem antes da semana' USING ERRCODE = '22023';
  END IF;
  IF _destino NOT IN ('orion', 'vega', 'corte', 'gancho', 'trafe', 'prisma') THEN
    RAISE EXCEPTION 'destino é orion, vega, corte, gancho, trafe ou prisma' USING ERRCODE = '22023';
  END IF;
  IF char_length(_gancho) NOT BETWEEN 3 AND 300 THEN
    RAISE EXCEPTION 'gancho precisa ter de 3 a 300 caracteres' USING ERRCODE = '22023';
  END IF;

  -- Já existe (em qualquer semana)? Devolve a que existe, intacta. Vem antes da regra de "já venceu" para
  -- repetir um registro antigo continuar sendo só um replay, e não um erro.
  SELECT * INTO _linha FROM public.mesa_hype_oportunidades o
   WHERE o.client_id = p_client_id AND o.fonte = _fonte AND o.titulo = _titulo;

  IF NOT FOUND THEN
    IF p_validade < _hoje THEN
      RAISE EXCEPTION 'esta oportunidade já venceu (validade antes de hoje)' USING ERRCODE = '22023';
    END IF;
    -- A corrida se decide aqui: duas chamadas iguais ao mesmo tempo, uma insere e a outra espera a primeira
    -- confirmar e não faz nada. Nunca há UPDATE.
    INSERT INTO public.mesa_hype_oportunidades
      (client_id, semana, titulo, tipo, nota, fonte, data_fonte, validade, destino, gancho, criado_por)
    VALUES
      (p_client_id, p_semana, _titulo, _tipo, round(p_nota, 1), _fonte, p_data_fonte, p_validade, _destino, _gancho, _ator)
    ON CONFLICT ON CONSTRAINT mesa_hype_oportunidades_unica DO NOTHING
    RETURNING * INTO _linha;

    IF FOUND THEN
      _criada := true;
    ELSE
      SELECT * INTO _linha FROM public.mesa_hype_oportunidades o
       WHERE o.client_id = p_client_id AND o.fonte = _fonte AND o.titulo = _titulo;
      IF NOT FOUND THEN
        -- Só acontece fora do READ COMMITTED (a outra transação confirmou depois da nossa fotografia).
        RAISE EXCEPTION 'registro simultâneo desta oportunidade: leia aceleriq_mesa_hype antes de repetir' USING ERRCODE = '40001';
      END IF;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'criada', _criada,
    'ja_existia', NOT _criada,
    'oportunidade', jsonb_build_object(
      'id', _linha.id,
      'client_id', _linha.client_id,
      'semana', _linha.semana,
      'titulo', _linha.titulo,
      'tipo', _linha.tipo,
      'nota', _linha.nota,
      'fonte', _linha.fonte,
      'data_fonte', _linha.data_fonte,
      'validade', _linha.validade,
      'destino', _linha.destino,
      'gancho', _linha.gancho,
      'criado_por', _linha.criado_por,
      'criado_em', _linha.criado_em
    )
  );
END;
$function$;

COMMENT ON FUNCTION public.mesa_hype_registrar_oportunidade(uuid, date, text, text, text, date, date, text, text, numeric) IS
  'Registra uma oportunidade no Hype do Mês como a pessoa da credencial (equipe com acesso ao cliente). Idempotente por (client_id, fonte, titulo) em qualquer semana: repetir devolve a existente, sem alterar. Não envia mensagem, não gera conteúdo, não cria tarefa, não agenda e não publica.';

REVOKE ALL ON FUNCTION public.mesa_hype_registrar_oportunidade(uuid, date, text, text, text, date, date, text, text, numeric) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.mesa_hype_registrar_oportunidade(uuid, date, text, text, text, date, date, text, text, numeric) TO authenticated;
