-- 02/12/2026: rascunho editorial privado (título, legenda e data/hora planejada)
-- e troca de um card de carrossel de Arquivos. MCP 2.51.0.
--
-- Por quê
-- -------
-- 1) Rascunho. editorial_posts.default_caption e editorial_publications (mesmo
--    planned) são lidos pelo cliente dono no portal; editorial_post_internal só
--    pela equipe (política editorial_post_internal_staff_select). Um post avulso
--    de Arquivos, sem trabalho do Estúdio e sem publicação, aparece na Simulação
--    da aba Redes sem data. A equipe precisa revisar título, legenda e a data
--    planejada do MESMO post sem portal, sem pedido de aprovação, sem agendar e
--    sem publicar. O rascunho mora em colunas tipadas de editorial_post_internal;
--    a grade de Redes (mesa-instagram) projeta por cima, só enquanto o post
--    ainda é interno.
--
-- 2) Troca de card. aceleriq_arquivos_agrupar_carrossel agrupa com vários
--    UPDATEs condicionais. Trocar um filho por uma imagem solta mexe em duas
--    linhas que precisam mudar juntas: aqui é uma função só, com as três linhas
--    travadas (raiz, card antigo, card novo) e todas as condições conferidas
--    dentro da mesma transação. Nunca fica carrossel pela metade.
--
-- O que NÃO muda
-- --------------
-- * Nenhuma política de RLS, nenhum GRANT de tabela. O cliente do portal não
--   ganha leitura nem escrita: as duas funções recusam quem é o próprio cliente
--   e quem não é equipe com o cliente na carteira (editorial_staff_can_access_client).
-- * editorial_posts, editorial_publications, editorial_publication_internal,
--   editorial_events, file_approval_events e o Storage não são escritos.
--   approval_fingerprint não é tocado.
-- * Post com aprovação pedida, arquivo fora do interno, publicação viva ou
--   trabalho do Estúdio já encaminhado: a escrita do rascunho é recusada.
--
-- Migration nova e aditiva. Nenhum dado é alterado ao aplicar (as colunas
-- nascem nulas; rascunho_versao nasce 0).
-- Reverter: DROP FUNCTION public.editar_rascunho_editorial(uuid, integer, jsonb);
--           DROP FUNCTION public.trocar_card_de_carrossel(uuid, uuid, uuid, text, jsonb);
--           ALTER TABLE public.editorial_post_internal
--             DROP COLUMN rascunho_titulo, DROP COLUMN rascunho_legenda,
--             DROP COLUMN rascunho_planejado_em, DROP COLUMN rascunho_versao,
--             DROP COLUMN rascunho_post_versao, DROP COLUMN rascunho_atualizado_em,
--             DROP COLUMN rascunho_atualizado_por;
--           (a troca de card já feita não se desfaz ao reverter: é dado.)

-- --------------------------------------------------------------------------
-- 1. Colunas do rascunho (só equipe lê: a política da tabela já é staff)
-- --------------------------------------------------------------------------
ALTER TABLE public.editorial_post_internal
  ADD COLUMN IF NOT EXISTS rascunho_titulo text
    CHECK (rascunho_titulo IS NULL OR char_length(btrim(rascunho_titulo)) BETWEEN 1 AND 200),
  ADD COLUMN IF NOT EXISTS rascunho_legenda text
    CHECK (rascunho_legenda IS NULL OR char_length(rascunho_legenda) BETWEEN 1 AND 2200),
  ADD COLUMN IF NOT EXISTS rascunho_planejado_em timestamptz,
  ADD COLUMN IF NOT EXISTS rascunho_versao integer NOT NULL DEFAULT 0
    CHECK (rascunho_versao >= 0),
  ADD COLUMN IF NOT EXISTS rascunho_post_versao integer,
  ADD COLUMN IF NOT EXISTS rascunho_atualizado_em timestamptz,
  ADD COLUMN IF NOT EXISTS rascunho_atualizado_por uuid
    REFERENCES public.profiles(id) ON DELETE SET NULL;

