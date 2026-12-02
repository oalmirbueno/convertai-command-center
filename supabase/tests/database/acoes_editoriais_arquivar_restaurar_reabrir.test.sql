-- Ações da Agenda (migration 20261202190000): comportamento, não só texto.
-- O banco descartável já tem as migrations. Tudo rola de volta no fim.
--
-- Posts do teste (cada um com o próprio arquivo):
--   P1 (d1, tarefa e1): sem publicação. Arquiva, a guarda segura, restaura.
--   P2 (d2): uma publicação planejada. Recusa; cancelada, arquiva e restaura.
--   P3 (d3): arquivado pela Agenda (archive_editorial_post). Não restaura.
--   P4 (d4): arte aprovada pelo cliente, publicação cancelada de propósito.
--            Reabre sem data e sem selo; impressão digital divergente recusa.
BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap;

SELECT * FROM no_plan();

ALTER TABLE public.profiles DISABLE TRIGGER USER;
ALTER TABLE public.projects DISABLE TRIGGER USER;
ALTER TABLE public.tasks DISABLE TRIGGER USER;

CREATE OR REPLACE FUNCTION pg_temp.act_as(_uid uuid) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', _uid::text, true);
  PERFORM set_config(
    'request.jwt.claims',
    json_build_object('sub', _uid::text, 'role', 'authenticated')::text,
    true
  );
  EXECUTE 'SET LOCAL ROLE authenticated';
END
$$;

-- Ids que o teste descobre no caminho. Gravados como dono; quem age só lê.
CREATE TEMP TABLE acoes_ids (
  rotulo text PRIMARY KEY,
  id uuid NOT NULL
);
GRANT SELECT ON pg_temp.acoes_ids TO authenticated;

CREATE OR REPLACE FUNCTION pg_temp.id_de(_rotulo text) RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT id FROM pg_temp.acoes_ids WHERE rotulo = _rotulo
$$;

-- Guarda o post do arquivo e a publicação dele na conta do Instagram.
CREATE OR REPLACE FUNCTION pg_temp.guardar_post(_rotulo text, _file uuid) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO pg_temp.acoes_ids (rotulo, id)
  SELECT _rotulo, post.id FROM public.editorial_posts AS post WHERE post.primary_file_id = _file
  ON CONFLICT (rotulo) DO UPDATE SET id = EXCLUDED.id;
  INSERT INTO pg_temp.acoes_ids (rotulo, id)
  SELECT _rotulo || '_pub', pub.id
  FROM public.editorial_publications AS pub
  WHERE pub.post_id = pg_temp.id_de(_rotulo)
    AND pub.external_account_id = '98000000-0000-0000-0000-0000000000c1'
  ON CONFLICT (rotulo) DO UPDATE SET id = EXCLUDED.id;
END
$$;

-- Fotografia do post para provar "recusa sem mudança".
CREATE OR REPLACE FUNCTION pg_temp.foto(_rotulo text) RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT concat_ws('|', post.production_status, post.version, COALESCE(post.archived_at::text, 'ativo'),
    (SELECT string_agg(pub.status || ':' || pub.version, ',' ORDER BY pub.id)
     FROM public.editorial_publications AS pub WHERE pub.post_id = post.id),
    (SELECT count(*) FROM public.editorial_events AS event WHERE event.post_id = post.id))
  FROM public.editorial_posts AS post
  WHERE post.id = pg_temp.id_de(_rotulo)
$$;

INSERT INTO auth.users (id, email)
VALUES
  ('98000000-0000-0000-0000-000000000001', 'acoes-admin@test.local'),
  ('98000000-0000-0000-0000-000000000003', 'acoes-design@test.local'),
  ('98000000-0000-0000-0000-00000000000a', 'acoes-cliente@test.local');

UPDATE public.profiles AS profile
SET full_name = fixture.full_name, plan_status = 'active', onboarding_done = true, sync_status = 'synced', client_type = 'recurring'
FROM (VALUES
  ('98000000-0000-0000-0000-000000000001'::uuid, 'Acoes Admin'),
  ('98000000-0000-0000-0000-000000000003'::uuid, 'Acoes Design'),
  ('98000000-0000-0000-0000-00000000000a'::uuid, 'Acoes Cliente')
) AS fixture(id, full_name)
WHERE profile.id = fixture.id;

DELETE FROM public.user_roles
WHERE user_id IN (
  '98000000-0000-0000-0000-000000000001',
  '98000000-0000-0000-0000-000000000003',
  '98000000-0000-0000-0000-00000000000a'
);

