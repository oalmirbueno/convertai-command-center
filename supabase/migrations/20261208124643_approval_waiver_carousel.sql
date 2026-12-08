-- ═══════════════════════════════════════════════════════════════════════
-- 08/12/2026 · Carrossel com aprovação do cliente dispensada pelo cadastro.
--
-- Forward-only. Roda DEPOIS de 20261204143219_agenda_respeita_aprovacao_dispensada
-- (o preflight para se ela não estiver aplicada). Não aplicar nem publicar sem
-- autorização explícita, backup restaurável e preflight.
--
-- PROBLEMA
--   A 20261204143219 abriu a agenda para a raiz dispensada sem trava, mas
--   public.editorial_file_is_publishable_media ainda recusa qualquer lâmina
--   filha com locked_at NULL. Carrossel dispensado e liberado (raiz approval/
--   pending, lâminas approval/none/requires_approval true, nada travado) fica
--   fora da agenda, embora file_is_editable já seja false para raiz e lâminas
--   (files_secure_guard congela as linhas).
--
-- O QUE MUDA (só isto)
--   public.editorial_file_is_publishable_media: a cláusula
--     "OR child.locked_at IS NULL" (recusa) vira
--     "OR (child.locked_at IS NULL AND NOT <lâmina dispensada coerente>)".
--   Lâmina sem trava passa SOMENTE quando:
--     - a raiz passa editorial_file_client_approval_waived(root.id, cliente,
--       projeto) (regra exata 'dispensada', lida ao vivo; raiz pronta, aprovada
--       pela agência, sem decisão do cliente, sem trava);
--     - a lâmina está status 'ready', não arquivada, agency 'approved',
--       approval_status 'none', visibility 'approval', requires_approval true,
--       sem decisão do cliente (client_decided_at/by NULL), sha256 e version
--       preenchidos, e NOT file_is_editable(lâmina).
--   Todas as outras recusas das lâminas (cliente/projeto, arquivada, status,
--   agência, visibility, approval_status, documento, formato de mídia) e todo
--   o resto da função ficam idênticos. Lâmina travada segue o caminho de sempre.
--   Mesma assinatura, LANGUAGE sql, STABLE, SECURITY DEFINER,
--   SET search_path = '', dono e privilégios (CREATE OR REPLACE preserva; o
--   bloco confere antes/depois).
--
-- O QUE NÃO MUDA
--   Nenhum UPDATE/INSERT/DELETE em files, profiles, posts, publicações,
--   aprovações ou decisões do cliente. Nada é agendado. Única escrita de dado:
--   uma linha de backup em social_private.autopublish_function_backups.
--   editorial_file_is_publishable, o predicado da dispensa, o gatilho que
--   registra client_approval_waived, file_is_editable, RLS e grants intactos.
--   Portal e qualquer valor diferente de 'dispensada' seguem recusando lâmina
--   sem trava.
--
-- FAIL CLOSED
--   O preflight compara (espaços normalizados) o corpo vigente de _media com o
--   texto derivado de 20260730010000 + 20260820220000 + 20260912213638 +
--   20261023160000, e confere os corpos de editorial_file_client_approval_waived
--   (20261204143219) e file_is_editable (20260727132145). Qualquer diferença,
--   âncora diferente de 1 ocorrência ou atributo alterado aborta tudo.
--
-- ROLLBACK LÓGICO: bloco comentado no fim (restaura do backup).
-- ═══════════════════════════════════════════════════════════════════════

BEGIN;

