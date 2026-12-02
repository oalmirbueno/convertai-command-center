-- HYPE DO MÊS: OPORTUNIDADES REGISTRADAS. TESTE DE BANCO (pgTAP) DA PROPOSTA (02/12/2026)
--
-- Só para banco DESCARTÁVEL (supabase start local ou o banco isolado do CI), depois de aplicar nele
-- docs/mesa/HYPE-OPORTUNIDADES-proposta.sql. Nunca rode no banco do painel. Tudo roda numa transação e
-- rola de volta no fim: nenhuma linha fica.
--
-- Ainda não foi executado (a sessão que o escreveu não tinha banco nem shell). Como rodar:
--   supabase start
--   psql "$DB_URL_LOCAL" -v ON_ERROR_STOP=1 -f docs/mesa/HYPE-OPORTUNIDADES-proposta.sql
--   psql "$DB_URL_LOCAL" -v ON_ERROR_STOP=1 -f docs/mesa/HYPE-OPORTUNIDADES-teste.sql
--
-- Cobre: deduplicação por (client_id, fonte, titulo) na mesma semana e entre semanas, sem sobrescrever; ACL
-- (admin, equipe com e sem acesso ao cliente, cliente do portal, chave de serviço, escrita direta); validação;
-- leitura por RLS; e o legado: a linha gerada de mesa_hypes não muda e o upsert do gerador não apaga oportunidade.
-- A corrida de verdade (duas transações) está em docs/mesa/HYPE-OPORTUNIDADES-teste-concorrencia.sql.
BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap;

SELECT * FROM no_plan();

DO $$
BEGIN
  IF to_regclass('public.mesa_hype_oportunidades') IS NULL THEN
    RAISE EXCEPTION 'aplique docs/mesa/HYPE-OPORTUNIDADES-proposta.sql neste banco descartável antes do teste';
  END IF;
END $$;

ALTER TABLE public.profiles DISABLE TRIGGER USER;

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

-- ─── Pessoas e clientes sintéticos ───────────────────────────────────────
--   ...01 admin; ...02 gestor com acesso ao cliente A; ...03 gestor sem cliente nenhum;
--   ...0a cliente A; ...0b cliente B.

INSERT INTO auth.users (id, email)
VALUES
  ('9a000000-0000-4000-8000-000000000001', 'hype-admin@test.local'),
  ('9a000000-0000-4000-8000-000000000002', 'hype-gestor-com-acesso@test.local'),
  ('9a000000-0000-4000-8000-000000000003', 'hype-gestor-sem-acesso@test.local'),
  ('9a000000-0000-4000-8000-00000000000a', 'hype-cliente-a@test.local'),
  ('9a000000-0000-4000-8000-00000000000b', 'hype-cliente-b@test.local');

-- O gatilho de auth.users cria o perfil de cada um (como nos outros testes de supabase/tests/database).
SELECT is(
  (SELECT count(*) FROM public.profiles WHERE id::text LIKE '9a000000-0000-4000-8000-%'),
  5::bigint, 'os cinco perfis sintéticos existem'
);

DELETE FROM public.user_roles WHERE user_id::text LIKE '9a000000-0000-4000-8000-%';

INSERT INTO public.user_roles (user_id, role)
VALUES
  ('9a000000-0000-4000-8000-000000000001', 'admin'),
  ('9a000000-0000-4000-8000-000000000002', 'manager'),
  ('9a000000-0000-4000-8000-000000000003', 'manager'),
  ('9a000000-0000-4000-8000-00000000000a', 'client'),
  ('9a000000-0000-4000-8000-00000000000b', 'client');

INSERT INTO public.team_client_assignments (user_id, client_id)
VALUES ('9a000000-0000-4000-8000-000000000002', '9a000000-0000-4000-8000-00000000000a');

-- Datas relativas a hoje em São Paulo (a função recusa oportunidade já vencida).
SELECT set_config('teste.hoje', ((now() AT TIME ZONE 'America/Sao_Paulo')::date)::text, true);
SELECT set_config('teste.semana', (date_trunc('week', current_setting('teste.hoje')::date)::date)::text, true);
SELECT set_config('teste.proxima', (current_setting('teste.semana')::date + 7)::text, true);

SELECT is(extract(isodow FROM current_setting('teste.semana')::date)::int, 1, 'a semana do teste começa na segunda-feira');

