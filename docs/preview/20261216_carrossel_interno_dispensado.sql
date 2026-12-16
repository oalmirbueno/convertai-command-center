-- ═══════════════════════════════════════════════════════════════════════
-- PROPOSTA (docs/preview, NÃO é migration) · 16/12/2026
-- Carrossel interno com aprovação do cliente dispensada no cadastro.
--
-- Não aplicar sem autorização explícita, backup restaurável e preflight.
-- Roda DEPOIS de 20261204143219 e 20261208124643 (o preflight confere).
--
-- PROBLEMA
--   Publicação "ready" planejada com raiz + lâminas, todas ready, agência
--   'approved' (Lupa), visibility 'internal', approval_status 'none',
--   requires_approval false, sem trava, para cliente com
--   modo_aprovacao_do_cliente = 'dispensada'. A raiz passa a dispensa
--   (20261204143219, ramo "interno"), mas _media recusa as lâminas em duas
--   cláusulas: "visibility NOT IN ('approval','client_shared')" e a regra
--   da lâmina sem trava de 20261208124643, que só aceita o formato
--   approval/none/requires_approval true. Peça única já passa (sem lâminas).
--
-- O QUE MUDA (só public.editorial_file_is_publishable_media)
--   Lâmina interna sem trava passa SOMENTE quando, ao mesmo tempo:
--     - a raiz passa editorial_file_client_approval_waived(...) (ao vivo) e
--       a própria raiz é interna (visibility 'internal', approval 'none',
--       requires_approval false) — formatos não se misturam;
--     - a lâmina está ready, não arquivada, agência 'approved' (Lupa),
--       approval_status 'none', visibility 'internal', requires_approval
--       false, sem decisão do cliente, sha256 e version preenchidos e
--       NOT file_is_editable(lâmina).
--   Implementação: duas âncoras contadas (exatamente 1 ocorrência cada).
--     A1 "OR child.visibility NOT IN (...)" vira
--        "OR (visibility NOT IN (...) AND NOT <lâmina interna dispensada>)".
--     A2 dentro do bloco de 20261208124643, o par
--        visibility = 'approval' / requires_approval IS TRUE vira
--        (formato approval de antes) OR (formato interno coerente).
--   Todas as outras recusas (cliente/projeto, arquivada, status, agência,
--   approval_status, documento, formato de mídia) ficam idênticas. Lâmina
--   travada segue o caminho de sempre. Mesma assinatura e atributos.
--
-- O QUE NÃO MUDA
--   Nenhum UPDATE/INSERT/DELETE em files, profiles, posts, publicações ou
--   decisões; nenhum arquivo reclassificado. Única escrita: 1 linha de
--   backup. Demais clientes (qualquer valor ≠ 'dispensada') seguem recusando.
--   Imutabilidade: agência 'approved' torna file_is_editable false para raiz
--   e lâminas (files_secure_guard congela). Agentes não aprovam nada.
--
-- ROLLBACK LÓGICO: no fim (restaura do backup).
-- ═══════════════════════════════════════════════════════════════════════

BEGIN;