DO $carrossel_dispensado$
DECLARE
  _sig constant regprocedure := 'public.editorial_file_is_publishable_media(uuid,uuid,uuid)'::regprocedure;
  _motivo constant text := '20261208124643 carrossel dispensado: definição antes do patch';
  _esperado constant text := $esperado$
  SELECT EXISTS (
    SELECT 1
    FROM public.files AS root
    WHERE root.id = _file_id
      AND public.editorial_file_is_publishable(
        root.id,
        _client_id,
        _project_id
      )
      AND NOT (
        lower(COALESCE(root.mime_type, '')) = 'application/pdf'
        OR lower(COALESCE(root.mime_type, '')) IN (
          'application/msword',
          'application/vnd.ms-powerpoint',
          'application/vnd.ms-excel',
          'text/csv'
        )
        OR lower(COALESCE(root.mime_type, '')) LIKE
          'application/vnd.openxmlformats-officedocument.%'
        OR lower(COALESCE(root.mime_type, '')) LIKE
          'application/vnd.oasis.opendocument.%'
        OR lower(COALESCE(root.extension, '')) IN (
          'pdf', 'doc', 'docx', 'ppt', 'pptx', 'xls', 'xlsx',
          'csv', 'odt', 'ods', 'odp'
        )
        OR lower(COALESCE(root.file_name, '')) ~
          '\.(pdf|docx?|pptx?|xlsx?|csv|odt|ods|odp)([[:space:]_()/#?()-]|\[|\]|$)'
        OR lower(COALESCE(root.file_url, '')) ~
          '\.(pdf|docx?|pptx?|xlsx?|csv|odt|ods|odp)([[:space:]_()/#?()-]|\[|\]|$)'
        OR lower(COALESCE(root.storage_path, '')) ~
          '\.(pdf|docx?|pptx?|xlsx?|csv|odt|ods|odp)([[:space:]_()/#?()-]|\[|\]|$)'
        OR lower(COALESCE(root.file_type, '')) IN (
          'pdf',
          'application/pdf',
          'application/msword',
          'application/vnd.ms-powerpoint',
          'application/vnd.ms-excel',
          'document',
          'documento',
          'contract',
          'contrato',
          'report',
          'relatorio',
          'relatório',
          'office'
        )
      )
      AND (
        lower(COALESCE(root.mime_type, '')) LIKE 'image/%'
        OR lower(COALESCE(root.mime_type, '')) LIKE 'video/%'
        OR lower(COALESCE(root.extension, '')) IN (
          'jpg', 'jpeg', 'png', 'gif', 'webp', 'avif', 'svg',
          'bmp', 'mp4', 'webm', 'mov', 'm4v', 'mkv', 'avi'
        )
        OR lower(COALESCE(root.file_name, '')) ~
          '\.(jpe?g|png|gif|webp|avif|svg|bmp|mp4|webm|mov|m4v|mkv|avi)([[:space:]_()/#?()-]|\[|\]|$)'
        OR lower(COALESCE(root.file_url, '')) ~
          '\.(jpe?g|png|gif|webp|avif|svg|bmp|mp4|webm|mov|m4v|mkv|avi)([[:space:]_()/#?()-]|\[|\]|$)'
        OR lower(COALESCE(root.storage_path, '')) ~
          '\.(jpe?g|png|gif|webp|avif|svg|bmp|mp4|webm|mov|m4v|mkv|avi)([[:space:]_()/#?()-]|\[|\]|$)'
        OR lower(COALESCE(root.file_type, '')) IN (
          'image',
          'imagem',
          'photo',
          'foto',
          'video',
          'vídeo'
        )
      )
      AND NOT EXISTS (
        SELECT 1
        FROM public.files AS child
        WHERE child.parent_file_id = root.id
          AND (
            child.client_id IS DISTINCT FROM root.client_id
            OR child.project_id IS DISTINCT FROM root.project_id
            OR child.archived_at IS NOT NULL
            OR COALESCE(child.status, 'ready') <> 'ready'
            OR child.agency_approval_status <> 'approved'
            OR child.visibility NOT IN ('approval', 'client_shared')
            OR child.approval_status <> 'none'
            OR (
        lower(COALESCE(child.mime_type, '')) = 'application/pdf'
        OR lower(COALESCE(child.mime_type, '')) IN (
          'application/msword',
          'application/vnd.ms-powerpoint',
          'application/vnd.ms-excel',
          'text/csv'
        )
        OR lower(COALESCE(child.mime_type, '')) LIKE
          'application/vnd.openxmlformats-officedocument.%'
        OR lower(COALESCE(child.mime_type, '')) LIKE
          'application/vnd.oasis.opendocument.%'
        OR lower(COALESCE(child.extension, '')) IN (
          'pdf', 'doc', 'docx', 'ppt', 'pptx', 'xls', 'xlsx',
          'csv', 'odt', 'ods', 'odp'
        )
        OR lower(COALESCE(child.file_name, '')) ~
          '\.(pdf|docx?|pptx?|xlsx?|csv|odt|ods|odp)([[:space:]_()/#?()-]|\[|\]|$)'
        OR lower(COALESCE(child.file_url, '')) ~
          '\.(pdf|docx?|pptx?|xlsx?|csv|odt|ods|odp)([[:space:]_()/#?()-]|\[|\]|$)'
        OR lower(COALESCE(child.storage_path, '')) ~
          '\.(pdf|docx?|pptx?|xlsx?|csv|odt|ods|odp)([[:space:]_()/#?()-]|\[|\]|$)'
        OR lower(COALESCE(child.file_type, '')) IN (
          'pdf',
          'application/pdf',
          'application/msword',
          'application/vnd.ms-powerpoint',
          'application/vnd.ms-excel',
          'document',
          'documento',
          'contract',
          'contrato',
          'report',
          'relatorio',
          'relatório',
          'office'
        ))
            OR child.locked_at IS NULL
            OR NOT (
              (lower(COALESCE(child.mime_type, '')) LIKE 'image/%' OR lower(COALESCE(child.mime_type, '')) LIKE 'video/%' OR lower(COALESCE(child.extension, '')) IN ('mp4', 'mov', 'm4v'))
              OR lower(COALESCE(child.extension, '')) IN (
                'jpg', 'jpeg', 'png', 'gif', 'webp', 'avif', 'svg',
                'bmp'
              )
              OR lower(COALESCE(child.file_name, '')) ~
                '\.(jpe?g|png|gif|webp|avif|svg|bmp)([[:space:]_()/#?()-]|\[|\]|$)'
              OR lower(COALESCE(child.file_url, '')) ~
                '\.(jpe?g|png|gif|webp|avif|svg|bmp)([[:space:]_()/#?()-]|\[|\]|$)'
              OR lower(COALESCE(child.storage_path, '')) ~
                '\.(jpe?g|png|gif|webp|avif|svg|bmp)([[:space:]_()/#?()-]|\[|\]|$)'
              OR lower(COALESCE(child.file_type, '')) IN (
                'image',
                'imagem',
                'photo',
                'foto'
              )
            )
          )
      )
  )