COMMENT ON COLUMN public.editorial_post_internal.rascunho_titulo IS
  'Rascunho privado da equipe: título revisado do post. Não vai ao portal nem à aprovação.';
COMMENT ON COLUMN public.editorial_post_internal.rascunho_legenda IS
  'Rascunho privado da equipe: legenda revisada (multilinha). Não vai ao portal nem à aprovação.';
COMMENT ON COLUMN public.editorial_post_internal.rascunho_planejado_em IS
  'Rascunho privado da equipe: data e hora planejadas. Não agenda nem cria publicação.';
COMMENT ON COLUMN public.editorial_post_internal.rascunho_versao IS
  'Versão do rascunho (concorrência otimista de editar_rascunho_editorial). 0 = nunca editado.';
COMMENT ON COLUMN public.editorial_post_internal.rascunho_post_versao IS
  'editorial_posts.version no momento da última edição do rascunho. Se o post mudou depois, o rascunho é obsoleto e a grade não o mostra.';

-- --------------------------------------------------------------------------
-- 2. editar_rascunho_editorial
-- --------------------------------------------------------------------------
-- p_patch: objeto com qualquer combinação de "titulo", "legenda" e
-- "planejado_em". Chave ausente = não mexe; null = limpa aquele campo.
-- planejado_em: ISO 8601 com fuso explícito (Z ou +hh:mm / -hh:mm).
CREATE OR REPLACE FUNCTION public.editar_rascunho_editorial(
  p_post_id uuid,
  p_expected_version integer,
  p_patch jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  _actor uuid := auth.uid();
  _post public.editorial_posts%ROWTYPE;
  _interno public.editorial_post_internal%ROWTYPE;
  _arquivo public.files%ROWTYPE;
  _chave text;
  _texto text;
  _titulo text;
  _legenda text;
  _planejado timestamptz;
  _versao integer;
BEGIN
  -- Mesmo primeiro lock do save, das transições e da edição de legenda aprovada.
  PERFORM public.editorial_lock_task_sync();

  IF _actor IS NULL THEN
    RAISE EXCEPTION 'Entre no painel para editar o rascunho.';
  END IF;
  IF p_patch IS NULL OR jsonb_typeof(p_patch) <> 'object' THEN
    RAISE EXCEPTION 'Mande ao menos um campo do rascunho: titulo, legenda ou planejado_em.';
  END IF;
  FOR _chave IN SELECT jsonb_object_keys(p_patch) LOOP
    IF _chave NOT IN ('titulo', 'legenda', 'planejado_em') THEN
      RAISE EXCEPTION 'Campo não aceito no rascunho: %.', _chave;
    END IF;
    IF jsonb_typeof(p_patch -> _chave) NOT IN ('string', 'null') THEN
      RAISE EXCEPTION 'O campo % do rascunho precisa ser texto ou null.', _chave;
    END IF;
  END LOOP;
  IF NOT (p_patch ? 'titulo' OR p_patch ? 'legenda' OR p_patch ? 'planejado_em') THEN
    RAISE EXCEPTION 'Mande ao menos um campo do rascunho: titulo, legenda ou planejado_em.';
  END IF;

  SELECT * INTO _post
  FROM public.editorial_posts
  WHERE id = p_post_id
    AND client_id <> _actor
    AND public.editorial_staff_can_access_client(client_id) IS TRUE
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Conteúdo não encontrado ou sem permissão para editar o rascunho.';
  END IF;
  IF _post.archived_at IS NOT NULL
    OR _post.production_status NOT IN ('draft', 'production', 'ready') THEN
    RAISE EXCEPTION 'Conteúdo indisponível (arquivado ou cancelado).';
  END IF;

  SELECT * INTO _interno
  FROM public.editorial_post_internal
  WHERE post_id = _post.id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Conteúdo sem registro interno. Abra e salve o post na Agenda antes.';
  END IF;
  IF p_expected_version IS NULL
    OR _interno.rascunho_versao IS DISTINCT FROM p_expected_version THEN
    RAISE EXCEPTION 'O rascunho mudou desde a leitura. Leia de novo e repita com a versão atual.'
      USING ERRCODE = 'P0001';
  END IF;

  -- O save_editorial_post calcula approval_fingerprint mesmo no primeiro
  -- salvamento sem aprovação. A trava vem do arquivo e das publicações.
  IF _post.primary_file_id IS NULL THEN
    RAISE EXCEPTION 'Este conteúdo ainda não tem arquivo principal. O rascunho privado só vale para post com imagem interna.';
  END IF;
  SELECT * INTO _arquivo
  FROM public.files
  WHERE id = _post.primary_file_id
  FOR SHARE;
  IF NOT FOUND
    OR _arquivo.client_id IS DISTINCT FROM _post.client_id
    OR _arquivo.parent_file_id IS NOT NULL
    OR _arquivo.archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'O arquivo principal deste conteúdo não está disponível.';
  END IF;
  IF _arquivo.locked_at IS NOT NULL
    OR _arquivo.visibility IS DISTINCT FROM 'internal'
    OR _arquivo.agency_approval_status IS DISTINCT FROM 'not_requested'
    OR _arquivo.approval_status IS DISTINCT FROM 'none' THEN
    RAISE EXCEPTION 'A imagem deste conteúdo já saiu do interno (revisão da agência, cliente ou travada). O rascunho privado não vale mais.';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM public.files AS filho
    WHERE filho.parent_file_id = _arquivo.id
      AND (
        filho.locked_at IS NOT NULL
        OR filho.visibility IS DISTINCT FROM 'internal'
        OR filho.agency_approval_status IS DISTINCT FROM 'not_requested'
        OR filho.approval_status IS DISTINCT FROM 'none'
      )
  ) THEN
    RAISE EXCEPTION 'Um card deste carrossel já saiu do interno. O rascunho privado não vale mais.';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM public.editorial_publications AS publication
    WHERE publication.post_id = _post.id
      AND publication.status <> 'cancelled'
  ) THEN
    RAISE EXCEPTION 'Este conteúdo já tem publicação (planejada, agendada ou publicada). A data e a legenda valem pela publicação: use a Agenda.';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM public.estudio_trabalhos AS trabalho
    WHERE trabalho.post_id = _post.id
      AND (trabalho.entrega_status IS NOT NULL OR trabalho.aprovado_em IS NOT NULL)
  ) THEN
    RAISE EXCEPTION 'O trabalho do Estúdio deste conteúdo já foi encaminhado. Siga pela Mesa.';
  END IF;

  -- Campos: chave ausente mantém; null limpa.
  IF _interno.rascunho_post_versao = _post.version THEN
    _titulo := _interno.rascunho_titulo;
    _legenda := _interno.rascunho_legenda;
    _planejado := _interno.rascunho_planejado_em;
  END IF;
  IF p_patch ? 'titulo' THEN
    _titulo := NULLIF(btrim(COALESCE(p_patch ->> 'titulo', ''), E' \t\n\r'), '');
    IF _titulo IS NOT NULL AND (char_length(_titulo) > 200 OR _titulo ~ E'[\n\r]') THEN
      RAISE EXCEPTION 'O título do rascunho tem até 200 caracteres, em uma linha.';
    END IF;
  END IF;

  IF p_patch ? 'legenda' THEN
    -- As quebras de linha do meio ficam: a legenda é multilinha.
    _legenda := NULLIF(btrim(COALESCE(p_patch ->> 'legenda', ''), E' \t\n\r'), '');
    IF _legenda IS NOT NULL AND char_length(_legenda) > 2200 THEN
      RAISE EXCEPTION 'A legenda passou de 2.200 caracteres, o limite do Instagram.';
    END IF;
  END IF;

  IF p_patch ? 'planejado_em' THEN
    _texto := btrim(COALESCE(p_patch ->> 'planejado_em', ''));
    IF _texto = '' THEN
      _planejado := NULL;
    ELSE
      IF _texto !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:\d{2})$' THEN
        RAISE EXCEPTION 'planejado_em precisa ser ISO 8601 com fuso explícito (ex.: 2026-12-10T09:30:00-03:00).';
      END IF;
      BEGIN
        _planejado := _texto::timestamptz;
      EXCEPTION WHEN OTHERS THEN
        RAISE EXCEPTION 'planejado_em não é uma data e hora válida.';
      END;
    END IF;
  END IF;

  IF _titulo IS NOT DISTINCT FROM _interno.rascunho_titulo
    AND _legenda IS NOT DISTINCT FROM _interno.rascunho_legenda
    AND _planejado IS NOT DISTINCT FROM _interno.rascunho_planejado_em
    AND _interno.rascunho_post_versao IS NOT DISTINCT FROM _post.version THEN
    RETURN jsonb_build_object(
      'post_id', _post.id,
      'client_id', _post.client_id,
      'changed', false,
      'rascunho_versao', _interno.rascunho_versao,
      'post_version', _post.version,
      'titulo', _titulo,
      'legenda', _legenda,
      'planejado_em', _planejado
    );
  END IF;

  -- Só o registro interno. editorial_posts, publicações, eventos e a impressão
  -- digital da aprovação ficam como estão.
  UPDATE public.editorial_post_internal
  SET
    rascunho_titulo = _titulo,
    rascunho_legenda = _legenda,
    rascunho_planejado_em = _planejado,
    rascunho_versao = rascunho_versao + 1,
    rascunho_post_versao = _post.version,
    rascunho_atualizado_em = now(),
    rascunho_atualizado_por = _actor
  WHERE post_id = _post.id
  RETURNING rascunho_versao INTO _versao;

  RETURN jsonb_build_object(
    'post_id', _post.id,
    'client_id', _post.client_id,
    'changed', true,
    'rascunho_versao', _versao,
    'post_version', _post.version,
    'titulo', _titulo,
    'legenda', _legenda,
    'planejado_em', _planejado
  );
