-- INF-14 (03/12/2026): post novo de mídia aprovada nasce Story ou Reel quando pedido.
--
-- Caso real: a agente Lume criou posts de Story a partir de arquivos já
-- aprovados do cliente interno. save_editorial_post manda post NOVO com mídia
-- publicável para save_approved_editorial_post_unlocked, que calcula o
-- content_type canônico pelo arquivo (video se mime/extensão/file_type de
-- vídeo; carousel se tem filhos; senão static) e ignora o content_type do
-- payload. O Story só saía em três passos (criar, aprovar e
-- ajustar_formato_publicacao_aprovada com a versão certa).
--
-- Muda só isto, no post NOVO (p_payload sem id): se o payload pede 'story' ou
-- 'reel' e a mídia serve, o content_type é o pedido:
--   * story: peça única de imagem (canônico static) ou de vídeo (canônico video);
--   * reel: só vídeo (canônico video).
-- Carrossel nunca vira Story nem Reel; pedido que não serve fica no canônico
-- (como hoje). Post que já existe segue com o próprio formato (regra de
-- 04/11/2026), e o caminho comum (mídia ainda não aprovada) não muda.
--
-- Como: a definição viva é a de 20261104130000 com os remendos textuais de
-- 20261111143000, 20261111150000 e 20261111150100. Para não reescrever a
-- função inteira (e não perder esses remendos), o corpo é lido com
-- pg_get_functiondef e recebe UM bloco antes do trecho de 04/11/2026, que
-- precisa aparecer exatamente uma vez. Idempotente: com o bloco já presente,
-- nada muda. Sem dado alterado ao aplicar.
--
-- Reverter: mesmo remendo ao contrário (tirar o bloco "03/12/2026 (INF-14)").
-- Sem esta migração o MCP 2.53.0 já cobre o caso: cria no formato da mídia e
-- ajusta na mesma chamada com a versão relida.

DO $mig$
DECLARE
  _def text;
  _alvo text := $a$  -- 04/11/2026: post que já existe tem o próprio texto, e é ele que a aprovação guarda. O nome e a legenda do
  -- arquivo só servem para o post que está nascendo: o vídeo da Mesa traz a legenda no post e não no arquivo.
  IF _post_id IS NOT NULL THEN$a$;
  _novo text := $b$  -- 03/12/2026 (INF-14): post NOVO pedido como Story ou Reel nasce assim quando a mídia serve
  -- (Story: imagem ou vídeo de peça única; Reel: vídeo). Carrossel e pedido que não serve ficam no canônico.
  IF _post_id IS NULL
    AND lower(COALESCE(p_payload->>'content_type', '')) IN ('story', 'reel')
    AND _canonical_content_type IN ('static', 'video')
    AND (
      lower(p_payload->>'content_type') = 'story'
      OR _canonical_content_type = 'video'
    ) THEN
    _canonical_content_type := lower(p_payload->>'content_type');
  END IF;

  -- 04/11/2026: post que já existe tem o próprio texto, e é ele que a aprovação guarda. O nome e a legenda do
  -- arquivo só servem para o post que está nascendo: o vídeo da Mesa traz a legenda no post e não no arquivo.
  IF _post_id IS NOT NULL THEN$b$;
BEGIN
  _def := replace(
    pg_get_functiondef('public.save_approved_editorial_post_unlocked(jsonb,integer)'::regprocedure),
    E'\r\n',
    E'\n'
  );
  IF position('03/12/2026 (INF-14)' IN _def) > 0 THEN
    RETURN;
  END IF;
  IF (length(_def) - length(replace(_def, _alvo, ''))) / length(_alvo) <> 1 THEN
    RAISE EXCEPTION 'save_approved_editorial_post_unlocked: trecho de 04/11/2026 nao encontrado uma vez';
  END IF;
  EXECUTE replace(_def, _alvo, _novo);
END
$mig$;
