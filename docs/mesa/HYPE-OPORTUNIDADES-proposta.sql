-- HYPE DO MÊS: OPORTUNIDADES REGISTRADAS (PROPOSTA, NÃO APLICADA) (02/12/2026)
--
-- ESTE ARQUIVO NÃO É UMA MIGRATION. Fica em docs/ de propósito: não está em supabase/migrations, não entra no
-- manifesto (supabase/migration-manifest.sha256) nem no histórico declarado do banco remoto
-- (supabase/production-migration-baseline.json), e nenhum workflow o aplica. Para virar migration é preciso um
-- lote próprio, com o registro nos dois manifestos (hash calculado pelo script do projeto, nunca à mão),
-- preflight, backup restaurável e autorização explícita (AGENTS.md, "Mudança de schema").
--
-- 02/12/2026: esse lote existe. A migration é supabase/migrations/20261202154927_mesa_hype_oportunidades.sql,
-- com o mesmo SQL daqui do preflight para baixo (src/test/hype-oportunidades.test.tsx trava a igualdade). Este
-- arquivo segue como a proposta comentada e a base dos testes de banco descartável; mudar um exige mudar o outro
-- numa migration nova, nunca editando a que já foi registrada.
--
-- Ensaiado em PostgreSQL descartável com registros de teste. Em produção, a aplicação aguarda a restauração
-- verificada do backup. A checagem do banco está em docs/mesa/HYPE-OPORTUNIDADES-teste.sql.
--
-- Pedido do Radar: registrar no Hype do Mês uma oportunidade que ele achou (assunto, fonte, validade, para
-- quem vai e o gancho), visível no painel (Mês > Radar do nicho > Da semana) e na leitura do MCP
-- (aceleriq_mesa_hype). Ferramenta: aceleriq_mesa_hype_registrar_oportunidade.
--
-- Por que uma tabela nova e não mesa_hypes.itens: mesa_hypes tem UMA linha por cliente e semana, e o gerador
-- (agente-calendario, buscar_hypes) faz upsert nessa linha com a lista inteira. Guardar a oportunidade dentro
-- de itens seria perder tudo no próximo "Buscar o que está em alta agora". Aqui o registro é à parte e só de
-- acréscimo: o gerador, a linha da semana e o payload dela continuam exatamente como são.
--
-- O que este SQL cria (só acréscimo: nenhuma tabela, coluna, índice, política ou função existente muda):
--   1. public.mesa_hype_oportunidades: uma linha por oportunidade.
--   2. public.mesa_hype_registrar_oportunidade(...): a única porta de escrita.
--
-- Semana: `semana` é a SEGUNDA-FEIRA da semana (segunda a domingo, fuso America/Sao_Paulo), a mesma regra de
-- mesa_hypes.semana, de segundaDaSemana() no agente-calendario e de segundaDaSemanaIso() na tela. O banco
-- recusa qualquer outro dia (CHECK isodow = 1).
--
-- Idempotência (pedido explícito): a chave é (client_id, fonte, titulo), SEM a semana. A mesma fonte com o
-- mesmo título para o mesmo cliente é uma oportunidade só, em qualquer semana e sob chamadas simultâneas:
--   - UNIQUE (client_id, fonte, titulo) decide a corrida no banco (INSERT ... ON CONFLICT DO NOTHING);
--   - quem chega depois recebe a linha que já existe, com criada=false, e NADA nela muda (nem a semana);
--   - não há UPDATE nem DELETE nesta função, e nenhum papel da API (anon, authenticated, service_role) tem
--     INSERT, UPDATE ou DELETE na tabela. Sobrescrever uma oportunidade não é possível por aqui.
-- Título e gancho entram com os espaços normalizados (um só entre palavras, sem sobra nas pontas); a fonte
-- entra como veio, sem espaço nas pontas. O MCP normaliza a URL antes (host em minúsculas, sem o #trecho).
--
-- Quem pode: a função roda como a PESSOA da credencial (auth.uid()), nunca com a chave de serviço. Só a
-- equipe (is_staff) com acesso a ESTE cliente (can_access_client, a mesma guarda das políticas da Mesa).
-- criado_por é sempre auth.uid(): não existe parâmetro de autor, de operador nem de slug.
--
-- Destino: lista fechada orion, vega, corte, gancho, trafe, prisma (slug em minúsculas, como
-- internal_operators.slug). É só o destinatário da sugestão: não há chave estrangeira para internal_operators
-- (o elenco muda por dado e "vega" e "gancho" não constam das migrations versionadas), nada é enviado a
-- ninguém e nenhuma tarefa, mensagem, geração ou publicação nasce daqui.
--
-- Rollback lógico (nada de dado é perdido): docs/mesa/HYPE-OPORTUNIDADES-rollback.sql. Em resumo, tirar o
-- EXECUTE da função (ninguém mais registra) e, se for o caso, o SELECT da tabela. A tabela e as linhas ficam.
-- O MCP e a tela já tratam a tabela ausente ou sem permissão como "sem oportunidades", sem erro.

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