-- Legado: uma leitura gerada da semana passada, como o gerador grava hoje.
INSERT INTO public.mesa_hypes (client_id, semana, itens, resumo, custo_usd)
VALUES (
  '9a000000-0000-4000-8000-00000000000a',
  current_setting('teste.semana')::date - 7,
  '[{"titulo": "Hype gerado antigo", "tipo": "hype", "nota": 7.5, "fonte": "https://exemplo.test/gerado"}]'::jsonb,
  'Leitura gerada da semana passada',
  0.12
);

-- ─── 1) Registro e deduplicação ─────────────────────────────────────────

SELECT pg_temp.act_as('9a000000-0000-4000-8000-000000000001');
SELECT set_config('teste.r1', public.mesa_hype_registrar_oportunidade(
  '9a000000-0000-4000-8000-00000000000a', current_setting('teste.semana')::date,
  'Feriado prolongado na cidade', 'hype', 'https://exemplo.test/noticia/feriado',
  current_setting('teste.hoje')::date - 1, current_setting('teste.hoje')::date + 5,
  'orion', 'Seu fim de semana começa na quinta', 8.5
)::text, true);
-- A mesma chamada de novo.
SELECT set_config('teste.r2', public.mesa_hype_registrar_oportunidade(
  '9a000000-0000-4000-8000-00000000000a', current_setting('teste.semana')::date,
  'Feriado prolongado na cidade', 'hype', 'https://exemplo.test/noticia/feriado',
  current_setting('teste.hoje')::date - 1, current_setting('teste.hoje')::date + 5,
  'orion', 'Seu fim de semana começa na quinta', 8.5
)::text, true);
-- A mesma fonte e o mesmo título, em OUTRA semana e com o resto diferente (e o título com espaço sobrando).
SELECT set_config('teste.r3', public.mesa_hype_registrar_oportunidade(
  '9a000000-0000-4000-8000-00000000000a', current_setting('teste.proxima')::date,
  '  Feriado   prolongado na cidade ', 'nicho', 'https://exemplo.test/noticia/feriado',
  current_setting('teste.hoje')::date, current_setting('teste.proxima')::date + 6,
  'trafe', 'Outro gancho, que não pode entrar', 2
)::text, true);
-- Outro título na mesma fonte é outra oportunidade; esta, numa semana SEM linha gerada.
SELECT set_config('teste.r4', public.mesa_hype_registrar_oportunidade(
  '9a000000-0000-4000-8000-00000000000a', current_setting('teste.proxima')::date,
  'Trânsito muda no feriado', 'nicho', 'https://exemplo.test/noticia/feriado',
  current_setting('teste.hoje')::date, current_setting('teste.proxima')::date + 6,
  'gancho', 'O caminho que ninguém te contou', NULL
)::text, true);
-- A mesma fonte e o mesmo título para OUTRO cliente é outra oportunidade.
SELECT set_config('teste.r5', public.mesa_hype_registrar_oportunidade(
  '9a000000-0000-4000-8000-00000000000b', current_setting('teste.semana')::date,
  'Feriado prolongado na cidade', 'hype', 'https://exemplo.test/noticia/feriado',
  current_setting('teste.hoje')::date - 1, current_setting('teste.hoje')::date + 5,
  'vega', 'Seu fim de semana começa na quinta', NULL
)::text, true);
RESET ROLE;

SELECT is((current_setting('teste.r1')::jsonb ->> 'criada')::boolean, true, 'primeiro registro cria');
SELECT is(current_setting('teste.r1')::jsonb -> 'oportunidade' ->> 'criado_por', '9a000000-0000-4000-8000-000000000001', 'criado_por é a pessoa da sessão (auth.uid)');
SELECT is((current_setting('teste.r2')::jsonb ->> 'criada')::boolean, false, 'repetir não cria de novo');
SELECT is((current_setting('teste.r2')::jsonb ->> 'ja_existia')::boolean, true, 'repetir avisa que já existia');
SELECT is(current_setting('teste.r2')::jsonb -> 'oportunidade' ->> 'id', current_setting('teste.r1')::jsonb -> 'oportunidade' ->> 'id', 'repetir devolve a mesma oportunidade');
SELECT is((current_setting('teste.r3')::jsonb ->> 'criada')::boolean, false, 'entre semanas: a mesma fonte e título não cria outra');
SELECT is(current_setting('teste.r3')::jsonb -> 'oportunidade' ->> 'id', current_setting('teste.r1')::jsonb -> 'oportunidade' ->> 'id', 'entre semanas: devolve a que já existe');
SELECT is((current_setting('teste.r4')::jsonb ->> 'criada')::boolean, true, 'outro título na mesma fonte é outra oportunidade');
SELECT is((current_setting('teste.r5')::jsonb ->> 'criada')::boolean, true, 'a mesma oportunidade para outro cliente é outra linha');

