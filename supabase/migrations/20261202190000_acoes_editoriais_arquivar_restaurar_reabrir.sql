-- 02/12/2026: ações da Agenda pedidas pelo Ritmo (MCP 2.51.0).
--
-- Migration nova e aditiva. Não muda linha existente, não toca tarefa,
-- arquivo, legenda, aviso nem job de publicação. Nada aqui agenda ou publica.
--
-- A) Arquivar post de forma reversível e restaurar.
--    * public.arquivar_post_editorial_reversivel: mesma máquina de estados
--      (production_status = 'archived', archived_at), mas só para post SEM
--      publicação ou com TODAS canceladas. Não cancela publicação nenhuma:
--      publicação viva é recusa sem mudança. O evento post_archived guarda a
--      evidência do estado anterior real (status, versão, publicações,
--      arquivo, tarefa, impressão digital da aprovação) e a marca reversible.
--    * public.restaurar_post_editorial_arquivado: só desfaz o arquivamento
--      que a função acima fez (evidência na mesma versão do post), devolve o
--      estado de produção que estava e confere que nada mudou no meio.
--    * A guarda editorial_posts_guard continua dizendo "arquivado é imutável".
--      A única passagem nova é a transição exata archived -> estado anterior,
--      sem nenhuma outra coluna mudada, com um evento post_restored gravado
--      NESTA transação pela pessoa autenticada (auth.uid()), com a versão
--      arquivada e a versão seguinte exatas, apontando para a evidência
--      reversível, e com editorial_can_publish_client conferido de novo dentro
--      da guarda. Sem set_config, sem impersonação e sem escrita direta: as
--      tabelas editoriais seguem só com SELECT para authenticated e
--      service_role, então o evento só nasce dentro das funções do banco.
--
-- B) Reabrir publicação cancelada de conteúdo ainda aprovado, sem data.
--    * public.reabrir_publicacao_cancelada_sem_data: invólucro da transição
--      canônica 'reopen'. Antes de chamar, confere o que a transição sozinha
--      não confere: a impressão digital gravada tem que bater com a atual
--      (a reabertura refaz a impressão digital; sem esta conferência ela
--      esconderia uma mudança anterior), o post tem que estar pronto, o
--      arquivo tem que ser mídia publicável aprovada e o plano cancelado tem
--      que carregar a mesma mídia e a mesma legenda do post. Depois confere o
--      resultado: planejada, sem data e com o selo desligado. Selo desligado é
--      a regra de 11/11 (20261111143000): a data nova vem de uma pessoa na
--      Agenda; o robô "agenda sozinha" e o agendamento por agente não passam.
--
-- C) Cancelar plano com aprovação pendente ou reprovada: sem mudança aqui.
--    A guarda da transição ('cannot cancel a plan while its approval is in
--    progress; create a revision') continua como está. O motivo e o caminho
--    humano estão em docs/security/2026-12-02-acoes-editoriais-agenda.md.
--
-- Reverter (lógico, sem apagar histórico): reaplicar a editorial_posts_guard
-- de 20260909100000_admin_apaga_sem_briga.sql e REVOKE EXECUTE das três
-- funções novas. Posts já arquivados por elas continuam arquivados e válidos.

-- ------------------------------------------------------------------ prova transacional

-- Verdadeiro só quando o evento foi gravado pela transação atual (ou por uma
-- subtransação dela). Uma linha visível cujo xmin ainda está "in progress" só
-- pode ser da própria transação: o MVCC não mostra linha não confirmada de
-- outra. created_at entra como segunda trava (now() é o início da transação).
-- Qualquer erro aqui sobe e a escrita falha fechada.
CREATE OR REPLACE FUNCTION public.editorial_event_is_from_current_transaction(
  _event_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $fn$
DECLARE
  _xmin bigint;
  _created_at timestamptz;
  _agora bigint;
  _candidato bigint;
  _epoca constant bigint := 4294967296;
BEGIN
  IF _event_id IS NULL THEN
    RETURN false;
  END IF;

  SELECT event.xmin::text::bigint, event.created_at
  INTO _xmin, _created_at
  FROM public.editorial_events AS event
  WHERE event.id = _event_id;

  IF NOT FOUND
    OR _created_at IS DISTINCT FROM pg_catalog.transaction_timestamp() THEN
    RETURN false;
  END IF;

  -- xmin tem 32 bits; txid_status pede o id com a época. O id de uma
  -- subtransação pode ser maior que o da transação principal, então a época
  -- só é corrigida quando a distância passa de meia volta.
  _agora := pg_catalog.txid_current();
  _candidato := (_agora - (_agora % _epoca)) + _xmin;
  IF _candidato - _agora > _epoca / 2 THEN
    _candidato := _candidato - _epoca;
  ELSIF _agora - _candidato > _epoca / 2 THEN
    _candidato := _candidato + _epoca;
  END IF;

  RETURN COALESCE(pg_catalog.txid_status(_candidato) = 'in progress', false);
END
$fn$;

REVOKE ALL ON FUNCTION public.editorial_event_is_from_current_transaction(uuid)
  FROM PUBLIC, anon, authenticated, service_role;

-- A única passagem pela guarda do post arquivado. Recebe OLD e NEW como jsonb
-- (to_jsonb na guarda) para comparar todas as colunas, inclusive as que
-- nascerem depois desta migration.
CREATE OR REPLACE FUNCTION public.editorial_post_restore_is_authorized(
  _old jsonb,
  _new jsonb
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $fn$
DECLARE
  _actor uuid := auth.uid();
  _livres constant text[] :=
    ARRAY['production_status', 'archived_at', 'version', 'updated_at'];
  _post_id uuid;
  _client_id uuid;
  _versao integer;
  _para text;
  _eventos uuid[];
BEGIN
  IF _actor IS NULL OR _old IS NULL OR _new IS NULL THEN
    RETURN false;
  END IF;

  _post_id := NULLIF(_old->>'id', '')::uuid;
  _client_id := NULLIF(_old->>'client_id', '')::uuid;
  _versao := NULLIF(_old->>'version', '')::integer;
  _para := _new->>'production_status';

  -- Transição exata: sai de arquivado, volta para um estado de produção e
  -- nenhuma outra coluna muda.
  IF _post_id IS NULL
    OR _client_id IS NULL
    OR _versao IS NULL
    OR (_old->>'production_status') IS DISTINCT FROM 'archived'
    OR (_old->>'archived_at') IS NULL
    OR (_new->>'archived_at') IS NOT NULL
    OR _para IS NULL
    OR _para NOT IN ('draft', 'production', 'ready')
    OR (_new - _livres) IS DISTINCT FROM (_old - _livres) THEN
    RETURN false;
  END IF;

  -- A permissão da pessoa real, conferida de novo dentro da guarda.
  IF NOT COALESCE(public.editorial_can_publish_client(_client_id), false) THEN
    RETURN false;
  END IF;

  SELECT array_agg(restore.id)
  INTO _eventos
  FROM public.editorial_events AS restore
  JOIN public.editorial_events AS archive
    ON archive.id::text = restore.metadata->>'archive_event_id'
  WHERE restore.post_id = _post_id
    AND restore.client_id = _client_id
    AND restore.publication_id IS NULL
    AND restore.event_type = 'post_restored'
    AND restore.actor_id = _actor
    AND restore.from_status = 'archived'
    AND restore.to_status = _para
    AND restore.metadata->>'source' = 'restaurar_post_editorial_arquivado'
    AND restore.metadata->>'archived_version' = _versao::text
    AND restore.metadata->>'version' = (_versao + 1)::text
    AND archive.post_id = _post_id
    AND archive.client_id = _client_id
    AND archive.event_type = 'post_archived'
    AND archive.to_status = 'archived'
    AND archive.from_status = _para
    AND archive.metadata->>'reversible' = 'true'
    AND archive.metadata->>'source' = 'arquivar_post_editorial_reversivel'
    AND archive.metadata->>'version' = _versao::text
    AND archive.metadata->>'previous_production_status' = _para;

  IF _eventos IS NULL OR cardinality(_eventos) <> 1 THEN
    RETURN false;
  END IF;

  RETURN public.editorial_event_is_from_current_transaction(_eventos[1]);
END
$fn$;

REVOKE ALL ON FUNCTION public.editorial_post_restore_is_authorized(jsonb, jsonb)
  FROM PUBLIC, anon, authenticated, service_role;

-- ------------------------------------------------------------------ guarda do post

-- Troca só a linha da recusa, na definição que estiver no banco. Se o trecho
-- não existir exatamente uma vez, a migration para sem mudar nada. Rodar de
-- novo não muda nada.
DO $mig$
DECLARE
  _def text;
  _alvo text := $a$RAISE EXCEPTION 'archived editorial posts are immutable';$a$;
  _novo text := $b$IF NOT public.editorial_post_restore_is_authorized(to_jsonb(OLD), to_jsonb(NEW)) THEN RAISE EXCEPTION 'archived editorial posts are immutable'; END IF;$b$;
BEGIN
  _def := replace(
    pg_get_functiondef('public.editorial_posts_guard()'::regprocedure),
    E'\r\n', E'\n'
  );
  IF position('editorial_post_restore_is_authorized' IN _def) > 0 THEN
    RETURN;
  END IF;
  IF (length(_def) - length(replace(_def, _alvo, ''))) / length(_alvo) <> 1 THEN
    RAISE EXCEPTION 'guarda do post: recusa do arquivado nao encontrada uma vez';
  END IF;
  EXECUTE replace(_def, _alvo, _novo);
END
$mig$;

-- ------------------------------------------------------------------ A) arquivar

CREATE OR REPLACE FUNCTION public.arquivar_post_editorial_reversivel(
  p_post_id uuid,
  p_expected_version integer,
  p_motivo text,
  p_mutation_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $body$
DECLARE
  _actor uuid := auth.uid();
  _motivo text := NULLIF(btrim(p_motivo), '');
  _post public.editorial_posts%ROWTYPE;
  _internal public.editorial_post_internal%ROWTYPE;
  _vivas integer;
  _publicacoes jsonb;
  _antes text;
  _versao_antes integer;
  _tarefa_antes text;
  _tarefa_depois text;
  _evento_id uuid;
BEGIN
  PERFORM public.editorial_lock_task_sync();

  IF _actor IS NULL OR p_post_id IS NULL THEN
    RAISE EXCEPTION 'editorial post not found or archive access denied';
  END IF;
  IF p_expected_version IS NULL THEN
    RAISE EXCEPTION 'editorial post expected version is required';
  END IF;
  IF p_mutation_id IS NULL THEN
    RAISE EXCEPTION 'editorial mutation id is required';
  END IF;
  IF _motivo IS NULL OR length(_motivo) < 10 OR length(_motivo) > 500 THEN
    RAISE EXCEPTION 'archive reason must have 10 to 500 characters';
  END IF;

  SELECT * INTO _post
  FROM public.editorial_posts
  WHERE id = p_post_id
  FOR UPDATE;

  IF NOT FOUND
    OR NOT COALESCE(public.editorial_can_publish_client(_post.client_id), false) THEN
    RAISE EXCEPTION 'editorial post not found or archive access denied';
  END IF;

  IF _post.production_status = 'archived' THEN
    -- Repetição do mesmo pedido: devolve o que já foi feito, sem gravar.
    SELECT event.id INTO _evento_id
    FROM public.editorial_events AS event
    WHERE event.post_id = _post.id
      AND event.event_type = 'post_archived'
      AND event.actor_id = _actor
      AND event.metadata->>'source' = 'arquivar_post_editorial_reversivel'
      AND event.metadata->>'mutation_id' = p_mutation_id::text
      AND event.metadata->>'version' = _post.version::text
    LIMIT 1;
    IF FOUND THEN
      RETURN jsonb_build_object(
        'post_id', _post.id,
        'version', _post.version,
        'production_status', _post.production_status,
        'archived_at', _post.archived_at,
        'archive_event_id', _evento_id,
        'recovered', true
      );
    END IF;
    RAISE EXCEPTION 'editorial post is already archived';
  END IF;

  IF _post.version <> p_expected_version THEN
    RAISE EXCEPTION 'editorial post changed; refresh before archiving'
      USING ERRCODE = 'P0001';
  END IF;
  IF _post.production_status NOT IN ('draft', 'production', 'ready') THEN
    RAISE EXCEPTION 'only draft, production or ready posts can be archived reversibly';
  END IF;

  SELECT * INTO _internal
  FROM public.editorial_post_internal
  WHERE post_id = _post.id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'editorial post internal state is missing';
  END IF;

  -- Trava as publicações e confere de novo, na mesma transação. A trava
  -- global acima já segura qualquer INSERT e qualquer mudança de status.
  PERFORM 1
  FROM public.editorial_publications AS publication
  WHERE publication.post_id = _post.id
  ORDER BY publication.id
  FOR UPDATE;

  SELECT
    count(*) FILTER (WHERE publication.status <> 'cancelled'),
    COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'id', publication.id,
          'status', publication.status,
          'version', publication.version,
          'external_account_id', publication.external_account_id
        )
        ORDER BY publication.id
      ),
      '[]'::jsonb
    )
  INTO _vivas, _publicacoes
  FROM public.editorial_publications AS publication
  WHERE publication.post_id = _post.id;

  IF _vivas > 0 THEN
    RAISE EXCEPTION 'post has publications that are not cancelled; nothing was changed';
  END IF;

  IF _internal.task_id IS NOT NULL THEN
    SELECT task.status INTO _tarefa_antes
    FROM public.tasks AS task
    WHERE task.id = _internal.task_id;
  END IF;

  _antes := _post.production_status;
  _versao_antes := _post.version;

  UPDATE public.editorial_posts
  SET
    production_status = 'archived',
    archived_at = now()
  WHERE id = _post.id
  RETURNING * INTO _post;

  IF _internal.task_id IS NOT NULL THEN
    SELECT task.status INTO _tarefa_depois
    FROM public.tasks AS task
    WHERE task.id = _internal.task_id;
    IF _tarefa_depois IS DISTINCT FROM _tarefa_antes THEN
      RAISE EXCEPTION 'archiving would change the linked task; nothing was changed';
    END IF;
  END IF;

  INSERT INTO public.editorial_events (
    client_id,
    post_id,
    actor_id,
    event_type,
    from_status,
    to_status,
    metadata
  ) VALUES (
    _post.client_id,
    _post.id,
    _actor,
    'post_archived',
    _antes,
    'archived',
    jsonb_build_object(
      'version', _post.version,
      'previous_version', _versao_antes,
      'previous_production_status', _antes,
      'reversible', true,
      'source', 'arquivar_post_editorial_reversivel',
      'mutation_id', p_mutation_id,
      'reason', _motivo,
      'primary_file_id', _post.primary_file_id,
      'task_id', _internal.task_id,
      'approval_fingerprint', _internal.approval_fingerprint,
      'publications', _publicacoes
    )
  )
  RETURNING id INTO _evento_id;

  RETURN jsonb_build_object(
    'post_id', _post.id,
    'version', _post.version,
    'production_status', _post.production_status,
    'archived_at', _post.archived_at,
    'previous_production_status', _antes,
    'archive_event_id', _evento_id,
    'recovered', false
  );