END
$function$;

REVOKE ALL ON FUNCTION public.editar_rascunho_editorial(uuid, integer, jsonb)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.editar_rascunho_editorial(uuid, integer, jsonb)
  TO authenticated;

-- --------------------------------------------------------------------------
-- 3. trocar_card_de_carrossel
-- --------------------------------------------------------------------------
-- Troca um FILHO de um carrossel de Arquivos por uma imagem solta do mesmo
-- cliente e projeto. A raiz, a posição, o total e os ids dos outros cards não
-- mudam; nenhum registro e nenhum objeto do Storage é apagado ou movido.
-- O card novo recebe o nome do antigo ("<base> (i/N)", que é de onde o painel
-- tira a ordem) e o antigo sai do grupo com p_nome_do_antigo.
--
-- p_esperado: o que o chamador leu antes de planejar (a ordem do painel é
-- calculada fora, pela mesma regra do painel). Se o conjunto de filhos, o nome
-- do antigo ou o nome/caminho do novo mudaram desde a leitura, recusa.
--   { "filhos": [uuid, ...], "nomes_e_caminhos": { id: [nome, caminho] },
--     "nome_do_antigo": text, "nome_do_novo": text, "caminho_do_novo": text }
CREATE OR REPLACE FUNCTION public.trocar_card_de_carrossel(
  p_root_file_id uuid,
  p_card_antigo_id uuid,
  p_card_novo_id uuid,
  p_nome_do_antigo text,
  p_esperado jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  _actor uuid := auth.uid();
  _cliente uuid;
  _linha public.files%ROWTYPE;
  _raiz public.files%ROWTYPE;
  _antigo public.files%ROWTYPE;
  _novo public.files%ROWTYPE;
  _nome_do_antigo text := NULLIF(btrim(COALESCE(p_nome_do_antigo, '')), '');
  _filhos uuid[];
  _esperados uuid[];
  _nomes_e_caminhos jsonb;
  _mime text;
  _extensao text;
BEGIN
  IF _actor IS NULL THEN
    RAISE EXCEPTION 'Entre no painel para trocar o card.';
  END IF;
  IF p_root_file_id IS NULL OR p_card_antigo_id IS NULL OR p_card_novo_id IS NULL THEN
    RAISE EXCEPTION 'Informe a raiz, o card antigo e o card novo.';
  END IF;
  IF p_card_antigo_id = p_root_file_id THEN
    RAISE EXCEPTION 'A capa é a raiz do carrossel: o id dela é o id do carrossel (post da Agenda, aprovação e envio apontam para ele). Trocar a capa mudaria esse id. Esta ação só troca os outros cards.';
  END IF;
  IF p_card_novo_id = p_root_file_id OR p_card_novo_id = p_card_antigo_id THEN
    RAISE EXCEPTION 'O card novo precisa ser outro arquivo, fora deste carrossel.';
  END IF;
  IF _nome_do_antigo IS NULL OR char_length(_nome_do_antigo) > 255 THEN
    RAISE EXCEPTION 'Informe o nome com que o card antigo sai do carrossel (até 255 caracteres).';
  END IF;
  IF p_esperado IS NULL OR jsonb_typeof(p_esperado) <> 'object'
    OR jsonb_typeof(p_esperado -> 'filhos') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Estado esperado ausente: leia o carrossel antes de trocar.';
  END IF;

  SELECT client_id INTO _cliente
  FROM public.files
  WHERE id = p_root_file_id
    AND client_id <> _actor
    AND public.editorial_staff_can_access_client(client_id) IS TRUE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Carrossel não encontrado ou sem permissão.';
  END IF;

  -- Trava a raiz, os filhos atuais e o substituto na ordem dos IDs.
  -- Assim uma edição simultânea de um vizinho não muda a posição calculada.
  FOR _linha IN
    SELECT *
    FROM public.files
    WHERE client_id = _cliente
      AND (id IN (p_root_file_id, p_card_antigo_id, p_card_novo_id)
           OR parent_file_id = p_root_file_id)
    ORDER BY id
    FOR UPDATE
  LOOP
    IF _linha.id = p_root_file_id THEN
      _raiz := _linha;
    ELSIF _linha.id = p_card_antigo_id THEN
      _antigo := _linha;
    ELSIF _linha.id = p_card_novo_id THEN
      _novo := _linha;
    END IF;
  END LOOP;

  IF _raiz.id IS NULL THEN
    RAISE EXCEPTION 'Carrossel não encontrado ou sem permissão.';
  END IF;
  IF _antigo.id IS NULL OR _novo.id IS NULL THEN
    RAISE EXCEPTION 'Card não encontrado.';
  END IF;
  IF _antigo.client_id IS DISTINCT FROM _raiz.client_id
    OR _novo.client_id IS DISTINCT FROM _raiz.client_id THEN
    RAISE EXCEPTION 'Carrossel não encontrado ou sem permissão.';
  END IF;

  -- Raiz: raiz de verdade, ativa, interna e fora da aprovação.
  IF _raiz.parent_file_id IS NOT NULL THEN
    RAISE EXCEPTION 'O arquivo informado como raiz é card de outro carrossel.';
  END IF;
  IF _raiz.archived_at IS NOT NULL OR COALESCE(_raiz.status, 'ready') <> 'ready' THEN
    RAISE EXCEPTION 'O carrossel está arquivado ou não está pronto.';
  END IF;
  IF _raiz.locked_at IS NOT NULL
    OR _raiz.visibility IS DISTINCT FROM 'internal'
    OR _raiz.agency_approval_status IS DISTINCT FROM 'not_requested'
    OR _raiz.approval_status IS DISTINCT FROM 'none' THEN
    RAISE EXCEPTION 'O carrossel já entrou na aprovação ou está travado. Retire da aprovação antes de trocar um card.';
  END IF;

  -- Card antigo: membro real desta raiz.
  IF _antigo.parent_file_id IS DISTINCT FROM _raiz.id THEN
    RAISE EXCEPTION 'O card antigo não é card deste carrossel.';
  END IF;
  IF _antigo.locked_at IS NOT NULL
    OR _antigo.visibility IS DISTINCT FROM 'internal'
    OR _antigo.agency_approval_status IS DISTINCT FROM 'not_requested'
    OR _antigo.approval_status IS DISTINCT FROM 'none' THEN
    RAISE EXCEPTION 'O card antigo já entrou na aprovação ou está travado.';
  END IF;

  -- Card novo: imagem solta, pronta, interna, do mesmo cliente e projeto.
  IF _novo.project_id IS DISTINCT FROM _raiz.project_id THEN
    RAISE EXCEPTION 'O card novo precisa estar no mesmo projeto do carrossel.';
  END IF;
  IF _novo.parent_file_id IS NOT NULL THEN
    RAISE EXCEPTION 'O card novo já é card de um carrossel.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.files AS f WHERE f.parent_file_id = _novo.id) THEN
    RAISE EXCEPTION 'O card novo é raiz de um carrossel com cards próprios.';
  END IF;
  IF _novo.revision_of_file_id IS NOT NULL THEN
    RAISE EXCEPTION 'O card novo é revisão de outro arquivo, e revisão não vira card.';
  END IF;
  IF _novo.archived_at IS NOT NULL
    OR COALESCE(_novo.status, 'ready') <> 'ready'
    OR _novo.storage_path IS NULL THEN
    RAISE EXCEPTION 'O card novo está arquivado ou o envio dele não terminou.';
  END IF;
  IF _novo.locked_at IS NOT NULL
    OR _novo.visibility IS DISTINCT FROM 'internal'
    OR _novo.agency_approval_status IS DISTINCT FROM 'not_requested'
    OR _novo.approval_status IS DISTINCT FROM 'none' THEN
    RAISE EXCEPTION 'O card novo já entrou na aprovação ou está travado.';
  END IF;
  _mime := lower(btrim(COALESCE(_novo.mime_type, '')));
  _extensao := lower(regexp_replace(COALESCE(_novo.extension, ''), '^\.', ''));
  IF _extensao = '' THEN
    _extensao := lower(COALESCE(substring(_novo.storage_path FROM '\.([A-Za-z0-9]{2,5})$'), ''));
  END IF;
  IF NOT (
    (_mime <> '' AND _mime IN ('image/png', 'image/jpeg', 'image/jpg', 'image/webp'))
    OR (_mime = '' AND _extensao IN ('png', 'jpg', 'jpeg', 'webp'))
  ) THEN
    RAISE EXCEPTION 'O card novo não é imagem png, jpg ou webp.';
  END IF;

  -- Referências. O card novo não pode já servir a outra coisa; o antigo e a
  -- raiz não podem estar presos a publicação, aprovação ou trabalho do Estúdio.
  IF EXISTS (SELECT 1 FROM public.editorial_posts AS post WHERE post.primary_file_id = _novo.id)
    OR EXISTS (SELECT 1 FROM public.editorial_publications AS pub WHERE pub.file_id = _novo.id)
    OR EXISTS (SELECT 1 FROM public.estudio_trabalhos AS t WHERE t.file_ids @> ARRAY[_novo.id])
    OR EXISTS (SELECT 1 FROM public.files AS f WHERE f.revision_of_file_id = _novo.id) THEN
    RAISE EXCEPTION 'O card novo já está em uso (post da Agenda, publicação, trabalho do Estúdio ou revisão).';
  END IF;
  IF EXISTS (SELECT 1 FROM public.editorial_publications AS pub WHERE pub.file_id = _antigo.id)
    OR EXISTS (SELECT 1 FROM social_private.editorial_publication_assets AS a WHERE a.file_id = _antigo.id)
    OR EXISTS (SELECT 1 FROM public.estudio_trabalhos AS t WHERE t.file_ids @> ARRAY[_antigo.id])
    OR EXISTS (SELECT 1 FROM public.files AS f WHERE f.revision_of_file_id = _antigo.id) THEN
    RAISE EXCEPTION 'O card antigo está preso a uma publicação, a um trabalho do Estúdio ou a uma revisão.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.estudio_trabalhos AS t WHERE t.file_ids @> ARRAY[_raiz.id]) THEN
    RAISE EXCEPTION 'Este carrossel é de um trabalho do Estúdio: troque o card pela Mesa.';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM public.editorial_posts AS post
    JOIN public.editorial_publications AS pub ON pub.post_id = post.id
    WHERE post.primary_file_id = _raiz.id
      AND post.archived_at IS NULL
      AND pub.status <> 'cancelled'
  ) THEN
    RAISE EXCEPTION 'O post da Agenda deste carrossel tem publicação. Use a revisão da Agenda.';
  END IF;

  -- Nada mudou desde a leitura do chamador (a ordem foi calculada sobre ela).
  SELECT COALESCE(array_agg(f.id ORDER BY f.id), ARRAY[]::uuid[]),
         COALESCE(jsonb_object_agg(f.id::text, jsonb_build_array(f.file_name, f.storage_path)), '{}'::jsonb)
  INTO _filhos, _nomes_e_caminhos
  FROM public.files AS f
  WHERE f.parent_file_id = _raiz.id;
  BEGIN
    SELECT COALESCE(array_agg(e.id ORDER BY e.id), ARRAY[]::uuid[])
    INTO _esperados
    FROM (
      SELECT DISTINCT valor::uuid AS id
      FROM jsonb_array_elements_text(p_esperado -> 'filhos') AS valor
    ) AS e;
  EXCEPTION WHEN OTHERS THEN
    RAISE EXCEPTION 'Estado esperado inválido: leia o carrossel antes de trocar.';
  END;
  IF _filhos IS DISTINCT FROM _esperados
    OR _nomes_e_caminhos IS DISTINCT FROM (p_esperado -> 'nomes_e_caminhos')
    OR _antigo.file_name IS DISTINCT FROM (p_esperado ->> 'nome_do_antigo')
    OR _novo.file_name IS DISTINCT FROM (p_esperado ->> 'nome_do_novo')
    OR _novo.storage_path IS DISTINCT FROM (p_esperado ->> 'caminho_do_novo') THEN
    RAISE EXCEPTION 'O carrossel mudou desde a leitura (outro pedido mexeu nos cards). Leia de novo antes de trocar.'
      USING ERRCODE = 'P0001';
  END IF;

  -- As duas linhas mudam juntas. O antigo sai primeiro (o nome dele fica livre).
  UPDATE public.files
  SET parent_file_id = NULL,
      file_name = _nome_do_antigo
  WHERE id = _antigo.id;

  UPDATE public.files
  SET parent_file_id = _raiz.id,
      file_name = _antigo.file_name,
      file_type = 'carrossel',
      folder = 'materiais'
  WHERE id = _novo.id;

  RETURN jsonb_build_object(
    'root_file_id', _raiz.id,
    'client_id', _raiz.client_id,
    'project_id', _raiz.project_id,
    'card_antigo', jsonb_build_object(
      'file_id', _antigo.id,
      'nome_antes', _antigo.file_name,
      'nome_depois', _nome_do_antigo,
      'storage_path', _antigo.storage_path
    ),
    'card_novo', jsonb_build_object(
      'file_id', _novo.id,
      'nome_antes', _novo.file_name,
      'nome_depois', _antigo.file_name,
      'file_type_antes', _novo.file_type,
      'folder_antes', _novo.folder,
      'storage_path', _novo.storage_path
    ),
    'total', COALESCE(array_length(_filhos, 1), 0) + 1
  );
END
$function$;

REVOKE ALL ON FUNCTION public.trocar_card_de_carrossel(uuid, uuid, uuid, text, jsonb)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.trocar_card_de_carrossel(uuid, uuid, uuid, text, jsonb)
  TO authenticated;