SELECT is(
  (SELECT count(*) FROM public.mesa_hype_oportunidades WHERE client_id = '9a000000-0000-4000-8000-00000000000a'),
  2::bigint, 'cliente A tem exatamente duas oportunidades'
);
SELECT results_eq(
  $$SELECT semana, tipo, destino, gancho, nota, validade FROM public.mesa_hype_oportunidades
     WHERE id = (current_setting('teste.r1')::jsonb -> 'oportunidade' ->> 'id')::uuid$$,
  $$SELECT current_setting('teste.semana')::date, 'hype'::text, 'orion'::text, 'Seu fim de semana começa na quinta'::text,
           8.5::numeric(3,1), current_setting('teste.hoje')::date + 5$$,
  'a oportunidade existente não foi sobrescrita (semana, tipo, destino, gancho, nota e validade de antes)'
);

-- ─── 2) ACL ──────────────────────────────────────────────────────────────

SELECT pg_temp.act_as('9a000000-0000-4000-8000-000000000002');
SELECT set_config('teste.r6', public.mesa_hype_registrar_oportunidade(
  '9a000000-0000-4000-8000-00000000000a', current_setting('teste.semana')::date,
  'Semana do consumidor local', 'hype', 'https://exemplo.test/noticia/consumidor',
  current_setting('teste.hoje')::date, current_setting('teste.hoje')::date + 3,
  'prisma', 'O que muda para quem compra perto de casa', 6
)::text, true);
SELECT throws_ok(
  $$SELECT public.mesa_hype_registrar_oportunidade('9a000000-0000-4000-8000-00000000000b', current_setting('teste.semana')::date,
     'Fora do meu cliente', 'hype', 'https://exemplo.test/x', current_setting('teste.hoje')::date, current_setting('teste.hoje')::date + 3,
     'orion', 'Gancho qualquer', NULL)$$,
  '42501', NULL, 'equipe com acesso só ao cliente A não registra no cliente B'
);
SELECT is((SELECT count(*) FROM public.mesa_hype_oportunidades), 3::bigint, 'gestor com acesso lê só as do cliente A (RLS)');
RESET ROLE;
SELECT is(current_setting('teste.r6')::jsonb -> 'oportunidade' ->> 'criado_por', '9a000000-0000-4000-8000-000000000002', 'equipe com acesso registra, e o autor é ela');

SELECT pg_temp.act_as('9a000000-0000-4000-8000-000000000003');
SELECT throws_ok(
  $$SELECT public.mesa_hype_registrar_oportunidade('9a000000-0000-4000-8000-00000000000a', current_setting('teste.semana')::date,
     'Sem acesso', 'hype', 'https://exemplo.test/y', current_setting('teste.hoje')::date, current_setting('teste.hoje')::date + 3,
     'orion', 'Gancho qualquer', NULL)$$,
  '42501', NULL, 'equipe sem acesso ao cliente não registra'
);
SELECT is((SELECT count(*) FROM public.mesa_hype_oportunidades), 0::bigint, 'equipe sem acesso não lê nenhuma (RLS)');
RESET ROLE;

SELECT pg_temp.act_as('9a000000-0000-4000-8000-00000000000a');
SELECT throws_ok(
  $$SELECT public.mesa_hype_registrar_oportunidade('9a000000-0000-4000-8000-00000000000a', current_setting('teste.semana')::date,
     'Cliente tentando', 'hype', 'https://exemplo.test/z', current_setting('teste.hoje')::date, current_setting('teste.hoje')::date + 3,
     'orion', 'Gancho qualquer', NULL)$$,
  '42501', NULL, 'o cliente do portal não registra'
);
SELECT is((SELECT count(*) FROM public.mesa_hype_oportunidades), 0::bigint, 'o cliente do portal não lê (RLS)');
RESET ROLE;

-- Escrita direta não existe para ninguém da API: nem a equipe, nem a chave de serviço.
SELECT pg_temp.act_as('9a000000-0000-4000-8000-000000000001');
SELECT throws_ok(
  $$INSERT INTO public.mesa_hype_oportunidades (client_id, semana, titulo, tipo, fonte, data_fonte, validade, destino, gancho, criado_por)
    VALUES ('9a000000-0000-4000-8000-00000000000a', current_setting('teste.semana')::date, 'Direto', 'hype', 'https://exemplo.test/direto',
            current_setting('teste.hoje')::date, current_setting('teste.hoje')::date + 3, 'orion', 'Gancho direto', '9a000000-0000-4000-8000-000000000001')$$,
  '42501', NULL, 'admin autenticado não insere direto na tabela'
);
SELECT throws_ok(
  $$UPDATE public.mesa_hype_oportunidades SET gancho = 'Sobrescrito'$$,
  '42501', NULL, 'admin autenticado não altera oportunidade'
);
SELECT throws_ok(
  $$DELETE FROM public.mesa_hype_oportunidades$$,
  '42501', NULL, 'admin autenticado não apaga oportunidade'
);
RESET ROLE;