INSERT INTO public.user_roles (user_id, role)
VALUES
  ('98000000-0000-0000-0000-000000000001', 'admin'),
  ('98000000-0000-0000-0000-000000000003', 'design'),
  ('98000000-0000-0000-0000-00000000000a', 'client');

INSERT INTO public.team_client_assignments (user_id, client_id)
VALUES ('98000000-0000-0000-0000-000000000003', '98000000-0000-0000-0000-00000000000a');

INSERT INTO public.projects (id, client_id, name, project_type, status, progress, start_date, deadline, billing_mode)
VALUES (
  '98000000-0000-0000-0000-0000000000b1',
  '98000000-0000-0000-0000-00000000000a',
  'Acoes fixture',
  'recurring',
  'active',
  0,
  current_date,
  current_date + 30,
  'included'
);

INSERT INTO public.tasks (id, project_id, title, status, priority, assigned_to, source)
VALUES
  ('98000000-0000-0000-0000-0000000000e1', '98000000-0000-0000-0000-0000000000b1', 'Peça sem publicação', 'backlog', 'medium', '98000000-0000-0000-0000-000000000003', 'portal');

INSERT INTO public.external_accounts (id, client_id, platform, display_name, handle, created_by)
VALUES
  ('98000000-0000-0000-0000-0000000000c1', '98000000-0000-0000-0000-00000000000a', 'instagram', 'Acoes', '@acoes', '98000000-0000-0000-0000-000000000001');

INSERT INTO public.project_external_accounts (client_id, project_id, external_account_id, created_by)
VALUES
  ('98000000-0000-0000-0000-00000000000a', '98000000-0000-0000-0000-0000000000b1', '98000000-0000-0000-0000-0000000000c1', '98000000-0000-0000-0000-000000000001');

INSERT INTO public.files (
  id, project_id, client_id, uploaded_by, file_name, file_url, file_type, folder, status,
  storage_bucket, storage_path, visibility, agency_approval_status, approval_status, locked_at
)
SELECT
  fixture.id,
  '98000000-0000-0000-0000-0000000000b1',
  '98000000-0000-0000-0000-00000000000a',
  '98000000-0000-0000-0000-000000000003',
  fixture.nome,
  'files://98000000-0000-0000-0000-00000000000a/' || fixture.id || '/1/' || fixture.nome,
  'image/png',
  'entregas',
  'ready',
  'files',
  '98000000-0000-0000-0000-00000000000a/' || fixture.id || '/1/' || fixture.nome,
  'internal',
  'not_requested',
  'none',
  NULL
FROM (VALUES
  ('98000000-0000-0000-0000-0000000000d1'::uuid, 'sem-publicacao.png'),
  ('98000000-0000-0000-0000-0000000000d2'::uuid, 'com-publicacao.png'),
  ('98000000-0000-0000-0000-0000000000d3'::uuid, 'arquivado-pela-agenda.png'),
  ('98000000-0000-0000-0000-0000000000d4'::uuid, 'aprovada.png')
) AS fixture(id, nome);

INSERT INTO storage.objects (bucket_id, name)
SELECT 'files', file_row.storage_path
FROM public.files AS file_row
WHERE file_row.project_id = '98000000-0000-0000-0000-0000000000b1';

-- ---------------------------------------------------------------------------
-- 1. P1: sem publicação. Arquiva com evidência, a guarda segura, restaura.
-- ---------------------------------------------------------------------------
SELECT pg_temp.act_as('98000000-0000-0000-0000-000000000001');

SELECT lives_ok(
  $sql$
    SELECT public.save_editorial_post(jsonb_build_object(
      'client_id', '98000000-0000-0000-0000-00000000000a',
      'project_id', '98000000-0000-0000-0000-0000000000b1',
      'primary_file_id', '98000000-0000-0000-0000-0000000000d1',
      'task_id', '98000000-0000-0000-0000-0000000000e1',
      'idempotency_key', '98000000-0000-0000-0000-000000000101',
      'mutation_id', '98000000-0000-0000-0000-000000000201',
      'title', 'Sem publicação',
      'content_type', 'static',
      'production_status', 'ready',
      'publications', jsonb_build_array()
    ), NULL)
  $sql$,
  'admin cria o post sem publicação'
);

RESET ROLE;
SELECT pg_temp.guardar_post('P1', '98000000-0000-0000-0000-0000000000d1');
CREATE TEMP TABLE acoes_fotos AS
SELECT 'P1_antes'::text AS rotulo, pg_temp.foto('P1') AS foto,
  (SELECT status::text FROM public.tasks WHERE id = '98000000-0000-0000-0000-0000000000e1') AS tarefa;
