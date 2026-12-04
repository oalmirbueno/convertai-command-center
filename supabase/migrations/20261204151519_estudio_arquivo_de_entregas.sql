-- 04/12/2026: baixa administrativa da entrega reprovada do Estúdio (revisão técnica do PR #174).
--
-- Situação: PR em rascunho. A produção continua pendente e depende de autorização explícita do Almir.
-- Esta migration não foi aplicada em nenhum banco de produção.
-- Validação: o SQL foi validado só em PostgreSQL isolado, com 20 verificações, sobre uma base de
-- testes sintética. Produção pendente.
--
-- Por que existe: o protótipo gravava o marcador dentro de estudio_trabalhos.direcao. O gatilho
-- estudio_trabalhos_tocar renovava atualizado_em e, com peças que compartilham a mesma pauta ou o
-- mesmo post, a Agenda e os avisos passavam a apontar para a peça reprovada. Aqui o marcador mora em
-- uma tabela própria, por trabalho e rodada de entrega. Nenhuma linha de estudio_trabalhos é alterada.
--
-- O que esta migration faz (só objetos novos):
--
-- A) public.estudio_entrega_arquivos: um marcador por (trabalho_id, rodada). Desfazer não apaga:
--    grava desarquivado_em/desarquivado_por, e arquivar de novo reaproveita a mesma linha.
--    Sem FK para estudio_trabalhos ou profiles, de propósito: uma FK criaria gatilhos de integridade
--    e pediria lock em tabelas quentes. A função abaixo confere trabalho e cliente sob lock.
--
-- B) RLS: a equipe (is_staff) com acesso ao cliente (can_access_client) lê. Ninguém escreve direto:
--    authenticated e service_role só têm SELECT. A única escrita é a função C.
--
-- C) public.estudio_arquivar_entrega_reprovada(...): transacional. Trava a linha do trabalho
--    (SELECT ... FOR UPDATE, que não dispara gatilhos nem muda atualizado_em), confere cliente,
--    tipo 'social', origem 'mesa', entrega 'reprovado' e a rodada esperada, e grava só na tabela A.
--    Idempotente e reversível. Executa só como service_role, chamada pela ação reprovado_arquivar da
--    estudio-arte, que antes confere is_staff e can_access_client com o JWT de quem pediu.
--
-- D) public.estudio_trabalhos_com_baixa: view security_invoker, só para service_role (leitura do MCP).
--    Expõe arquivado_internamente para o filtro rodar antes da paginação.
--
-- O que esta migration NÃO faz: não altera estudio_trabalhos, tasks, editorial_posts,
-- editorial_publications, files, file_approval_events, storage, aprovações, filas ou políticas
-- existentes. Não faz backfill e não contém ids reais. O marcador legado da arte rápida
-- (direcao.arte_rapida.arquivada_em) continua só sendo lido.
--
-- Rollback lógico (sem perder a trilha): docs/mesa/ESTUDIO-ARQUIVAR-REPROVADA.md, seção "Rollback".

-- ─── A) Tabela ──────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.estudio_entrega_arquivos (
  trabalho_id uuid NOT NULL,
  rodada integer NOT NULL CHECK (rodada >= 1),
  client_id uuid NOT NULL,
  arquivado_em timestamptz NOT NULL DEFAULT now(),
  arquivado_por uuid NOT NULL,
  motivo text CHECK (motivo IS NULL OR char_length(motivo) <= 500),
  desarquivado_em timestamptz,
  desarquivado_por uuid,
  CONSTRAINT estudio_entrega_arquivos_pkey PRIMARY KEY (trabalho_id, rodada),
  CONSTRAINT estudio_entrega_arquivos_desfazer_check CHECK ((desarquivado_em IS NULL) = (desarquivado_por IS NULL))
);

COMMENT ON TABLE public.estudio_entrega_arquivos IS
  'Baixa administrativa da entrega reprovada do Estúdio, por trabalho e rodada. Só a função estudio_arquivar_entrega_reprovada escreve.';

CREATE INDEX IF NOT EXISTS estudio_entrega_arquivos_cliente_ativos_idx
  ON public.estudio_entrega_arquivos (client_id, trabalho_id)
  WHERE desarquivado_em IS NULL;

-- ─── B) Acesso ──────────────────────────────────────────────────────────────