SET LOCAL ROLE service_role;
SELECT throws_ok(
  $$UPDATE public.mesa_hype_oportunidades SET gancho = 'Sobrescrito pela chave de serviço'$$,
  '42501', NULL, 'a chave de serviço não altera oportunidade'
);
SELECT throws_ok(
  $$DELETE FROM public.mesa_hype_oportunidades$$,
  '42501', NULL, 'a chave de serviço não apaga oportunidade'
);
SELECT throws_ok(
  $$SELECT public.mesa_hype_registrar_oportunidade('9a000000-0000-4000-8000-00000000000a', current_setting('teste.semana')::date,
     'Pela chave de serviço', 'hype', 'https://exemplo.test/s', current_setting('teste.hoje')::date, current_setting('teste.hoje')::date + 3,
     'orion', 'Gancho qualquer', NULL)$$,
  '42501', NULL, 'a chave de serviço não executa o registro (não há pessoa)'
);
SELECT is((SELECT count(*) FROM public.mesa_hype_oportunidades), 4::bigint, 'a chave de serviço lê (a leitura do MCP usa)');
RESET ROLE;

SET LOCAL ROLE anon;
SELECT throws_ok(
  $$SELECT public.mesa_hype_registrar_oportunidade('9a000000-0000-4000-8000-00000000000a', current_setting('teste.semana')::date,
     'Anônimo', 'hype', 'https://exemplo.test/a', current_setting('teste.hoje')::date, current_setting('teste.hoje')::date + 3,
     'orion', 'Gancho qualquer', NULL)$$,
  '42501', NULL, 'anônimo não executa o registro'
);
RESET ROLE;

-- ─── 3) Validação ────────────────────────────────────────────────────────

SELECT pg_temp.act_as('9a000000-0000-4000-8000-000000000001');
SELECT throws_ok(
  $$SELECT public.mesa_hype_registrar_oportunidade('9a000000-0000-4000-8000-00000000000a', current_setting('teste.semana')::date + 1,
     'Semana na terça', 'hype', 'https://exemplo.test/v1', current_setting('teste.hoje')::date, current_setting('teste.hoje')::date + 9,
     'orion', 'Gancho qualquer', NULL)$$,
  '22023', NULL, 'semana que não é segunda-feira é recusada'
);
SELECT throws_ok(
  $$SELECT public.mesa_hype_registrar_oportunidade('9a000000-0000-4000-8000-00000000000a', current_setting('teste.semana')::date,
     'Fonte sem https', 'hype', 'http://exemplo.test/v2', current_setting('teste.hoje')::date, current_setting('teste.hoje')::date + 3,
     'orion', 'Gancho qualquer', NULL)$$,
  '22023', NULL, 'fonte http é recusada'
);
SELECT throws_ok(
  $$SELECT public.mesa_hype_registrar_oportunidade('9a000000-0000-4000-8000-00000000000a', current_setting('teste.semana')::date,
     'Fonte com senha', 'hype', 'https://usuario:senha@exemplo.test/v3', current_setting('teste.hoje')::date, current_setting('teste.hoje')::date + 3,
     'orion', 'Gancho qualquer', NULL)$$,
  '22023', NULL, 'fonte com usuário e senha é recusada'
);
SELECT throws_ok(
  $$SELECT public.mesa_hype_registrar_oportunidade('9a000000-0000-4000-8000-00000000000a', current_setting('teste.semana')::date,
     'Tipo errado', 'viral', 'https://exemplo.test/v4', current_setting('teste.hoje')::date, current_setting('teste.hoje')::date + 3,
     'orion', 'Gancho qualquer', NULL)$$,
  '22023', NULL, 'tipo fora de hype|nicho é recusado'
);
SELECT throws_ok(
  $$SELECT public.mesa_hype_registrar_oportunidade('9a000000-0000-4000-8000-00000000000a', current_setting('teste.semana')::date,
     'Destino errado', 'hype', 'https://exemplo.test/v5', current_setting('teste.hoje')::date, current_setting('teste.hoje')::date + 3,
     'radar', 'Gancho qualquer', NULL)$$,
  '22023', NULL, 'destino fora da lista é recusado'
);
SELECT throws_ok(
  $$SELECT public.mesa_hype_registrar_oportunidade('9a000000-0000-4000-8000-00000000000a', current_setting('teste.semana')::date,
     'Nota alta demais', 'hype', 'https://exemplo.test/v6', current_setting('teste.hoje')::date, current_setting('teste.hoje')::date + 3,
     'orion', 'Gancho qualquer', 11)$$,
  '22023', NULL, 'nota acima de 10 é recusada'
);
SELECT throws_ok(
  $$SELECT public.mesa_hype_registrar_oportunidade('9a000000-0000-4000-8000-00000000000a', current_setting('teste.semana')::date - 7,
     'Já venceu', 'hype', 'https://exemplo.test/v7', current_setting('teste.hoje')::date - 9, current_setting('teste.hoje')::date - 1,
     'orion', 'Gancho qualquer', NULL)$$,
  '22023', NULL, 'oportunidade nova já vencida é recusada'
);
SELECT throws_ok(
  $$SELECT public.mesa_hype_registrar_oportunidade('9a000000-0000-4000-8000-00000000000a', current_setting('teste.semana')::date,
     'Fonte do futuro', 'hype', 'https://exemplo.test/v8', current_setting('teste.hoje')::date + 3, current_setting('teste.hoje')::date + 5,
     'orion', 'Gancho qualquer', NULL)$$,
  '22023', NULL, 'data_fonte no futuro é recusada'
);
RESET ROLE;