GRANT SELECT ON pg_temp.acoes_fotos TO authenticated;

-- Quem não é admin nem gestor do cliente não arquiva.
SELECT pg_temp.act_as('98000000-0000-0000-0000-000000000003');
SELECT throws_ok(
  $sql$
    SELECT public.arquivar_post_editorial_reversivel(
      pg_temp.id_de('P1'),
      (SELECT version FROM public.editorial_posts WHERE id = pg_temp.id_de('P1')),
      'Pauta cancelada pelo cliente.',
      '98000000-0000-0000-0000-000000000401'
    )
  $sql$,
  'P0001',
  'editorial post not found or archive access denied',
  'designer não arquiva'
);

SELECT pg_temp.act_as('98000000-0000-0000-0000-000000000001');
SELECT throws_ok(
  $sql$
    SELECT public.arquivar_post_editorial_reversivel(
      pg_temp.id_de('P1'),
      (SELECT version + 1 FROM public.editorial_posts WHERE id = pg_temp.id_de('P1')),
      'Pauta cancelada pelo cliente.',
      '98000000-0000-0000-0000-000000000401'
    )
  $sql$,
  'P0001',
  'editorial post changed; refresh before archiving',
  'versão esperada errada recusa'
);
SELECT throws_ok(
  $sql$
    SELECT public.arquivar_post_editorial_reversivel(
      pg_temp.id_de('P1'),
      (SELECT version FROM public.editorial_posts WHERE id = pg_temp.id_de('P1')),
      'curto',
      '98000000-0000-0000-0000-000000000401'
    )
  $sql$,
  'P0001',
  'archive reason must have 10 to 500 characters',
  'sem motivo não arquiva'
);

RESET ROLE;
SELECT is(
  pg_temp.foto('P1'),
  (SELECT foto FROM pg_temp.acoes_fotos WHERE rotulo = 'P1_antes'),
  'as recusas não mudaram o post nem o histórico'
);

SELECT pg_temp.act_as('98000000-0000-0000-0000-000000000001');
SELECT lives_ok(
  $sql$
    SELECT public.arquivar_post_editorial_reversivel(
      pg_temp.id_de('P1'),
      (SELECT version FROM public.editorial_posts WHERE id = pg_temp.id_de('P1')),
      'Pauta cancelada pelo cliente.',
      '98000000-0000-0000-0000-000000000401'
    )
  $sql$,
  'admin arquiva o post sem publicação'
);

RESET ROLE;
SELECT is(
  (SELECT production_status || '|' || (archived_at IS NOT NULL)::text
   FROM public.editorial_posts WHERE id = pg_temp.id_de('P1')),
  'archived|true',
  'o post fica arquivado pela máquina de estados da casa'
);
SELECT is(
  (SELECT concat_ws('|', event.from_status, event.metadata->>'reversible',
      event.metadata->>'previous_production_status', event.metadata->>'reason',
      event.metadata->>'primary_file_id', event.metadata->>'task_id')
   FROM public.editorial_events AS event
   WHERE event.post_id = pg_temp.id_de('P1') AND event.event_type = 'post_archived'),
  'ready|true|ready|Pauta cancelada pelo cliente.|98000000-0000-0000-0000-0000000000d1|98000000-0000-0000-0000-0000000000e1',
  'o evento guarda o estado anterior real, o motivo, o arquivo e a tarefa'
);
SELECT is(
  (SELECT status::text FROM public.tasks WHERE id = '98000000-0000-0000-0000-0000000000e1'),
  (SELECT tarefa FROM pg_temp.acoes_fotos WHERE rotulo = 'P1_antes'),
  'arquivar não muda a tarefa'
);
SELECT is(
  (SELECT archived_at IS NULL FROM public.files WHERE id = '98000000-0000-0000-0000-0000000000d1'),
  true,
  'a mídia fica como estava'
);

-- Repetir o mesmo pedido devolve o que já foi feito, sem gravar de novo.
SELECT pg_temp.act_as('98000000-0000-0000-0000-000000000001');
SELECT is(
  (public.arquivar_post_editorial_reversivel(
    pg_temp.id_de('P1'),
    (SELECT version - 1 FROM public.editorial_posts WHERE id = pg_temp.id_de('P1')),
    'Pauta cancelada pelo cliente.',
    '98000000-0000-0000-0000-000000000401'
  )->>'recovered')::boolean,
  true,
  'a mesma mutação não arquiva duas vezes'
);