$esperado$;
  _esperado_dispensa constant text := $esperado_dispensa$
  SELECT EXISTS (
    SELECT 1
    FROM public.files AS file_row
    JOIN public.profiles AS client_profile
      ON client_profile.id = file_row.client_id
    WHERE file_row.id = _file_id
      AND file_row.parent_file_id IS NULL
      AND file_row.client_id = _client_id
      AND file_row.project_id = _project_id
      AND file_row.archived_at IS NULL
      AND COALESCE(file_row.status, 'ready') = 'ready'
      AND file_row.agency_approval_status = 'approved'
      AND file_row.client_decided_at IS NULL
      AND file_row.client_decided_by IS NULL
      AND file_row.locked_at IS NULL
      AND (
        -- interno: aprovado pela agência, sem pedir o cliente
        (
          file_row.visibility = 'internal'
          AND file_row.approval_status = 'none'
          AND file_row.requires_approval IS FALSE
        )
        -- liberado: já pedido ao cliente, sem decisão
        OR (
          file_row.visibility = 'approval'
          AND file_row.approval_status = 'pending'
          AND file_row.requires_approval IS TRUE
        )
      )
      AND client_profile.deleted_at IS NULL
      AND client_profile.modo_aprovacao_do_cliente = 'dispensada'
  )