DO $carrossel_interno$
DECLARE
  _sig constant regprocedure := 'public.editorial_file_is_publishable_media(uuid,uuid,uuid)'::regprocedure;
  _motivo constant text := '20261216 carrossel interno dispensado: definição antes do patch';
  _a1 constant text := E'            OR child.visibility NOT IN (''approval'', ''client_shared'')\n';
  _n1 constant text :=
       E'            -- 16/12/2026: lâmina interna só vale em raiz interna dispensada.\n'
    || E'            OR (\n'
    || E'              child.visibility NOT IN (''approval'', ''client_shared'')\n'
    || E'              AND NOT COALESCE((\n'
    || E'                COALESCE(public.editorial_file_client_approval_waived(root.id, _client_id, _project_id), false)\n'
    || E'                AND root.visibility = ''internal''\n'
    || E'                AND root.approval_status = ''none''\n'
    || E'                AND root.requires_approval IS FALSE\n'
    || E'                AND child.locked_at IS NULL\n'
    || E'                AND root.status = ''ready'' AND root.version IS NOT NULL\n'
    || E'                AND NULLIF(btrim(root.sha256), '''') IS NOT NULL\n'
    || E'                AND NOT COALESCE(public.file_is_editable(root.id), true)\n'
    || E'                AND child.visibility = ''internal''\n'
    || E'                AND child.approval_status = ''none''\n'
    || E'                AND child.requires_approval IS FALSE\n'
    || E'              ), false)\n'
    || E'            )\n';
  _a2 constant text :=
       E'                AND child.visibility = ''approval''\n'
    || E'                AND child.requires_approval IS TRUE\n';
  _n2 constant text :=
       E'                AND (\n'
    || E'                  (child.visibility = ''approval'' AND child.requires_approval IS TRUE)\n'
    || E'                  -- 16/12/2026: formato interno, só com raiz interna.\n'
    || E'                  OR (\n'
    || E'                    child.visibility = ''internal''\n'
    || E'                    AND child.requires_approval IS FALSE\n'
    || E'                    AND root.visibility = ''internal''\n'
    || E'                    AND root.approval_status = ''none''\n'
    || E'                    AND root.requires_approval IS FALSE\n'
    || E'                  )\n'
    || E'                )\n';
  _marca_124643 constant text := '08/12/2026: lâmina sem trava';
  _def text;
  _owner oid; _acl text; _secdef boolean; _volatile "char"; _config text[];
  _antes uuid[]; _depois uuid[]; _novos uuid[]; _fora uuid[];
BEGIN
  -- ─── 0) preflight ────────────────────────────────────────────────────
  IF to_regprocedure('public.editorial_file_client_approval_waived(uuid,uuid,uuid)') IS NULL
    OR to_regprocedure('public.file_is_editable(uuid)') IS NULL
    OR to_regclass('social_private.autopublish_function_backups') IS NULL THEN
    RAISE EXCEPTION 'preflight: 20261204143219 ausente ou objetos faltando; nada aplicado';
  END IF;
  _def := replace(pg_catalog.pg_get_functiondef(_sig), E'\r\n', E'\n');
  IF position(_marca_124643 IN _def) = 0 THEN
    RAISE EXCEPTION 'preflight: 20261208124643 não aplicada; nada aplicado';
  END IF;
  IF position('16/12/2026: lâmina interna' IN _def) > 0 THEN
    RAISE EXCEPTION 'preflight: proposta 20261216 já aplicada (forward-only); nada feito';
  END IF;
  IF (length(_def) - length(replace(_def, _a1, ''))) / length(_a1) <> 1
    OR (length(_def) - length(replace(_def, _a2, ''))) / length(_a2) <> 1 THEN
    RAISE EXCEPTION 'preflight: âncoras A1/A2 não encontradas exatamente 1 vez; nada aplicado';
  END IF;
  SELECT p.proowner, p.proacl::text, p.prosecdef, p.provolatile, p.proconfig
    INTO _owner, _acl, _secdef, _volatile, _config
    FROM pg_catalog.pg_proc AS p WHERE p.oid = _sig;
  IF _secdef IS NOT TRUE OR _volatile <> 's'
    OR array_to_string(_config, ',') IS DISTINCT FROM 'search_path=""' THEN
    RAISE EXCEPTION 'preflight: atributos inesperados; nada aplicado';
  END IF;

  -- ─── 1) backup + linha de base ───────────────────────────────────────
  INSERT INTO social_private.autopublish_function_backups (function_signature, prosrc_md5, functiondef, reason)
  SELECT p.oid::regprocedure::text, md5(p.prosrc), pg_catalog.pg_get_functiondef(p.oid), _motivo
    FROM pg_catalog.pg_proc AS p WHERE p.oid = _sig;

  SELECT COALESCE(array_agg(r.id ORDER BY r.id), '{}') INTO _antes
    FROM public.files AS r
   WHERE r.parent_file_id IS NULL AND r.archived_at IS NULL
     AND public.editorial_file_is_publishable_media(r.id, r.client_id, r.project_id);

  -- ─── 2) patch contado ────────────────────────────────────────────────
  EXECUTE replace(replace(_def, _a1, _n1), _a2, _n2);

  -- ─── 3) conferência ──────────────────────────────────────────────────
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_proc AS p WHERE p.oid = _sig
      AND (p.proowner IS DISTINCT FROM _owner
        OR COALESCE(p.proacl::text, '') IS DISTINCT FROM COALESCE(_acl, '')
        OR p.prosecdef IS DISTINCT FROM _secdef
        OR p.provolatile IS DISTINCT FROM _volatile
        OR array_to_string(p.proconfig, ',') IS DISTINCT FROM array_to_string(_config, ','))
  ) THEN
    RAISE EXCEPTION 'conferência: dono, privilégios ou atributos mudaram; desfeito';
  END IF;

  SELECT COALESCE(array_agg(r.id ORDER BY r.id), '{}') INTO _depois
    FROM public.files AS r
   WHERE r.parent_file_id IS NULL AND r.archived_at IS NULL
     AND public.editorial_file_is_publishable_media(r.id, r.client_id, r.project_id);

  IF NOT (_antes <@ _depois) THEN
    RAISE EXCEPTION 'conferência: peça aceita antes passou a ser recusada; desfeito';
  END IF;
  SELECT COALESCE(array_agg(n), '{}') INTO _novos FROM unnest(_depois) AS n WHERE NOT (n = ANY (_antes));
  SELECT COALESCE(array_agg(r.id), '{}') INTO _fora
    FROM public.files AS r
   WHERE r.id = ANY (_novos)
     AND (
       NOT COALESCE(public.editorial_file_client_approval_waived(r.id, r.client_id, r.project_id), false)
       OR r.visibility IS DISTINCT FROM 'internal'
       OR EXISTS (
         SELECT 1 FROM public.files AS c
          WHERE c.parent_file_id = r.id AND c.locked_at IS NULL
            AND (c.status IS DISTINCT FROM 'ready' OR c.archived_at IS NOT NULL
              OR c.agency_approval_status IS DISTINCT FROM 'approved'
              OR c.approval_status IS DISTINCT FROM 'none'
              OR c.visibility IS DISTINCT FROM 'internal'
              OR c.requires_approval IS NOT FALSE
              OR c.client_decided_at IS NOT NULL OR c.client_decided_by IS NOT NULL
              OR NULLIF(btrim(c.sha256), '') IS NULL OR c.version IS NULL
              OR COALESCE(public.file_is_editable(c.id), true))
       )
     );
  IF cardinality(_fora) > 0 THEN
    RAISE EXCEPTION 'conferência: % peça(s) nova(s) fora da regra; desfeito', cardinality(_fora);
  END IF;
  RAISE NOTICE 'carrossel interno dispensado: % antes, % depois, % novas', cardinality(_antes), cardinality(_depois), cardinality(_novos);
END
$carrossel_interno$;

COMMIT;

-- ROLLBACK LÓGICO (parar se houver agendamentos dependentes e consultar o responsável)
-- BEGIN;
-- DO $rb$
-- DECLARE _b record;
-- BEGIN
--   SELECT functiondef INTO _b FROM social_private.autopublish_function_backups
--    WHERE reason = '20261216 carrossel interno dispensado: definição antes do patch'
--    ORDER BY id DESC LIMIT 1;
--   IF NOT FOUND THEN RAISE EXCEPTION 'rollback: backup não encontrado'; END IF;
--   EXECUTE _b.functiondef;
-- END $rb$;
-- COMMIT;