SELECT is((SELECT count(*) FROM public.mesa_hype_oportunidades), 4::bigint, 'nenhuma recusa deixou linha');

-- ─── 4) Legado: a leitura gerada e o gerador seguem como eram ───────────

SELECT results_eq(
  $$SELECT itens, resumo, custo_usd FROM public.mesa_hypes
     WHERE client_id = '9a000000-0000-4000-8000-00000000000a' AND semana = current_setting('teste.semana')::date - 7$$,
  $$SELECT '[{"titulo": "Hype gerado antigo", "tipo": "hype", "nota": 7.5, "fonte": "https://exemplo.test/gerado"}]'::jsonb,
           'Leitura gerada da semana passada'::text, 0.12::numeric$$,
  'registrar oportunidade não toca na linha gerada de mesa_hypes'
);
SELECT is(
  (SELECT count(*) FROM public.mesa_hypes WHERE client_id = '9a000000-0000-4000-8000-00000000000a'),
  1::bigint, 'registrar oportunidade não cria linha em mesa_hypes (semana sem geração continua sem linha gerada)'
);
SELECT is(
  (SELECT count(*) FROM public.mesa_hype_oportunidades
    WHERE client_id = '9a000000-0000-4000-8000-00000000000a' AND semana = current_setting('teste.proxima')::date),
  1::bigint, 'há oportunidade numa semana que não tem linha gerada'
);

-- O gerador grava e depois sobrescreve a linha da semana (o mesmo upsert do agente-calendario).
INSERT INTO public.mesa_hypes (client_id, semana, itens, resumo)
VALUES ('9a000000-0000-4000-8000-00000000000a', current_setting('teste.semana')::date, '[{"titulo": "Primeira leitura"}]'::jsonb, 'um')
ON CONFLICT (client_id, semana) DO UPDATE SET itens = EXCLUDED.itens, resumo = EXCLUDED.resumo;
INSERT INTO public.mesa_hypes (client_id, semana, itens, resumo)
VALUES ('9a000000-0000-4000-8000-00000000000a', current_setting('teste.semana')::date, '[{"titulo": "Leitura refeita"}]'::jsonb, 'dois')
ON CONFLICT (client_id, semana) DO UPDATE SET itens = EXCLUDED.itens, resumo = EXCLUDED.resumo;

SELECT is(
  (SELECT itens -> 0 ->> 'titulo' FROM public.mesa_hypes
    WHERE client_id = '9a000000-0000-4000-8000-00000000000a' AND semana = current_setting('teste.semana')::date),
  'Leitura refeita', 'o gerador segue sobrescrevendo a própria linha'
);
SELECT is(
  (SELECT count(*) FROM public.mesa_hype_oportunidades
    WHERE client_id = '9a000000-0000-4000-8000-00000000000a' AND semana = current_setting('teste.semana')::date),
  2::bigint, 'refazer a leitura gerada não apaga as oportunidades da semana'
);

SELECT * FROM finish();
ROLLBACK;