$esperado_dispensa$;
  _esperado_editavel constant text := $esperado_editavel$
  SELECT
    root.locked_at IS NULL
    AND root.visibility = 'internal'
    AND root.agency_approval_status = 'not_requested'
    AND root.approval_status = 'none'
  FROM public.files AS f
  JOIN public.files AS root
    ON root.id = COALESCE(f.parent_file_id, f.id)
  WHERE f.id = _file_id
$esperado_editavel$;
  _alvo constant text := E'            OR child.locked_at IS NULL\n';
  _novo constant text :=
       E'            -- 08/12/2026: lâmina sem trava só vale no carrossel cuja raiz tem a\n'
    || E'            -- aprovação do cliente dispensada pelo cadastro (regra exata, ao vivo).\n'
    || E'            OR (\n'
    || E'              child.locked_at IS NULL\n'
    || E'              -- NULL em qualquer coluna conta como fora da regra (recusa).\n'
    || E'              AND NOT COALESCE((\n'
    || E'                COALESCE(public.editorial_file_client_approval_waived(root.id, _client_id, _project_id), false)\n'
    || E'                AND child.status = ''ready''\n'
    || E'                AND child.archived_at IS NULL\n'
    || E'                AND child.agency_approval_status = ''approved''\n'
    || E'                AND child.approval_status = ''none''\n'
    || E'                AND child.visibility = ''approval''\n'
    || E'                AND child.requires_approval IS TRUE\n'
    || E'                AND child.client_decided_at IS NULL\n'
    || E'                AND child.client_decided_by IS NULL\n'
    || E'                AND NULLIF(btrim(child.sha256), '''') IS NOT NULL\n'
    || E'                AND child.version IS NOT NULL\n'
    || E'                AND NOT COALESCE(public.file_is_editable(child.id), true)\n'
    || E'              ), false)\n'
    || E'            )\n';
  _norm_esperado bytea;
  _src text;
  _def text;
  _owner oid;
  _acl text;
  _secdef boolean;
  _volatile "char";
  _config text[];
  _lang oid;
  _rettype oid;
  _antes uuid[];
  _depois uuid[];
  _novos uuid[];
  _fora uuid[];
BEGIN
  -- ─── 0) preflight ────────────────────────────────────────────────────
  IF to_regprocedure('public.editorial_file_is_publishable_media(uuid,uuid,uuid)') IS NULL
    OR to_regprocedure('public.editorial_file_is_publishable(uuid,uuid,uuid)') IS NULL
    OR to_regprocedure('public.editorial_file_client_approval_waived(uuid,uuid,uuid)') IS NULL
    OR to_regprocedure('public.editorial_publication_record_client_approval_waiver()') IS NULL
    OR to_regprocedure('public.file_is_editable(uuid)') IS NULL
    OR to_regclass('public.files') IS NULL
    OR to_regclass('public.profiles') IS NULL
    OR to_regclass('social_private.autopublish_function_backups') IS NULL
    OR NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_trigger
      WHERE tgrelid = 'public.editorial_publications'::regclass
        AND tgname = 'editorial_publication_client_approval_waiver_trg'
        AND NOT tgisinternal
    ) THEN
    RAISE EXCEPTION 'preflight: 20261204143219 (aprovação dispensada) não aplicada ou objetos ausentes; nada aplicado';
  END IF;

  IF (
    SELECT count(*) FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'files'
      AND column_name IN (
        'id', 'parent_file_id', 'client_id', 'project_id', 'archived_at', 'status',
        'agency_approval_status', 'approval_status', 'visibility', 'requires_approval',
        'client_decided_at', 'client_decided_by', 'locked_at', 'sha256', 'version'
      )
  ) <> 15
  OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'modo_aprovacao_do_cliente'
  )
  OR (
    SELECT count(*) FROM information_schema.columns
    WHERE table_schema = 'social_private' AND table_name = 'autopublish_function_backups'
      AND column_name IN ('function_signature', 'prosrc_md5', 'functiondef', 'reason')
  ) <> 4 THEN
    RAISE EXCEPTION 'preflight: colunas de files, profiles ou do backup ausentes; nada aplicado';
  END IF;

  _norm_esperado := convert_to(
    btrim(regexp_replace((_esperado) COLLATE "C", '\s+' COLLATE "C", ' ' COLLATE "C", 'g')),
    'UTF8'
  );

  SELECT p.prosrc, p.proowner, p.proacl::text, p.prosecdef, p.provolatile, p.proconfig, p.prolang, p.prorettype
    INTO _src, _owner, _acl, _secdef, _volatile, _config, _lang, _rettype
    FROM pg_catalog.pg_proc AS p WHERE p.oid = _sig;

  IF convert_to(
       btrim(regexp_replace((_src) COLLATE "C", '\s+' COLLATE "C", ' ' COLLATE "C", 'g')),
       'UTF8'
     ) = convert_to(
       btrim(regexp_replace(replace(_esperado, _alvo, _novo) COLLATE "C", '\s+' COLLATE "C", ' ' COLLATE "C", 'g')),
       'UTF8'
     ) THEN
    RAISE EXCEPTION 'preflight: 20261208124643 já aplicada (forward-only); nada feito';
  END IF;
  IF convert_to(
       btrim(regexp_replace((_src) COLLATE "C", '\s+' COLLATE "C", ' ' COLLATE "C", 'g')),
       'UTF8'
     ) IS DISTINCT FROM _norm_esperado THEN
    RAISE EXCEPTION 'preflight: editorial_file_is_publishable_media difere do texto esperado (20261023160000); nada aplicado';
  END IF;
  IF _secdef IS NOT TRUE
    OR _volatile <> 's'
    OR convert_to(array_to_string(_config, E'\x1f'), 'UTF8')
       IS DISTINCT FROM convert_to('search_path=""', 'UTF8')
    OR _lang <> (SELECT oid FROM pg_catalog.pg_language WHERE lanname = 'sql')
    OR _rettype <> 'boolean'::regtype::oid THEN
    RAISE EXCEPTION 'preflight: atributos de editorial_file_is_publishable_media inesperados; nada aplicado';
  END IF;

  IF convert_to(btrim(regexp_replace(((SELECT prosrc FROM pg_catalog.pg_proc
        WHERE oid = 'public.editorial_file_client_approval_waived(uuid,uuid,uuid)'::regprocedure)) COLLATE "C", '\s+' COLLATE "C", ' ' COLLATE "C", 'g')), 'UTF8')
     IS DISTINCT FROM convert_to(btrim(regexp_replace((_esperado_dispensa) COLLATE "C", '\s+' COLLATE "C", ' ' COLLATE "C", 'g')), 'UTF8') THEN
    RAISE EXCEPTION 'preflight: editorial_file_client_approval_waived difere de 20261204143219; nada aplicado';
  END IF;
  IF convert_to(btrim(regexp_replace(((SELECT prosrc FROM pg_catalog.pg_proc
        WHERE oid = 'public.file_is_editable(uuid)'::regprocedure)) COLLATE "C", '\s+' COLLATE "C", ' ' COLLATE "C", 'g')), 'UTF8')
     IS DISTINCT FROM convert_to(btrim(regexp_replace((_esperado_editavel) COLLATE "C", '\s+' COLLATE "C", ' ' COLLATE "C", 'g')), 'UTF8') THEN
    RAISE EXCEPTION 'preflight: file_is_editable difere de 20260727132145; nada aplicado';
  END IF;
  IF position('editorial_file_client_approval_waived' IN (SELECT prosrc FROM pg_catalog.pg_proc
        WHERE oid = 'public.editorial_file_is_publishable(uuid,uuid,uuid)'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'preflight: editorial_file_is_publishable sem o OR da dispensa (20261204143219); nada aplicado';
  END IF;

  -- ─── 1) backup da definição vigente ─────────────────────────────────
  INSERT INTO social_private.autopublish_function_backups (function_signature, prosrc_md5, functiondef, reason)
  SELECT p.oid::regprocedure::text, md5(p.prosrc), pg_catalog.pg_get_functiondef(p.oid), _motivo
    FROM pg_catalog.pg_proc AS p
   WHERE p.oid = _sig;

  -- Linha de base (só leitura): carrosséis ativos aceitos ANTES do patch.
  SELECT COALESCE(array_agg(root.id ORDER BY root.id), '{}')
    INTO _antes
    FROM public.files AS root
   WHERE root.parent_file_id IS NULL
     AND root.archived_at IS NULL
     AND EXISTS (SELECT 1 FROM public.files AS child WHERE child.parent_file_id = root.id)
     AND public.editorial_file_is_publishable_media(root.id, root.client_id, root.project_id);

  -- ─── 2) patch contado ───────────────────────────────────────────────
  _def := replace(pg_catalog.pg_get_functiondef(_sig), E'\r\n', E'\n');
  IF (length(_def) - length(replace(_def, _alvo, ''))) / length(_alvo) <> 1 THEN
    RAISE EXCEPTION 'patch: trecho "child.locked_at IS NULL" não encontrado exatamente 1 vez; nada aplicado';
  END IF;
  EXECUTE replace(_def, _alvo, _novo);

  -- ─── 3) conferência (só leitura) ────────────────────────────────────
  IF convert_to(
       btrim(regexp_replace(((SELECT prosrc FROM pg_catalog.pg_proc WHERE oid = _sig)) COLLATE "C", '\s+' COLLATE "C", ' ' COLLATE "C", 'g')),
       'UTF8'
     ) IS DISTINCT FROM convert_to(
       btrim(regexp_replace(replace(_esperado, _alvo, _novo) COLLATE "C", '\s+' COLLATE "C", ' ' COLLATE "C", 'g')),
       'UTF8'
     ) THEN
    RAISE EXCEPTION 'conferência: corpo novo de editorial_file_is_publishable_media difere do esperado; desfeito';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_proc AS p WHERE p.oid = _sig
      AND (
        p.proowner IS DISTINCT FROM _owner
        OR convert_to(COALESCE(p.proacl::text, ''), 'UTF8')
           IS DISTINCT FROM convert_to(COALESCE(_acl, ''), 'UTF8')
        OR p.prosecdef IS DISTINCT FROM _secdef
        OR p.provolatile IS DISTINCT FROM _volatile
        OR convert_to(array_to_string(p.proconfig, E'\x1f'), 'UTF8')
           IS DISTINCT FROM convert_to(array_to_string(_config, E'\x1f'), 'UTF8')
        OR p.prolang IS DISTINCT FROM _lang
        OR p.prorettype IS DISTINCT FROM _rettype
      )
  ) THEN
    RAISE EXCEPTION 'conferência: dono, privilégios ou atributos mudaram; desfeito';
  END IF;

  SELECT COALESCE(array_agg(root.id ORDER BY root.id), '{}')
    INTO _depois
    FROM public.files AS root
   WHERE root.parent_file_id IS NULL
     AND root.archived_at IS NULL
     AND EXISTS (SELECT 1 FROM public.files AS child WHERE child.parent_file_id = root.id)
     AND public.editorial_file_is_publishable_media(root.id, root.client_id, root.project_id);

  -- O patch só amplia: nenhum carrossel aceito antes passa a ser recusado.
  IF NOT (_antes <@ _depois) THEN
    RAISE EXCEPTION 'conferência: carrossel aceito antes passou a ser recusado; desfeito';
  END IF;
  -- E só amplia para raiz dispensada, com todas as lâminas sem trava coerentes.
  SELECT COALESCE(array_agg(novo), '{}') INTO _novos
    FROM unnest(_depois) AS novo WHERE NOT (novo = ANY (_antes));
  SELECT COALESCE(array_agg(root.id), '{}') INTO _fora
    FROM public.files AS root
   WHERE root.id = ANY (_novos)
     AND (
       NOT COALESCE(public.editorial_file_client_approval_waived(root.id, root.client_id, root.project_id), false)
       OR EXISTS (
         SELECT 1 FROM public.files AS child
         WHERE child.parent_file_id = root.id
           AND child.locked_at IS NULL
           AND (
             child.status IS DISTINCT FROM 'ready'
             OR child.archived_at IS NOT NULL
             OR child.agency_approval_status IS DISTINCT FROM 'approved'
             OR child.approval_status IS DISTINCT FROM 'none'
             OR child.visibility IS DISTINCT FROM 'approval'
             OR child.requires_approval IS NOT TRUE
             OR child.client_decided_at IS NOT NULL
             OR child.client_decided_by IS NOT NULL
             OR NULLIF(btrim(child.sha256), '') IS NULL
             OR child.version IS NULL
             OR COALESCE(public.file_is_editable(child.id), true)
           )
       )
     );
  IF cardinality(_fora) > 0 THEN
    RAISE EXCEPTION 'conferência: % carrossel(éis) novo(s) fora da regra da dispensa; desfeito', cardinality(_fora);
  END IF;

  RAISE NOTICE 'carrossel dispensado: % carrosséis aceitos antes, % depois (% novos, todos dispensados)',
    cardinality(_antes), cardinality(_depois), cardinality(_novos);
END
$carrossel_dispensado$;

COMMIT;

-- ═══════════════════════════════════════════════════════════════════════
-- CONFERÊNCIA (só leitura, depois de aplicar)
--   select position('08/12/2026: lâmina sem trava' in pg_get_functiondef(
--     'public.editorial_file_is_publishable_media(uuid,uuid,uuid)'::regprocedure)) > 0;          -- true
--   select count(*) from social_private.autopublish_function_backups
--    where reason = '20261208124643 carrossel dispensado: definição antes do patch';           -- 1
--   select r.id, public.editorial_file_is_publishable_media(r.id, r.client_id, r.project_id)
--     from public.files r where r.id = '<raiz do carrossel>';                                  -- true só na dispensada
--   select has_function_privilege('authenticated',
--     'public.editorial_file_is_publishable_media(uuid,uuid,uuid)', 'EXECUTE');                -- igual a antes (false)
--
-- ROLLBACK LÓGICO (copiar, tirar o "-- " e rodar numa transação)
--   Restaura só _media a partir do backup desta migration. CREATE OR REPLACE
--   preserva dono e privilégios. Publicações de carrossel dispensado já
--   agendadas deixam de passar no _media (schedule/publish e o envio recusam):
--   cancele-as antes, se for o caso. Nenhum dado a desfazer.
-- BEGIN;
-- DO $rb$
-- DECLARE _b record;
-- BEGIN
--   SELECT function_signature, functiondef INTO _b
--     FROM social_private.autopublish_function_backups
--    WHERE reason = '20261208124643 carrossel dispensado: definição antes do patch'
--      AND function_signature = 'editorial_file_is_publishable_media(uuid,uuid,uuid)'
--    ORDER BY id DESC
--    LIMIT 1;
--   IF NOT FOUND THEN
--     RAISE EXCEPTION 'rollback: backup 20261208124643 não encontrado';
--   END IF;
--   EXECUTE _b.functiondef;
--   IF position('08/12/2026: lâmina sem trava' IN pg_get_functiondef(
--        'public.editorial_file_is_publishable_media(uuid,uuid,uuid)'::regprocedure)) > 0 THEN
--     RAISE EXCEPTION 'rollback: função ainda com o patch';
--   END IF;
-- END $rb$;
-- COMMIT;
-- ═══════════════════════════════════════════════════════════════════════