-- A guarda continua valendo: nem a pessoa nem o dono do banco mexem no arquivado.
SELECT throws_ok(
  $sql$ UPDATE public.editorial_posts SET production_status = 'ready', archived_at = NULL WHERE id = pg_temp.id_de('P1') $sql$,
  '42501',
  NULL,
  'pessoa autenticada não escreve direto na tabela'
);

RESET ROLE;
SELECT throws_ok(
  $sql$ UPDATE public.editorial_posts SET production_status = 'ready', archived_at = NULL WHERE id = pg_temp.id_de('P1') $sql$,
  'P0001',
  'archived editorial posts are immutable',
  'sem o evento da restauração, a transição exata também é recusada'
);
SELECT throws_ok(
  $sql$ UPDATE public.editorial_posts SET title = 'outro titulo' WHERE id = pg_temp.id_de('P1') $sql$,
  'P0001',
  'archived editorial posts are immutable',
  'arquivado segue imutável para qualquer outra mudança'
);

-- Evento com a versão errada não abre a guarda.
INSERT INTO public.editorial_events (client_id, post_id, actor_id, event_type, from_status, to_status, metadata)
SELECT post.client_id, post.id, '98000000-0000-0000-0000-000000000001', 'post_restored', 'archived', 'ready',
  jsonb_build_object(
    'version', post.version,
    'archived_version', post.version - 1,
    'source', 'restaurar_post_editorial_arquivado',
    'archive_event_id', (SELECT event.id FROM public.editorial_events AS event
      WHERE event.post_id = post.id AND event.event_type = 'post_archived')
  )
FROM public.editorial_posts AS post
WHERE post.id = pg_temp.id_de('P1');

SELECT throws_ok(
  $sql$ UPDATE public.editorial_posts SET production_status = 'ready', archived_at = NULL WHERE id = pg_temp.id_de('P1') $sql$,
  'P0001',
  'archived editorial posts are immutable',
  'evento de restauração com versão errada não vale como prova'
);

SELECT pg_temp.act_as('98000000-0000-0000-0000-000000000003');
SELECT throws_ok(
  $sql$
    SELECT public.restaurar_post_editorial_arquivado(
      pg_temp.id_de('P1'),
      (SELECT version FROM public.editorial_posts WHERE id = pg_temp.id_de('P1')),
      'O cliente voltou atrás na pauta.',
      '98000000-0000-0000-0000-000000000402'
    )
  $sql$,
  'P0001',
  'editorial post not found or restore access denied',
  'designer não restaura'
);

SELECT pg_temp.act_as('98000000-0000-0000-0000-000000000001');
SELECT throws_ok(
  $sql$
    SELECT public.restaurar_post_editorial_arquivado(
      pg_temp.id_de('P1'),
      (SELECT version - 1 FROM public.editorial_posts WHERE id = pg_temp.id_de('P1')),
      'O cliente voltou atrás na pauta.',
      '98000000-0000-0000-0000-000000000402'
    )
  $sql$,
  'P0001',
  'editorial post changed; refresh before restoring',
  'restaurar com versão errada recusa'
);

RESET ROLE;
INSERT INTO pg_temp.acoes_fotos (rotulo, foto, tarefa)
SELECT 'P1_arquivado', (SELECT version::text FROM public.editorial_posts WHERE id = pg_temp.id_de('P1')), NULL;

SELECT pg_temp.act_as('98000000-0000-0000-0000-000000000001');
SELECT lives_ok(
  $sql$
    SELECT public.restaurar_post_editorial_arquivado(
      pg_temp.id_de('P1'),
      (SELECT version FROM public.editorial_posts WHERE id = pg_temp.id_de('P1')),
      'O cliente voltou atrás na pauta.',
      '98000000-0000-0000-0000-000000000402'
    )
  $sql$,
  'admin restaura o post que a ferramenta arquivou'
);

RESET ROLE;
SELECT is(
  (SELECT concat_ws('|', production_status, (archived_at IS NULL)::text,
      (version = (SELECT foto::integer + 1 FROM pg_temp.acoes_fotos WHERE rotulo = 'P1_arquivado'))::text)
   FROM public.editorial_posts WHERE id = pg_temp.id_de('P1')),
  'ready|true|true',
  'o post volta ao estado anterior, uma versão acima da arquivada'
);
SELECT is(
  (SELECT status::text FROM public.tasks WHERE id = '98000000-0000-0000-0000-0000000000e1'),
  (SELECT tarefa FROM pg_temp.acoes_fotos WHERE rotulo = 'P1_antes'),
  'restaurar não muda a tarefa'
);
SELECT is(
  (SELECT count(*)::integer FROM public.editorial_events AS event
   WHERE event.post_id = pg_temp.id_de('P1')
     AND event.event_type = 'post_restored'
     AND event.metadata->>'reason' = 'O cliente voltou atrás na pauta.'),
  1,
  'a restauração fica no histórico, com o motivo'
);

