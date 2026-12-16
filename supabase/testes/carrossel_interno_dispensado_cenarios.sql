-- Cenários fictícios (nenhum dado real). A = dispensada, B = outra regra, C = dispensada excluída.
ALTER TABLE public.files
  ALTER COLUMN project_id SET DEFAULT 'd0000000-0000-0000-0000-000000000001',
  ALTER COLUMN client_id SET DEFAULT 'a0000000-0000-0000-0000-000000000001',
  ALTER COLUMN status SET DEFAULT 'ready',
  ALTER COLUMN agency_approval_status SET DEFAULT 'approved',
  ALTER COLUMN approval_status SET DEFAULT 'none',
  ALTER COLUMN visibility SET DEFAULT 'internal',
  ALTER COLUMN requires_approval SET DEFAULT false,
  ALTER COLUMN sha256 SET DEFAULT 'sha-ficticio',
  ALTER COLUMN version SET DEFAULT 1,
  ALTER COLUMN mime_type SET DEFAULT 'image/png';

INSERT INTO public.profiles(id, deleted_at, modo_aprovacao_do_cliente) VALUES
  ('a0000000-0000-0000-0000-000000000001', NULL, 'dispensada'),
  ('b0000000-0000-0000-0000-000000000001', NULL, 'obrigatoria'),
  ('c0000000-0000-0000-0000-000000000001', now(), 'dispensada');

-- Raízes
INSERT INTO public.files(id) VALUES
  ('10000000-0000-0000-0000-000000000001'),  -- r1 peça única
  ('10000000-0000-0000-0000-000000000002'),  -- r2 carrossel interno ok
  ('10000000-0000-0000-0000-000000000004'),
  ('10000000-0000-0000-0000-000000000005'),
  ('10000000-0000-0000-0000-000000000006'),
  ('10000000-0000-0000-0000-000000000007'),
  ('10000000-0000-0000-0000-000000000012'),
  ('10000000-0000-0000-0000-000000000013');
INSERT INTO public.files(id, client_id) VALUES
  ('10000000-0000-0000-0000-000000000003', 'b0000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000011', 'c0000000-0000-0000-0000-000000000001');
INSERT INTO public.files(id, visibility, approval_status, requires_approval) VALUES
  ('10000000-0000-0000-0000-000000000008', 'approval', 'pending', true),
  ('10000000-0000-0000-0000-000000000009', 'approval', 'pending', true);
INSERT INTO public.files(id, client_decided_at) VALUES
  ('10000000-0000-0000-0000-000000000010', now());

UPDATE public.files SET mime_type='video/mp4' WHERE id='10000000-0000-0000-0000-000000000001';
-- Lâminas (2 por carrossel; a segunda carrega o defeito do cenário)
INSERT INTO public.files(id, parent_file_id, client_id)
SELECT ('20000000-0000-0000-0000-000000000' || lpad(n::text, 2, '0') || k)::uuid,
       ('10000000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid,
       CASE n WHEN 3 THEN 'b0000000-0000-0000-0000-000000000001'::uuid
              WHEN 11 THEN 'c0000000-0000-0000-0000-000000000001'::uuid
              ELSE 'a0000000-0000-0000-0000-000000000001'::uuid END
FROM generate_series(2, 13) AS n, (VALUES ('1'), ('2')) AS v(k)
WHERE n NOT IN (9);
INSERT INTO public.files(id,parent_file_id)
SELECT gen_random_uuid(),'10000000-0000-0000-0000-000000000002' FROM generate_series(1,4);
-- r9: lâminas no formato de 20261208124643 (approval/none/true)
INSERT INTO public.files(id, parent_file_id, visibility, requires_approval) VALUES
  ('20000000-0000-0000-0000-000000000091', '10000000-0000-0000-0000-000000000009', 'approval', true),
  ('20000000-0000-0000-0000-000000000092', '10000000-0000-0000-0000-000000000009', 'approval', true);

UPDATE public.files SET agency_approval_status = 'pending' WHERE id = '20000000-0000-0000-0000-000000000042';
UPDATE public.files SET requires_approval = true          WHERE id = '20000000-0000-0000-0000-000000000052';
UPDATE public.files SET archived_at = now()               WHERE id = '20000000-0000-0000-0000-000000000062';
UPDATE public.files SET status = 'draft'                  WHERE id = '20000000-0000-0000-0000-000000000072';
UPDATE public.files SET sha256 = NULL                     WHERE id = '20000000-0000-0000-0000-000000000122';
UPDATE public.files SET mime_type = 'application/pdf'     WHERE id = '20000000-0000-0000-0000-000000000132';

CREATE TEMP VIEW t AS
SELECT id, public.editorial_file_is_publishable_media(id, client_id, project_id) AS pub
FROM public.files WHERE parent_file_id IS NULL;

SELECT n, teste, ok FROM (VALUES
  (1, 'peça única interna dispensada passa', (SELECT pub FROM t WHERE id = '10000000-0000-0000-0000-000000000001')),
  (2, 'carrossel interno dispensado (raiz + lâminas) passa', (SELECT pub FROM t WHERE id = '10000000-0000-0000-0000-000000000002')),
  (3, 'mesmo formato para outro cliente segue recusado', NOT (SELECT pub FROM t WHERE id = '10000000-0000-0000-0000-000000000003')),
  (4, 'lâmina sem Lupa (agência pending) recusa', NOT (SELECT pub FROM t WHERE id = '10000000-0000-0000-0000-000000000004')),
  (5, 'lâmina interna com requires_approval true recusa', NOT (SELECT pub FROM t WHERE id = '10000000-0000-0000-0000-000000000005')),
  (6, 'lâmina arquivada recusa', NOT (SELECT pub FROM t WHERE id = '10000000-0000-0000-0000-000000000006')),
  (7, 'lâmina não ready recusa', NOT (SELECT pub FROM t WHERE id = '10000000-0000-0000-0000-000000000007')),
  (8, 'lâmina interna sob raiz liberada (formatos misturados) recusa', NOT (SELECT pub FROM t WHERE id = '10000000-0000-0000-0000-000000000008')),
  (9, 'formato de 20261208124643 continua passando', (SELECT pub FROM t WHERE id = '10000000-0000-0000-0000-000000000009')),
  (10, 'raiz com decisão do cliente recusa', NOT (SELECT pub FROM t WHERE id = '10000000-0000-0000-0000-000000000010')),
  (11, 'cliente dispensado excluído recusa', NOT (SELECT pub FROM t WHERE id = '10000000-0000-0000-0000-000000000011')),
  (12, 'lâmina sem sha256 recusa', NOT (SELECT pub FROM t WHERE id = '10000000-0000-0000-0000-000000000012')),
  (13, 'lâmina documento (pdf) recusa', NOT (SELECT pub FROM t WHERE id = '10000000-0000-0000-0000-000000000013')),
  (14, 'raiz e lâminas aprovadas seguem imutáveis', NOT public.file_is_editable('10000000-0000-0000-0000-000000000002')
      AND NOT public.file_is_editable('20000000-0000-0000-0000-000000000021')),
  (16, 'uma linha de backup por patch', (SELECT count(*) = 1 FROM social_private.autopublish_function_backups)),
  (17, 'nenhum arquivo reclassificado', (SELECT count(*) = 0 FROM public.files WHERE visibility NOT IN ('internal','approval')))
) AS r(n, teste, ok) ORDER BY n;
