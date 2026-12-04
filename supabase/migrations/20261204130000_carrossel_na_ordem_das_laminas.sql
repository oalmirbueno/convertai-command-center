-- INF-19 (04/12/2026): carrossel saiu no Instagram fora de ordem (01, 05, 04, 03, 02).
--
-- Causa: a publicação sem lâminas congeladas (social_private.editorial_publication_assets
-- vazio) cai no "fallback por nome" de social_private.autopublish_storage_paths. Esse
-- fallback só reconhecia "card/slide/página/page N" e "N-" no começo do nome. O nome
-- que a Agenda e o MCP dão às filhas, "Título (2/5)", não casava com nada: todas
-- ficavam com a mesma chave (32000) e o desempate era created_at crescente, a ordem
-- em que as linhas foram inseridas (aqui, invertida). A raiz sempre entra primeiro.
--
-- Conserto: o fallback passa a ler também "(n/N)" (o mesmo que a Agenda lê em
-- editorialMedia.ts e o MCP em editorial.ts), com a mesma precedência da Agenda
-- ("(n/N)", depois "card/slide/página N", depois "N-"), e o desempate vira
-- created_at e depois id, para a ordem ser estável e repetível.
--
-- O resto não muda: a lista congelada continua mandando quando existe; a ordem
-- dos containers filhos (child_urls[i] → child_request_ids[i] → child_container_ids[i]
-- → children=) já é por índice e não depende de qual resposta da Meta chega antes.
--
-- Só troca o corpo de uma função (mesma assinatura, mesmos atributos); sem tabela,
-- sem dado. Rollback: recriar a função com o corpo da migration
-- 20260813230000_autopublish_v4_signed_urls.sql.

CREATE OR REPLACE FUNCTION social_private.autopublish_storage_paths(
  _publication_id uuid,
  _root_file_id uuid
)
RETURNS text[]
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  _paths text[];
BEGIN
  -- Ordem oficial: a lista congelada no agendamento.
  SELECT ARRAY(
    SELECT file_row.storage_path
    FROM social_private.editorial_publication_assets AS asset
    JOIN public.files AS file_row ON file_row.id = asset.file_id
    WHERE asset.publication_id = _publication_id
      AND file_row.storage_path IS NOT NULL
    ORDER BY asset.position
  )
  INTO _paths;

  IF _paths IS NOT NULL AND array_length(_paths, 1) >= 1 THEN
    RETURN _paths;
  END IF;

  -- Agendamento antigo sem lista congelada: capa + cartões pela posição no nome.
  SELECT ARRAY(
    SELECT path FROM (
      SELECT root_row.storage_path AS path, -1 AS order_index,
             NULL::timestamptz AS created_at, root_row.id AS file_id
      FROM public.files AS root_row
      WHERE root_row.id = _root_file_id
      UNION ALL
      SELECT
        child.storage_path,
        COALESCE(
          NULLIF(substring(child.file_name FROM '\((\d{1,4})\s*/\s*\d+\)'), '')::int,
          NULLIF(substring(child.file_name FROM '(?i)(?:card|slide|p[aá]gina|page)[ ._-]*(\d+)'), '')::int,
          NULLIF(substring(child.file_name FROM '^(\d+)[ ._-]'), '')::int,
          32000
        ),
        child.created_at,
        child.id
      FROM public.files AS child
      WHERE child.parent_file_id = _root_file_id
        AND child.archived_at IS NULL
        AND COALESCE(child.status, 'ready') NOT IN ('deleted', 'failed')
    ) AS all_items
    WHERE path IS NOT NULL
    ORDER BY order_index, created_at NULLS LAST, file_id
  )
  INTO _paths;

  RETURN COALESCE(_paths, ARRAY[]::text[]);
END;
$function$;