SELECT pg_temp.act_as('98000000-0000-0000-0000-000000000001');
SELECT is(
  (public.restaurar_post_editorial_arquivado(
    pg_temp.id_de('P1'),
    (SELECT version FROM public.editorial_posts WHERE id = pg_temp.id_de('P1')),
    'O cliente voltou atrás na pauta.',
    '98000000-0000-0000-0000-000000000402'
  )->>'recovered')::boolean,
  true,
  'a mesma mutação não restaura duas vezes'
);
SELECT throws_ok(
  $sql$
    SELECT public.restaurar_post_editorial_arquivado(
      pg_temp.id_de('P1'),
      (SELECT version FROM public.editorial_posts WHERE id = pg_temp.id_de('P1')),
      'O cliente voltou atrás na pauta.',
      '98000000-0000-0000-0000-000000000403'
    )
  $sql$,
  'P0001',
  'editorial post is not archived',
  'post ativo não é restaurado'
);

-- ---------------------------------------------------------------------------
-- 2. P2: publicação viva recusa sem mudança; cancelada, arquiva e restaura.
-- ---------------------------------------------------------------------------
SELECT lives_ok(
  $sql$
    SELECT public.save_editorial_post(jsonb_build_object(
      'client_id', '98000000-0000-0000-0000-00000000000a',
      'project_id', '98000000-0000-0000-0000-0000000000b1',
      'primary_file_id', '98000000-0000-0000-0000-0000000000d2',
      'idempotency_key', '98000000-0000-0000-0000-000000000102',
      'mutation_id', '98000000-0000-0000-0000-000000000202',
      'title', 'Com publicação',
      'content_type', 'static',
      'production_status', 'ready',
      'publications', jsonb_build_array(jsonb_build_object(
        'external_account_id', '98000000-0000-0000-0000-0000000000c1',
        'caption', 'instagram',
        'scheduled_at', now() + interval '2 days',
        'scheduled_timezone', 'America/Sao_Paulo',
        'idempotency_key', '98000000-0000-0000-0000-000000000301'
      ))
    ), NULL)
  $sql$,
  'admin cria o post com uma publicação planejada'
);

RESET ROLE;
SELECT pg_temp.guardar_post('P2', '98000000-0000-0000-0000-0000000000d2');
INSERT INTO pg_temp.acoes_fotos (rotulo, foto, tarefa) VALUES ('P2_antes', pg_temp.foto('P2'), NULL);

SELECT pg_temp.act_as('98000000-0000-0000-0000-000000000001');
SELECT throws_ok(
  $sql$
    SELECT public.arquivar_post_editorial_reversivel(
      pg_temp.id_de('P2'),
      (SELECT version FROM public.editorial_posts WHERE id = pg_temp.id_de('P2')),
      'Pauta cancelada pelo cliente.',
      '98000000-0000-0000-0000-000000000404'
    )
  $sql$,
  'P0001',
  'post has publications that are not cancelled; nothing was changed',
  'publicação não cancelada recusa o arquivamento'
);

RESET ROLE;
SELECT is(
  pg_temp.foto('P2'),
  (SELECT foto FROM pg_temp.acoes_fotos WHERE rotulo = 'P2_antes'),
  'a recusa não cancelou a publicação, não arquivou e não gravou evento'
);

SELECT pg_temp.act_as('98000000-0000-0000-0000-000000000001');
SELECT lives_ok(
  $sql$
    SELECT public.transition_editorial_publication(
      pg_temp.id_de('P2_pub'),
      'cancel',
      (SELECT version FROM public.editorial_publications WHERE id = pg_temp.id_de('P2_pub')),
      NULL, NULL, NULL, NULL, NULL,
      'cancelada de proposito'
    )
  $sql$,
  'admin cancela a publicação pela transição oficial'
);

RESET ROLE;
INSERT INTO pg_temp.acoes_fotos (rotulo, foto, tarefa)
SELECT 'P2_pub_cancelada', pub.status || ':' || pub.version, NULL
FROM public.editorial_publications AS pub WHERE pub.id = pg_temp.id_de('P2_pub');

