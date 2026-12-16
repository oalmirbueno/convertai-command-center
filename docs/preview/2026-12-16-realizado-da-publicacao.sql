-- PRÉVIA — NÃO É MIGRATION. Não aplicar sem plano, preflight e autorização explícita.
--
-- Realizado da publicação: como a publicação JÁ PUBLICADA de fato foi ao ar.
-- Somente leitura (STABLE), SECURITY DEFINER, search_path vazio, só admin autenticado.
-- Nunca lê editorial_publications.delivery_mode (o plano); Realizado é separado.
--
--  automatico  publication_published vindo de 'scheduled', publicação com link e ID externo,
--              job do worker do MESMO cliente em 'done' com media_id = external_post_id e
--              evento publish_dispatched na MESMA geração e MESMO cliente.
--  manual      publication_published direto de 'planned' por ator identificado, com link e ID,
--              sem nenhum job nem disparo para a publicação (o worker só aceita 'scheduled').
--  nao_confirmado  todo o resto: ambíguo, incompleto, divergente ou falha. Nunca inferido do plano.
--
-- Retorno mínimo: { publication_id, realizado, motivo }. Não devolve ator, media_id, link,
-- token, erro do provedor nem qualquer dado de social_private.

CREATE OR REPLACE FUNCTION public.editorial_publication_realized(_publication_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  _uid uuid := auth.uid();
  _pub record;
  _ev record;
  _ev_count integer;
  _job record;
  _job_count integer;
  _dispatch_count integer;
  _out text := 'nao_confirmado';
  _motivo text;
BEGIN
  IF _uid IS NULL OR public.has_role(_uid, 'admin'::public.app_role) IS NOT TRUE THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  SELECT p.id, p.client_id, p.status, p.permalink, p.external_post_id
    INTO _pub
    FROM public.editorial_publications AS p
   WHERE p.id = _publication_id;

  IF NOT FOUND THEN
    _motivo := 'publicacao_inexistente';
  ELSIF _pub.status <> 'published' THEN
    _motivo := 'nao_publicada';
  ELSIF coalesce(btrim(_pub.permalink), '') = '' OR coalesce(btrim(_pub.external_post_id), '') = '' THEN
    _motivo := 'sem_link_ou_id';
  ELSE
    SELECT count(*) INTO _ev_count
      FROM public.editorial_events AS e
     WHERE e.publication_id = _pub.id
       AND e.event_type = 'publication_published';

    SELECT e.client_id, e.actor_id, e.from_status, e.to_status, e.metadata
      INTO _ev
      FROM public.editorial_events AS e
     WHERE e.publication_id = _pub.id
       AND e.event_type = 'publication_published'
     ORDER BY e.created_at DESC
     LIMIT 1;

    SELECT count(*) INTO _job_count
      FROM social_private.autopublish_jobs AS j
     WHERE j.publication_id = _pub.id;

    SELECT count(*) INTO _dispatch_count
      FROM social_private.autopublish_job_events AS d
     WHERE d.publication_id = _pub.id;

    IF _ev_count = 0 THEN
      _motivo := 'sem_evento_publicado';
    ELSIF _ev_count > 1 THEN
      _motivo := 'eventos_ambiguos';
    ELSIF _ev.client_id IS DISTINCT FROM _pub.client_id
       OR _ev.to_status IS DISTINCT FROM 'published'
       OR btrim(_ev.metadata->>'permalink') IS DISTINCT FROM btrim(_pub.permalink) THEN
      _motivo := 'evento_divergente';
    ELSIF _ev.from_status = 'scheduled' AND _job_count = 1 THEN
      SELECT j.client_id, j.stage, j.media_id, j.generation
        INTO _job
        FROM social_private.autopublish_jobs AS j
       WHERE j.publication_id = _pub.id;
      IF _job.client_id = _pub.client_id
         AND _job.stage = 'done'
         AND btrim(_job.media_id) = btrim(_pub.external_post_id)
         AND EXISTS (
           SELECT 1 FROM social_private.autopublish_job_events AS d
            WHERE d.publication_id = _pub.id
              AND d.client_id = _pub.client_id
              AND d.generation = _job.generation
              AND d.event = 'publish_dispatched')
      THEN
        _out := 'automatico'; _motivo := 'worker_confirmado';
      ELSE
        _motivo := 'worker_nao_confere';
      END IF;
    ELSIF _ev.from_status = 'planned'
       AND _ev.actor_id IS NOT NULL
       AND _job_count = 0
       AND _dispatch_count = 0 THEN
      _out := 'manual'; _motivo := 'confirmacao_no_painel';
    ELSE
      _motivo := 'origem_ambigua';
    END IF;
  END IF;

  RETURN jsonb_build_object('publication_id', _publication_id, 'realizado', _out, 'motivo', _motivo);
END
$function$;

REVOKE ALL ON FUNCTION public.editorial_publication_realized(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.editorial_publication_realized(uuid) TO authenticated;

-- Rollback lógico (sem dado tocado): DROP FUNCTION IF EXISTS public.editorial_publication_realized(uuid);