END
$body$;

-- ------------------------------------------------------------------ A) restaurar

CREATE OR REPLACE FUNCTION public.restaurar_post_editorial_arquivado(
  p_post_id uuid,
  p_expected_version integer,
  p_motivo text,
  p_mutation_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $body$
DECLARE
  _actor uuid := auth.uid();
  _motivo text := NULLIF(btrim(p_motivo), '');
  _post public.editorial_posts%ROWTYPE;
  _internal public.editorial_post_internal%ROWTYPE;
  _arquivo public.editorial_events%ROWTYPE;
  _vivas integer;
  _publicacoes jsonb;
  _volta text;
  _versao_arquivada integer;
  _arquivado_em timestamptz;
  _tarefa_antes text;
  _tarefa_depois text;
  _evento_id uuid;
BEGIN
  PERFORM public.editorial_lock_task_sync();

  IF _actor IS NULL OR p_post_id IS NULL THEN
    RAISE EXCEPTION 'editorial post not found or restore access denied';
  END IF;
  IF p_expected_version IS NULL THEN
    RAISE EXCEPTION 'editorial post expected version is required';
  END IF;
  IF p_mutation_id IS NULL THEN
    RAISE EXCEPTION 'editorial mutation id is required';
  END IF;
  IF _motivo IS NULL OR length(_motivo) < 10 OR length(_motivo) > 500 THEN
    RAISE EXCEPTION 'restore reason must have 10 to 500 characters';
  END IF;

  SELECT * INTO _post
  FROM public.editorial_posts
  WHERE id = p_post_id
  FOR UPDATE;

  IF NOT FOUND
    OR NOT COALESCE(public.editorial_can_publish_client(_post.client_id), false) THEN
    RAISE EXCEPTION 'editorial post not found or restore access denied';
  END IF;

  IF _post.production_status <> 'archived' THEN
    -- Repetição do mesmo pedido: devolve o estado atual, sem gravar.
    PERFORM 1
    FROM public.editorial_events AS event
    WHERE event.post_id = _post.id
      AND event.event_type = 'post_restored'
      AND event.actor_id = _actor
      AND event.metadata->>'source' = 'restaurar_post_editorial_arquivado'
      AND event.metadata->>'mutation_id' = p_mutation_id::text;
    IF FOUND THEN
      RETURN jsonb_build_object(
        'post_id', _post.id,
        'version', _post.version,
        'production_status', _post.production_status,
        'recovered', true
      );
    END IF;
    RAISE EXCEPTION 'editorial post is not archived';
  END IF;

  IF _post.version <> p_expected_version THEN
    RAISE EXCEPTION 'editorial post changed; refresh before restoring'
      USING ERRCODE = 'P0001';
  END IF;

  -- A evidência do arquivamento reversível, presa à versão arquivada. Post
  -- arquivado não muda, então a versão atual é a que o arquivamento deixou.
  SELECT event.* INTO _arquivo
  FROM public.editorial_events AS event
  WHERE event.post_id = _post.id
    AND event.client_id = _post.client_id
    AND event.event_type = 'post_archived'
    AND event.to_status = 'archived'
    AND event.actor_id IS NOT NULL
    AND event.from_status IN ('draft', 'production', 'ready')
    AND event.metadata->>'reversible' = 'true'
    AND event.metadata->>'source' = 'arquivar_post_editorial_reversivel'
    AND event.metadata->>'version' = _post.version::text
    AND event.metadata->>'previous_production_status' = event.from_status
  ORDER BY event.created_at DESC, event.id DESC
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'this archive was not made by the reversible archive action; restore is refused';
  END IF;
  _volta := _arquivo.from_status;

  SELECT * INTO _internal
  FROM public.editorial_post_internal
  WHERE post_id = _post.id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'editorial post internal state is missing';
  END IF;

  PERFORM 1
  FROM public.editorial_publications AS publication
  WHERE publication.post_id = _post.id
  ORDER BY publication.id
  FOR UPDATE;

  SELECT
    count(*) FILTER (WHERE publication.status <> 'cancelled'),
    COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'id', publication.id,
          'status', publication.status,
          'version', publication.version,
          'external_account_id', publication.external_account_id
        )
        ORDER BY publication.id
      ),
      '[]'::jsonb
    )
  INTO _vivas, _publicacoes
  FROM public.editorial_publications AS publication
  WHERE publication.post_id = _post.id;

  IF _vivas > 0 THEN
    RAISE EXCEPTION 'post has publications that are not cancelled; nothing was changed';
  END IF;

  -- Nada pode ter mudado desde a evidência: publicações, arquivo, tarefa e
  -- impressão digital da aprovação voltam exatamente como estavam.
  IF _publicacoes IS DISTINCT FROM COALESCE(_arquivo.metadata->'publications', '[]'::jsonb)
    OR _post.primary_file_id::text IS DISTINCT FROM (_arquivo.metadata->>'primary_file_id')
    OR _internal.task_id::text IS DISTINCT FROM (_arquivo.metadata->>'task_id')
    OR _internal.approval_fingerprint IS DISTINCT FROM (_arquivo.metadata->>'approval_fingerprint') THEN
    RAISE EXCEPTION 'the archived post no longer matches its archive evidence; restore through the Agenda';
  END IF;

  -- Revisão mais nova já nasceu deste post: ele não volta a ser o atual.
  IF EXISTS (
    SELECT 1
    FROM public.editorial_post_internal AS child
    WHERE child.revision_of_post_id = _post.id
  ) THEN
    RAISE EXCEPTION 'a newer revision of this post exists; restore is refused';
  END IF;

  -- A arte pode ter sido reaproveitada enquanto o post estava arquivado.
  IF _post.primary_file_id IS NOT NULL AND (
    EXISTS (
      SELECT 1
      FROM public.editorial_posts AS other
      WHERE other.primary_file_id = _post.primary_file_id
        AND other.id <> _post.id
        AND other.archived_at IS NULL
    )
    OR EXISTS (
      SELECT 1
      FROM public.editorial_publications AS publication
      JOIN public.editorial_posts AS owner_post
        ON owner_post.id = publication.post_id
      WHERE publication.file_id = _post.primary_file_id
        AND publication.post_id <> _post.id
        AND publication.status <> 'cancelled'
        AND owner_post.archived_at IS NULL
    )
  ) THEN
    RAISE EXCEPTION 'the media of this post is already linked to another active content';
  END IF;

  IF _internal.task_id IS NOT NULL THEN
    -- A tarefa não pode ganhar um segundo conteúdo ativo nem mudar de etapa.
    IF public.editorial_current_post_id_for_task(_internal.task_id) IS NOT NULL THEN
      RAISE EXCEPTION 'the linked task already has another active editorial content';
    END IF;
    SELECT task.status INTO _tarefa_antes
    FROM public.tasks AS task
    WHERE task.id = _internal.task_id;
  END IF;

  _versao_arquivada := _post.version;
  _arquivado_em := _post.archived_at;

  -- O evento vem ANTES da escrita: é a prova que a guarda confere.
  INSERT INTO public.editorial_events (
    client_id,
    post_id,
    actor_id,
    event_type,
    from_status,
    to_status,
    metadata
  ) VALUES (
    _post.client_id,
    _post.id,
    _actor,
    'post_restored',
    'archived',
    _volta,
    jsonb_build_object(
      'version', _versao_arquivada + 1,
      'archived_version', _versao_arquivada,
      'archive_event_id', _arquivo.id,
      'archived_at', _arquivado_em,
      'source', 'restaurar_post_editorial_arquivado',
      'mutation_id', p_mutation_id,
      'reason', _motivo,
      'publications', _publicacoes
    )
  )
  RETURNING id INTO _evento_id;

  UPDATE public.editorial_posts
  SET
    production_status = _volta,
    archived_at = NULL
  WHERE id = _post.id
  RETURNING * INTO _post;

  IF _post.version <> _versao_arquivada + 1 THEN
    RAISE EXCEPTION 'restore did not produce the expected post version; nothing was changed';
  END IF;

  IF _internal.task_id IS NOT NULL THEN
    SELECT task.status INTO _tarefa_depois
    FROM public.tasks AS task
    WHERE task.id = _internal.task_id;
    IF _tarefa_depois IS DISTINCT FROM _tarefa_antes THEN
      RAISE EXCEPTION 'restoring would change the linked task; restore through the Agenda';
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'post_id', _post.id,
    'version', _post.version,
    'production_status', _post.production_status,
    'archive_event_id', _arquivo.id,
    'restore_event_id', _evento_id,
    'recovered', false
  );