SELECT pg_temp.act_as('98000000-0000-0000-0000-000000000001');
SELECT lives_ok(
  $sql$
    SELECT public.arquivar_post_editorial_reversivel(
      pg_temp.id_de('P2'),
      (SELECT version FROM public.editorial_posts WHERE id = pg_temp.id_de('P2')),
      'Pauta cancelada pelo cliente.',
      '98000000-0000-0000-0000-000000000404'
    )
  $sql$,
  'com todas as publicações canceladas, arquiva'
);
SELECT lives_ok(
  $sql$
    SELECT public.restaurar_post_editorial_arquivado(
      pg_temp.id_de('P2'),
      (SELECT version FROM public.editorial_posts WHERE id = pg_temp.id_de('P2')),
      'O cliente voltou atrás na pauta.',
      '98000000-0000-0000-0000-000000000405'
    )
  $sql$,
  'e restaura'
);

RESET ROLE;
SELECT is(
  (SELECT pub.status || ':' || pub.version FROM public.editorial_publications AS pub WHERE pub.id = pg_temp.id_de('P2_pub')),
  (SELECT foto FROM pg_temp.acoes_fotos WHERE rotulo = 'P2_pub_cancelada'),
  'arquivar e restaurar não tocam a publicação cancelada'
);
SELECT is(
  (SELECT production_status FROM public.editorial_posts WHERE id = pg_temp.id_de('P2')),
  'ready',
  'o post volta pronto'
);

-- ---------------------------------------------------------------------------
-- 3. P3: arquivado pela Agenda não é desfeito pela ferramenta.
-- ---------------------------------------------------------------------------
SELECT pg_temp.act_as('98000000-0000-0000-0000-000000000001');
SELECT lives_ok(
  $sql$
    SELECT public.save_editorial_post(jsonb_build_object(
      'client_id', '98000000-0000-0000-0000-00000000000a',
      'project_id', '98000000-0000-0000-0000-0000000000b1',
      'primary_file_id', '98000000-0000-0000-0000-0000000000d3',
      'idempotency_key', '98000000-0000-0000-0000-000000000103',
      'mutation_id', '98000000-0000-0000-0000-000000000203',
      'title', 'Arquivado pela Agenda',
      'content_type', 'static',
      'production_status', 'draft',
      'publications', jsonb_build_array()
    ), NULL)
  $sql$,
  'admin cria o terceiro post'
);

RESET ROLE;
SELECT pg_temp.guardar_post('P3', '98000000-0000-0000-0000-0000000000d3');

SELECT pg_temp.act_as('98000000-0000-0000-0000-000000000001');
SELECT lives_ok(
  $sql$
    SELECT public.archive_editorial_post(
      pg_temp.id_de('P3'),
      (SELECT version FROM public.editorial_posts WHERE id = pg_temp.id_de('P3'))
    )
  $sql$,
  'admin arquiva pela RPC da Agenda'
);
SELECT throws_ok(
  $sql$
    SELECT public.restaurar_post_editorial_arquivado(
      pg_temp.id_de('P3'),
      (SELECT version FROM public.editorial_posts WHERE id = pg_temp.id_de('P3')),
      'O cliente voltou atrás na pauta.',
      '98000000-0000-0000-0000-000000000406'
    )
  $sql$,
  'P0001',
  'this archive was not made by the reversible archive action; restore is refused',
  'arquivamento sem a evidência reversível não é restaurado'
);

RESET ROLE;
SELECT is(
  (SELECT production_status FROM public.editorial_posts WHERE id = pg_temp.id_de('P3')),
  'archived',
  'o post da Agenda continua arquivado'
);

-- ---------------------------------------------------------------------------
-- 4. P4: arte aprovada, publicação cancelada de propósito. Reabre sem data.
-- ---------------------------------------------------------------------------
SELECT pg_temp.act_as('98000000-0000-0000-0000-000000000003');
SELECT lives_ok(
  $sql$ SELECT public.request_file_agency_review('98000000-0000-0000-0000-0000000000d4') $sql$,
  'designer pede a revisão da agência'
);

SELECT pg_temp.act_as('98000000-0000-0000-0000-000000000001');
SELECT lives_ok(
  $sql$ SELECT public.review_file_agency('98000000-0000-0000-0000-0000000000d4', 'approved', NULL) $sql$,
  'admin aprova na agência'
);
SELECT lives_ok(
  $sql$ SELECT public.release_file_to_client('98000000-0000-0000-0000-0000000000d4', 'approval') $sql$,
  'admin libera para o cliente'
);

SELECT pg_temp.act_as('98000000-0000-0000-0000-00000000000a');
SELECT lives_ok(
  $sql$ SELECT public.decide_file_approval('98000000-0000-0000-0000-0000000000d4', 1, 'approved', NULL) $sql$,
  'cliente aprova a arte'
);