ALTER TABLE public.estudio_entrega_arquivos ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.estudio_entrega_arquivos FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.estudio_entrega_arquivos TO authenticated, service_role;

DROP POLICY IF EXISTS estudio_entrega_arquivos_equipe_le ON public.estudio_entrega_arquivos;
CREATE POLICY estudio_entrega_arquivos_equipe_le
ON public.estudio_entrega_arquivos
FOR SELECT TO authenticated
USING (
  public.is_staff((select auth.uid()))
  AND public.can_access_client(client_id)
);

-- ─── C) A escrita ───────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.estudio_arquivar_entrega_reprovada(
  p_trabalho_id uuid,
  p_client_id uuid,
  p_rodada integer,
  p_ator uuid,
  p_desfazer boolean DEFAULT false,
  p_motivo text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  _t record;
  _m public.estudio_entrega_arquivos%ROWTYPE;
  _motivo text := NULLIF(left(btrim(COALESCE(p_motivo, '')), 500), '');
  _base jsonb;
BEGIN
  IF p_trabalho_id IS NULL OR p_client_id IS NULL OR p_rodada IS NULL OR p_rodada < 1 THEN
    RAISE EXCEPTION 'trabalho, cliente e rodada são obrigatórios' USING ERRCODE = '22023';
  END IF;
  -- Defesa em profundidade: a estudio-arte já conferiu is_staff e can_access_client com o JWT.
  IF p_ator IS NULL OR NOT public.is_staff(p_ator) THEN
    RAISE EXCEPTION 'só a equipe da agência dá baixa em entrega do Estúdio' USING ERRCODE = '42501';
  END IF;

  -- Lock na linha do trabalho: aprovação, reentrega ou reabertura esperam o fim desta transação.
  SELECT t.id, t.client_id, t.task_id, t.post_id, t.tipo, t.origem, t.entrega_status, t.entrega_rodada,
         NULLIF(t.direcao -> 'arte_rapida' ->> 'arquivada_em', '') AS legado
    INTO _t
    FROM public.estudio_trabalhos t
   WHERE t.id = p_trabalho_id
     FOR UPDATE;

  -- Outro cliente responde como inexistente: não revela trabalho de outro silo.
  IF NOT FOUND OR _t.client_id IS DISTINCT FROM p_client_id THEN
    RETURN jsonb_build_object('ok', false, 'codigo', 'trabalho_inexistente', 'mensagem', 'Trabalho do estúdio não encontrado para este cliente.');
  END IF;

  _base := jsonb_build_object(
    'trabalho_id', _t.id, 'client_id', _t.client_id, 'task_id', _t.task_id, 'post_id', _t.post_id,
    'entrega_status', _t.entrega_status, 'entrega_rodada', _t.entrega_rodada, 'rodada', p_rodada,
    'arte_rapida_arquivada_em', _t.legado
  );

  IF _t.tipo IS DISTINCT FROM 'social' THEN
    RETURN _base || jsonb_build_object('ok', false, 'codigo', 'anuncio', 'mensagem', 'Criativo de anúncio segue pela Mesa Ads; não recebe baixa por aqui.');
  END IF;
  IF _t.origem IS DISTINCT FROM 'mesa' THEN
    RETURN _base || jsonb_build_object('ok', false, 'codigo', 'laboratorio', 'mensagem', 'Trabalho do Laboratório não passa por aprovação.');
  END IF;

  IF p_desfazer THEN
    UPDATE public.estudio_entrega_arquivos a
       SET desarquivado_em = now(), desarquivado_por = p_ator
     WHERE a.trabalho_id = _t.id AND a.rodada = p_rodada AND a.desarquivado_em IS NULL
    RETURNING a.* INTO _m;
    IF NOT FOUND THEN
      IF _t.legado IS NOT NULL THEN
        RETURN _base || jsonb_build_object('ok', false, 'codigo', 'arquivo_da_arte_rapida',
          'mensagem', 'Esta peça foi arquivada pela Arte Rápida. Desarquive por lá; esta baixa não mexe nesse marcador.');
      END IF;
      RETURN _base || jsonb_build_object('ok', true, 'mudou', false, 'ja_estava', true, 'marcador', NULL);
    END IF;
    RETURN _base || jsonb_build_object('ok', true, 'mudou', true, 'ja_estava', false, 'marcador', NULL);
  END IF;

  IF _t.entrega_status IS DISTINCT FROM 'reprovado' THEN
    RETURN _base || jsonb_build_object('ok', false, 'codigo', 'nao_reprovado',
      'mensagem', 'Só a entrega reprovada recebe baixa. Atualize a tela: a situação pode ter mudado.');
  END IF;
  IF _t.entrega_rodada IS DISTINCT FROM p_rodada THEN
    RETURN _base || jsonb_build_object('ok', false, 'codigo', 'rodada_mudou',
      'mensagem', 'A entrega mudou de rodada desde que a tela leu. Atualize e confira antes de dar baixa.');
  END IF;

  INSERT INTO public.estudio_entrega_arquivos AS a (trabalho_id, rodada, client_id, arquivado_em, arquivado_por, motivo)
  VALUES (_t.id, p_rodada, _t.client_id, now(), p_ator, _motivo)
  ON CONFLICT (trabalho_id, rodada) DO UPDATE
     SET arquivado_em = now(), arquivado_por = EXCLUDED.arquivado_por, motivo = EXCLUDED.motivo,
         desarquivado_em = NULL, desarquivado_por = NULL
   WHERE a.desarquivado_em IS NOT NULL
  RETURNING a.* INTO _m;

  IF NOT FOUND THEN
    -- Já havia baixa ativa nesta rodada: nada é regravado.
    SELECT * INTO _m FROM public.estudio_entrega_arquivos a WHERE a.trabalho_id = _t.id AND a.rodada = p_rodada;
    RETURN _base || jsonb_build_object('ok', true, 'mudou', false, 'ja_estava', true,
      'marcador', jsonb_build_object('rodada', _m.rodada, 'arquivado_em', _m.arquivado_em, 'arquivado_por', _m.arquivado_por, 'motivo', _m.motivo));
  END IF;

  RETURN _base || jsonb_build_object('ok', true, 'mudou', true, 'ja_estava', false,
    'marcador', jsonb_build_object('rodada', _m.rodada, 'arquivado_em', _m.arquivado_em, 'arquivado_por', _m.arquivado_por, 'motivo', _m.motivo));
END;
$function$;

COMMENT ON FUNCTION public.estudio_arquivar_entrega_reprovada(uuid, uuid, integer, uuid, boolean, text) IS
  'Baixa (ou desfaz) a entrega social reprovada de uma rodada. Grava só em estudio_entrega_arquivos. Só service_role.';

REVOKE ALL ON FUNCTION public.estudio_arquivar_entrega_reprovada(uuid, uuid, integer, uuid, boolean, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.estudio_arquivar_entrega_reprovada(uuid, uuid, integer, uuid, boolean, text)
  TO service_role;

-- ─── D) Leitura do MCP ──────────────────────────────────────────────────────
-- A baixa só vale na mesma rodada e com a entrega ainda reprovada; o marcador legado da arte rápida
-- vale em qualquer situação (como sempre valeu). O filtro do MCP roda aqui, antes de paginar.

CREATE OR REPLACE VIEW public.estudio_trabalhos_com_baixa
WITH (security_invoker = true)
AS
SELECT
  t.*,
  b.rodada AS baixa_rodada,
  b.arquivado_em AS baixa_arquivado_em,
  NULLIF(t.direcao -> 'arte_rapida' ->> 'arquivada_em', '') AS arte_rapida_arquivada_em,
  (b.trabalho_id IS NOT NULL OR COALESCE(t.direcao -> 'arte_rapida' ->> 'arquivada_em', '') <> '') AS arquivado_internamente
FROM public.estudio_trabalhos t
LEFT JOIN public.estudio_entrega_arquivos b
  ON b.trabalho_id = t.id
 AND b.rodada = t.entrega_rodada
 AND b.client_id = t.client_id
 AND b.desarquivado_em IS NULL
 AND t.entrega_status = 'reprovado';

COMMENT ON VIEW public.estudio_trabalhos_com_baixa IS
  'Leitura do MCP (service_role): estudio_trabalhos com a baixa válida da rodada atual e o marcador legado da arte rápida.';

REVOKE ALL ON TABLE public.estudio_trabalhos_com_baixa FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.estudio_trabalhos_com_baixa TO service_role;