END
$body$;

-- ------------------------------------------------------------------ B) reabrir cancelada, sem data

CREATE OR REPLACE FUNCTION public.reabrir_publicacao_cancelada_sem_data(
  p_publication_id uuid,
  p_expected_version integer,
  p_expected_post_version integer
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $body$
DECLARE
  _actor uuid := auth.uid();
  _post_id uuid;
  _client_id uuid;
  _post public.editorial_posts%ROWTYPE;
  _pub public.editorial_publications%ROWTYPE;
  _post_internal public.editorial_post_internal%ROWTYPE;
  _arquivo uuid;
  _selo boolean;
BEGIN
  PERFORM public.editorial_lock_task_sync();

  IF _actor IS NULL OR p_publication_id IS NULL THEN
    RAISE EXCEPTION 'publication not found or transition access denied';
  END IF;
  IF p_expected_version IS NULL OR p_expected_post_version IS NULL THEN
    RAISE EXCEPTION 'publication and post expected versions are required';
  END IF;

  SELECT publication.post_id, publication.client_id
  INTO _post_id, _client_id
  FROM public.editorial_publications AS publication
  WHERE publication.id = p_publication_id;
  IF NOT FOUND
    OR NOT COALESCE(public.editorial_can_publish_client(_client_id), false) THEN
    RAISE EXCEPTION 'publication not found or transition access denied';
  END IF;

  -- Mesma ordem de trava da transição: post antes da publicação.
  SELECT * INTO _post
  FROM public.editorial_posts
  WHERE id = _post_id
  FOR UPDATE;
  IF NOT FOUND
    OR _post.client_id IS DISTINCT FROM _client_id
    OR _post.archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'editorial post is unavailable';
  END IF;

  SELECT * INTO _pub
  FROM public.editorial_publications
  WHERE id = p_publication_id
    AND post_id = _post.id
    AND client_id = _post.client_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'publication not found or transition access denied';
  END IF;
  IF _pub.status IS DISTINCT FROM 'cancelled' THEN
    RAISE EXCEPTION 'only a cancelled publication can be reopened here';
  END IF;
  IF _pub.version <> p_expected_version THEN
    RAISE EXCEPTION 'publication changed; refresh before transitioning'
      USING ERRCODE = 'P0001';
  END IF;
  IF _post.version <> p_expected_post_version THEN
    RAISE EXCEPTION 'editorial post changed; refresh before saving'
      USING ERRCODE = 'P0001';
  END IF;
  IF _post.production_status <> 'ready' THEN
    RAISE EXCEPTION 'reopen requires ready content with a current approval';
  END IF;

  -- A transição refaz a impressão digital. Se a gravada já não bate com a
  -- atual, houve mudança depois da aprovação e a reabertura a esconderia.
  SELECT * INTO _post_internal
  FROM public.editorial_post_internal
  WHERE post_id = _post.id
  FOR UPDATE;
  IF NOT FOUND
    OR _post_internal.approval_fingerprint IS NULL
    OR _post_internal.approval_fingerprint IS DISTINCT FROM
      public.editorial_compute_approval_fingerprint(_post.id) THEN
    RAISE EXCEPTION 'editorial approval snapshot changed; create a revision in the Agenda';
  END IF;

  _arquivo := COALESCE(_pub.file_id, _post.primary_file_id);
  PERFORM 1
  FROM public.files AS file_row
  WHERE file_row.id IN (_post.primary_file_id, _arquivo)
  ORDER BY file_row.id
  FOR SHARE;

  IF _post.primary_file_id IS NULL
    OR _arquivo IS DISTINCT FROM _post.primary_file_id
    OR NOT COALESCE(
      public.editorial_file_is_publishable_media(
        _post.primary_file_id,
        _pub.client_id,
        _pub.project_id
      ),
      false
    ) THEN
    RAISE EXCEPTION 'reopen requires the approved immutable media of the post; create a revision in the Agenda';
  END IF;
  IF _pub.caption IS DISTINCT FROM _post.default_caption THEN
    RAISE EXCEPTION 'the cancelled plan text differs from the approved content; reopen it in the Agenda';
  END IF;

  -- Fluxo canônico: confere projeto, conta ativa e ligada, guarda do reopen;
  -- zera a data, deixa o selo desligado, refaz a impressão digital, mantém o
  -- motivo do cancelamento e grava publication_reopened.
  PERFORM public.transition_editorial_publication_unlocked(
    _pub.id,
    'reopen',
    _pub.version,
    NULL, NULL, NULL, NULL, NULL, NULL, NULL
  );

  SELECT * INTO _pub
  FROM public.editorial_publications
  WHERE id = p_publication_id;
  SELECT internal.included_in_approval_snapshot INTO _selo
  FROM public.editorial_publication_internal AS internal
  WHERE internal.publication_id = p_publication_id;
  SELECT * INTO _post
  FROM public.editorial_posts
  WHERE id = _post_id;

  -- O resultado tem que ser um plano sem data e sem selo. Qualquer outra
  -- coisa desfaz tudo (por exemplo, banco sem a 20261111143000).
  IF _pub.status IS DISTINCT FROM 'planned'
    OR _pub.scheduled_at IS NOT NULL
    OR _pub.published_at IS NOT NULL
    OR COALESCE(_selo, true) THEN
    RAISE EXCEPTION 'reopen did not end as an undated plan without the approval seal; nothing was changed';
  END IF;

  RETURN jsonb_build_object(
    'publication_id', _pub.id,
    'status', _pub.status,
    'version', _pub.version,
    'scheduled_at', _pub.scheduled_at,
    'post_id', _post.id,
    'post_version', _post.version,
    'recovered', false
  );
END
$body$;

-- ------------------------------------------------------------------ permissões

REVOKE ALL ON FUNCTION public.arquivar_post_editorial_reversivel(uuid, integer, text, uuid)
  FROM PUBLIC, anon, service_role;
REVOKE ALL ON FUNCTION public.restaurar_post_editorial_arquivado(uuid, integer, text, uuid)
  FROM PUBLIC, anon, service_role;
REVOKE ALL ON FUNCTION public.reabrir_publicacao_cancelada_sem_data(uuid, integer, integer)
  FROM PUBLIC, anon, service_role;

GRANT EXECUTE ON FUNCTION public.arquivar_post_editorial_reversivel(uuid, integer, text, uuid)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.restaurar_post_editorial_arquivado(uuid, integer, text, uuid)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.reabrir_publicacao_cancelada_sem_data(uuid, integer, integer)
  TO authenticated;

-- Conferência depois de aplicar (todas true):
-- select position('editorial_post_restore_is_authorized' in pg_get_functiondef('public.editorial_posts_guard()'::regprocedure)) > 0 as guarda_estreita,
--   has_function_privilege('authenticated', 'public.arquivar_post_editorial_reversivel(uuid,integer,text,uuid)', 'EXECUTE') as arquivar_ok,
--   has_function_privilege('authenticated', 'public.restaurar_post_editorial_arquivado(uuid,integer,text,uuid)', 'EXECUTE') as restaurar_ok,
--   has_function_privilege('authenticated', 'public.reabrir_publicacao_cancelada_sem_data(uuid,integer,integer)', 'EXECUTE') as reabrir_ok,
--   not has_function_privilege('authenticated', 'public.editorial_post_restore_is_authorized(jsonb,jsonb)', 'EXECUTE') as prova_fechada,
--   not has_table_privilege('authenticated', 'public.editorial_events', 'INSERT') as historico_sem_escrita_direta;