SELECT pg_temp.act_as('98000000-0000-0000-0000-000000000001');
SELECT lives_ok(
  $sql$
    SELECT public.save_editorial_post(jsonb_build_object(
      'client_id', '98000000-0000-0000-0000-00000000000a',
      'project_id', '98000000-0000-0000-0000-0000000000b1',
      'primary_file_id', '98000000-0000-0000-0000-0000000000d4',
      'idempotency_key', '98000000-0000-0000-0000-000000000104',
      'mutation_id', '98000000-0000-0000-0000-000000000204',
      'title', 'Aprovada',
      'content_type', 'static',
      'production_status', 'ready',
      'publications', jsonb_build_array(jsonb_build_object(
        'external_account_id', '98000000-0000-0000-0000-0000000000c1',
        'scheduled_at', now() + interval '2 days',
        'scheduled_timezone', 'America/Sao_Paulo',
        'idempotency_key', '98000000-0000-0000-0000-000000000302'
      ))
    ), NULL)
  $sql$,
  'admin agenda a arte aprovada (save aprovado)'
);

RESET ROLE;
SELECT pg_temp.guardar_post('P4', '98000000-0000-0000-0000-0000000000d4');

SELECT pg_temp.act_as('98000000-0000-0000-0000-000000000001');
SELECT throws_ok(
  $sql$
    SELECT public.reabrir_publicacao_cancelada_sem_data(
      pg_temp.id_de('P4_pub'),
      (SELECT version FROM public.editorial_publications WHERE id = pg_temp.id_de('P4_pub')),
      (SELECT version FROM public.editorial_posts WHERE id = pg_temp.id_de('P4'))
    )
  $sql$,
  'P0001',
  'only a cancelled publication can be reopened here',
  'publicação agendada não passa pela reabertura'
);
SELECT lives_ok(
  $sql$
    SELECT public.transition_editorial_publication(
      pg_temp.id_de('P4_pub'),
      'cancel',
      (SELECT version FROM public.editorial_publications WHERE id = pg_temp.id_de('P4_pub')),
      NULL, NULL, NULL, NULL, NULL,
      'cancelada de proposito'
    )
  $sql$,
  'admin cancela a publicação aprovada de propósito'
);

SELECT pg_temp.act_as('98000000-0000-0000-0000-000000000003');
SELECT throws_ok(
  $sql$
    SELECT public.reabrir_publicacao_cancelada_sem_data(
      pg_temp.id_de('P4_pub'),
      (SELECT version FROM public.editorial_publications WHERE id = pg_temp.id_de('P4_pub')),
      (SELECT version FROM public.editorial_posts WHERE id = pg_temp.id_de('P4'))
    )
  $sql$,
  'P0001',
  'publication not found or transition access denied',
  'designer não reabre'
);

SELECT pg_temp.act_as('98000000-0000-0000-0000-000000000001');
SELECT throws_ok(
  $sql$
    SELECT public.reabrir_publicacao_cancelada_sem_data(
      pg_temp.id_de('P4_pub'),
      (SELECT version FROM public.editorial_publications WHERE id = pg_temp.id_de('P4_pub')),
      (SELECT version + 1 FROM public.editorial_posts WHERE id = pg_temp.id_de('P4'))
    )
  $sql$,
  'P0001',
  'editorial post changed; refresh before saving',
  'versão do post errada recusa'
);
SELECT lives_ok(
  $sql$
    SELECT public.reabrir_publicacao_cancelada_sem_data(
      pg_temp.id_de('P4_pub'),
      (SELECT version FROM public.editorial_publications WHERE id = pg_temp.id_de('P4_pub')),
      (SELECT version FROM public.editorial_posts WHERE id = pg_temp.id_de('P4'))
    )
  $sql$,
  'admin reabre a cancelada de conteúdo aprovado'
);

RESET ROLE;
SELECT is(
  (SELECT concat_ws('|', pub.status, (pub.scheduled_at IS NULL)::text,
      internal.included_in_approval_snapshot::text, internal.failure_reason)
   FROM public.editorial_publications AS pub
   JOIN public.editorial_publication_internal AS internal ON internal.publication_id = pub.id
   WHERE pub.id = pg_temp.id_de('P4_pub')),
  'planned|true|false|cancelada de proposito',
  'volta planejada, sem data, sem selo e com o motivo do cancelamento'
);
SELECT is(
  (SELECT internal.approval_fingerprint = public.editorial_compute_approval_fingerprint(internal.post_id)
   FROM public.editorial_post_internal AS internal WHERE internal.post_id = pg_temp.id_de('P4')),
  true,
  'a impressão digital fica coerente com o plano reaberto'
);
SELECT is(
  (SELECT count(*)::integer FROM public.editorial_events AS event
   WHERE event.publication_id = pg_temp.id_de('P4_pub')
     AND event.event_type IN ('publication_cancelled', 'publication_reopened')),
  2,
  'o cancelamento e a reabertura ficam no histórico'
);

-- Sem selo, nada agenda por agente: a data vem de uma pessoa, pelo save da Agenda.
SELECT pg_temp.act_as('98000000-0000-0000-0000-000000000001');
SELECT throws_ok(
  $sql$
    SELECT public.transition_editorial_publication(
      pg_temp.id_de('P4_pub'),
      'schedule',
      (SELECT version FROM public.editorial_publications WHERE id = pg_temp.id_de('P4_pub')),
      now() + interval '3 days',
      'America/Sao_Paulo'
    )
  $sql$,
  'P0001',
  'publication requires ready content and approved immutable files',
  'o plano reaberto não é agendado pela transição'
);

-- Impressão digital divergente: a reabertura esconderia a mudança, então recusa.
SELECT lives_ok(
  $sql$
    SELECT public.transition_editorial_publication(
      pg_temp.id_de('P4_pub'),
      'cancel',
      (SELECT version FROM public.editorial_publications WHERE id = pg_temp.id_de('P4_pub')),
      NULL, NULL, NULL, NULL, NULL,
      'cancelada de novo'
    )
  $sql$,
  'admin cancela de novo'
);

RESET ROLE;
UPDATE public.editorial_post_internal
SET approval_fingerprint = repeat('0', 64)
WHERE post_id = pg_temp.id_de('P4');
INSERT INTO pg_temp.acoes_fotos (rotulo, foto, tarefa) VALUES ('P4_divergente', pg_temp.foto('P4'), NULL);

SELECT pg_temp.act_as('98000000-0000-0000-0000-000000000001');
SELECT throws_ok(
  $sql$
    SELECT public.reabrir_publicacao_cancelada_sem_data(
      pg_temp.id_de('P4_pub'),
      (SELECT version FROM public.editorial_publications WHERE id = pg_temp.id_de('P4_pub')),
      (SELECT version FROM public.editorial_posts WHERE id = pg_temp.id_de('P4'))
    )
  $sql$,
  'P0001',
  'editorial approval snapshot changed; create a revision in the Agenda',
  'impressão digital divergente recusa a reabertura'
);

RESET ROLE;
SELECT is(
  pg_temp.foto('P4'),
  (SELECT foto FROM pg_temp.acoes_fotos WHERE rotulo = 'P4_divergente'),
  'a recusa não reabriu nem refez a impressão digital'
);
SELECT is(
  (SELECT approval_fingerprint FROM public.editorial_post_internal WHERE post_id = pg_temp.id_de('P4')),
  repeat('0', 64),
  'a divergência continua visível'
);

-- As funções novas só abrem para a pessoa autenticada; a prova da guarda não abre para ninguém.
SELECT is(
  has_function_privilege('authenticated', 'public.arquivar_post_editorial_reversivel(uuid,integer,text,uuid)', 'EXECUTE')
    AND has_function_privilege('authenticated', 'public.restaurar_post_editorial_arquivado(uuid,integer,text,uuid)', 'EXECUTE')
    AND has_function_privilege('authenticated', 'public.reabrir_publicacao_cancelada_sem_data(uuid,integer,integer)', 'EXECUTE'),
  true,
  'authenticated executa as três ações'
);
SELECT is(
  has_function_privilege('service_role', 'public.arquivar_post_editorial_reversivel(uuid,integer,text,uuid)', 'EXECUTE')
    OR has_function_privilege('service_role', 'public.restaurar_post_editorial_arquivado(uuid,integer,text,uuid)', 'EXECUTE')
    OR has_function_privilege('service_role', 'public.reabrir_publicacao_cancelada_sem_data(uuid,integer,integer)', 'EXECUTE')
    OR has_function_privilege('anon', 'public.arquivar_post_editorial_reversivel(uuid,integer,text,uuid)', 'EXECUTE')
    OR has_function_privilege('authenticated', 'public.editorial_post_restore_is_authorized(jsonb,jsonb)', 'EXECUTE')
    OR has_function_privilege('authenticated', 'public.editorial_event_is_from_current_transaction(uuid)', 'EXECUTE')
    OR has_table_privilege('authenticated', 'public.editorial_events', 'INSERT')
    OR has_table_privilege('authenticated', 'public.editorial_posts', 'UPDATE'),
  false,
  'service_role, anon e a prova da guarda ficam fechados; nenhuma escrita direta'
);

SELECT * FROM finish();
ROLLBACK;
