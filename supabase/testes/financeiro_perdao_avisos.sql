-- Executar SOMENTE em PostgreSQL isolado (PGlite) com o recorte do runner + migrations aplicadas.
-- Acréscimo de 14/12/2026: perdão e baixa fora dos "abertos" (CRM, central do e-mail, régua), pausa/inatividade
-- depois da aprovação, fila legada do Hermes sem cobrança e conferência por ID antes do transporte.
-- Tudo é fictício e fica dentro de uma transação revertida; não aponta projeto nem envia nada.
BEGIN;
CREATE TEMP TABLE r(n serial, teste text, ok boolean, detalhe text);
GRANT ALL ON r TO PUBLIC; GRANT ALL ON SEQUENCE r_n_seq TO PUBLIC;
-- O "transporte" simulado: só grava aqui o que a conferência liberou.
CREATE TEMP TABLE transporte(mensagem_id uuid, enviado_em timestamptz NOT NULL DEFAULT now());
GRANT ALL ON transporte TO PUBLIC;
CREATE FUNCTION pg_temp.ok(_teste text, _ok boolean, _detalhe text DEFAULT NULL) RETURNS void LANGUAGE sql AS
$$ INSERT INTO pg_temp.r(teste, ok, detalhe) VALUES (_teste, COALESCE(_ok, false), _detalhe) $$;
CREATE FUNCTION pg_temp.falha(_teste text, _sql text, _trecho text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN EXECUTE _sql; PERFORM pg_temp.ok(_teste, false, 'passou sem erro');
EXCEPTION WHEN OTHERS THEN PERFORM pg_temp.ok(_teste, position(lower(_trecho) IN lower(SQLERRM)) > 0, SQLERRM); END $$;
CREATE FUNCTION pg_temp.login(_id text, _role text DEFAULT 'authenticated') RETURNS void LANGUAGE sql AS
$$ SELECT set_config('request.jwt.claims', jsonb_build_object('sub', _id, 'role', _role)::text, true)::text IS NOT NULL $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO PUBLIC;
-- Mensagem já aprovada (régua para cobrança, modelo para lembrete), como o tick deixaria.
CREATE FUNCTION pg_temp.msg(_tipo text, _cliente uuid, _chave text, _itens jsonb) RETURNS uuid LANGUAGE sql AS $$
  INSERT INTO public.mensagem_automatica (tipo, client_id, chave, dia, itens, mensagem, destino, payload, payload_hash,
                                          status, aprovado_via, decided_at, valid_until)
  VALUES (_tipo, _cliente, _chave, current_date, _itens, 'Mensagem fictícia de teste',
          '{"channel":"whatsapp","recipient":"Grupo fictício"}'::jsonb, '{}'::jsonb, 'hash-ficticio', 'aprovado',
          CASE WHEN _tipo = 'cobranca' THEN 'regua' ELSE 'modelo' END, now(), now() + interval '1 day')
  RETURNING id $$;
CREATE FUNCTION pg_temp.cobrancas(VARIADIC _ids text[]) RETURNS jsonb LANGUAGE sql AS
$$ SELECT jsonb_agg(jsonb_build_object('billing_id', x, 'valor', b.amount, 'vencimento', b.due_date) ORDER BY o) FROM unnest(_ids) WITH ORDINALITY AS t(x, o) JOIN public.billing b ON b.id=x::uuid $$;
CREATE FUNCTION pg_temp.motivo(_id text) RETURNS text LANGUAGE sql AS
$$ SELECT app_private.mensagem_automatica_motivo_para_parar(m) FROM public.mensagem_automatica m WHERE m.id = _id::uuid $$;

-- ── Pessoas e dados fictícios ──
INSERT INTO public.user_roles(user_id, role) VALUES
  ('aaaaaaaa-0000-4000-8000-000000000001', 'admin'),
  ('a1000000-0000-4000-8000-000000000001', 'client');
INSERT INTO public.agent_settings(key, value) VALUES ('central_review_admin', 'aaaaaaaa-0000-4000-8000-000000000001');
INSERT INTO public.internal_operators(slug) VALUES ('hermes-teste');
UPDATE public.mensagem_modelo SET aprovado_texto = texto, aprovado_em = now() WHERE tipo = 'lembrete_aprovacao';
INSERT INTO public.profiles(id, plan_status, company_name) VALUES
  ('a1000000-0000-4000-8000-000000000001', 'active', 'Empresa fictícia 1'),
  ('a2000000-0000-4000-8000-000000000002', 'active', 'Empresa fictícia 2'),
  ('a3000000-0000-4000-8000-000000000003', 'active', 'Empresa fictícia 3'),
  ('a4000000-0000-4000-8000-000000000004', 'active', 'Empresa fictícia 4'),
  ('a5000000-0000-4000-8000-000000000005', 'active', 'Empresa fictícia 5');
INSERT INTO public.billing(id, client_id, type, amount, status, due_date, description) VALUES
  ('b1100000-0000-4000-8000-000000000011', 'a1000000-0000-4000-8000-000000000001', 'renewal', 100, 'pending', '2020-11-10', 'Renovação fictícia'),
  ('b2100000-0000-4000-8000-000000000021', 'a2000000-0000-4000-8000-000000000002', 'renewal', 80, 'pending', '2020-11-10', 'Renovação fictícia'),
  ('b3100000-0000-4000-8000-000000000031', 'a3000000-0000-4000-8000-000000000003', 'renewal', 70, 'pending', '2020-11-10', 'Renovação fictícia'),
  ('b4100000-0000-4000-8000-000000000041', 'a4000000-0000-4000-8000-000000000004', 'renewal', 100, 'pending', '2020-11-10', 'Renovação fictícia'),
  ('b4200000-0000-4000-8000-000000000042', 'a4000000-0000-4000-8000-000000000004', 'one_off', 50, 'pending', '2020-11-12', 'Avulso fictício'),
  ('b4300000-0000-4000-8000-000000000043', 'a4000000-0000-4000-8000-000000000004', 'one_off', 30, 'pending', '2020-11-13', 'Avulso fictício');
INSERT INTO public.files(id, client_id, approval_status, visibility) VALUES
  ('f1100000-0000-4000-8000-000000000011', 'a1000000-0000-4000-8000-000000000001', 'pending', 'approval'),
  ('f2100000-0000-4000-8000-000000000021', 'a2000000-0000-4000-8000-000000000002', 'pending', 'approval'),
  ('f3100000-0000-4000-8000-000000000031', 'a3000000-0000-4000-8000-000000000003', 'pending', 'approval');

SELECT set_config('r.m11', pg_temp.msg('cobranca', 'a1000000-0000-4000-8000-000000000001', 'teste:cobranca:m11', pg_temp.cobrancas('b1100000-0000-4000-8000-000000000011'))::text, true);
SELECT set_config('r.l11', pg_temp.msg('lembrete_aprovacao', 'a1000000-0000-4000-8000-000000000001', 'teste:lembrete:l11', '[{"file_id":"f1100000-0000-4000-8000-000000000011"}]')::text, true);
SELECT set_config('r.m21', pg_temp.msg('cobranca', 'a2000000-0000-4000-8000-000000000002', 'teste:cobranca:m21', pg_temp.cobrancas('b2100000-0000-4000-8000-000000000021'))::text, true);
SELECT set_config('r.l21', pg_temp.msg('lembrete_aprovacao', 'a2000000-0000-4000-8000-000000000002', 'teste:lembrete:l21', '[{"file_id":"f2100000-0000-4000-8000-000000000021"}]')::text, true);
SELECT set_config('r.m31', pg_temp.msg('cobranca', 'a3000000-0000-4000-8000-000000000003', 'teste:cobranca:m31', pg_temp.cobrancas('b3100000-0000-4000-8000-000000000031'))::text, true);
SELECT set_config('r.l31', pg_temp.msg('lembrete_aprovacao', 'a3000000-0000-4000-8000-000000000003', 'teste:lembrete:l31', '[{"file_id":"f3100000-0000-4000-8000-000000000031"}]')::text, true);
SELECT set_config('r.m41', pg_temp.msg('cobranca', 'a4000000-0000-4000-8000-000000000004', 'teste:cobranca:m41', pg_temp.cobrancas('b4100000-0000-4000-8000-000000000041', 'b4200000-0000-4000-8000-000000000042'))::text, true);
SELECT set_config('r.m42', pg_temp.msg('cobranca', 'a4000000-0000-4000-8000-000000000004', 'teste:cobranca:m42', pg_temp.cobrancas('b4100000-0000-4000-8000-000000000041', 'b4300000-0000-4000-8000-000000000043'))::text, true);
SELECT set_config('r.m43', pg_temp.msg('cobranca', 'a4000000-0000-4000-8000-000000000004', 'teste:cobranca:m43', pg_temp.cobrancas('b4100000-0000-4000-8000-000000000041'))::text, true);
SELECT set_config('r.m44', pg_temp.msg('cobranca', 'a4000000-0000-4000-8000-000000000004', 'teste:cobranca:m44', pg_temp.cobrancas('b4200000-0000-4000-8000-000000000042'))::text, true);
SELECT set_config('r.m45', pg_temp.msg('cobranca', 'a4000000-0000-4000-8000-000000000004', 'teste:cobranca:m45', pg_temp.cobrancas('b4200000-0000-4000-8000-000000000042', 'b4300000-0000-4000-8000-000000000043'))::text, true);
-- Uma cobrança antiga já enviada (histórico): não pode aparecer na fila legada.
INSERT INTO public.mensagem_automatica (tipo, client_id, chave, dia, itens, mensagem, destino, payload, payload_hash, status, aprovado_via,
                                        decided_at, valid_until, executed_at, execution_evidence, execution_run_key)
VALUES ('cobranca', 'a1000000-0000-4000-8000-000000000001', 'teste:cobranca:antiga', current_date - 1,
        pg_temp.cobrancas('b1100000-0000-4000-8000-000000000011'), 'Mensagem fictícia antiga',
        '{"channel":"whatsapp","recipient":"Grupo fictício"}', '{}', 'hash-ficticio', 'aprovado', 'dono',
        now() - interval '1 day', now(), now() - interval '1 day', 'Envio fictício', 'envio-ficticio-antigo');

SELECT pg_temp.ok('antes de qualquer mudança, todas as mensagens valem',
  (SELECT bool_and(pg_temp.motivo(current_setting('r.' || k)) IS NULL)
     FROM unnest(ARRAY['m11','l11','m21','l21','m31','l31','m41','m42','m43','m44','m45']) k));

-- ── Fila legada do Hermes: sem cobrança, lembretes e aprovações preservados ──
SELECT set_config('r.fila', public.mensagens_automaticas_fila_para_agente('hermes-teste')::text, true);
SELECT pg_temp.ok('fila legada não expõe cobrança aprovada',
  NOT EXISTS (SELECT 1 FROM jsonb_array_elements(current_setting('r.fila')::jsonb->'aprovados_para_enviar') x WHERE x->>'tipo' = 'cobranca'));
SELECT pg_temp.ok('fila legada segue entregando os lembretes aprovados',
  (SELECT count(*) = 3 FROM jsonb_array_elements(current_setting('r.fila')::jsonb->'aprovados_para_enviar') x WHERE x->>'tipo' = 'lembrete_aprovacao')
  AND EXISTS (SELECT 1 FROM jsonb_array_elements(current_setting('r.fila')::jsonb->'aprovados_para_enviar') x WHERE x->>'mensagem_id' = current_setting('r.l11')),
  current_setting('r.fila'));
SELECT pg_temp.ok('fila legada não mostra cobrança nos enviados recentes',
  NOT EXISTS (SELECT 1 FROM jsonb_array_elements(current_setting('r.fila')::jsonb->'enviados_recentes') x WHERE x->>'tipo' = 'cobranca')
  AND EXISTS (SELECT 1 FROM public.mensagem_automatica WHERE chave = 'teste:cobranca:antiga' AND executed_at IS NOT NULL));
SELECT pg_temp.ok('cobranças aprovadas continuam aprovadas no painel (nada desfeito)',
  (SELECT count(*) = 8 FROM public.mensagem_automatica WHERE tipo = 'cobranca' AND status = 'aprovado' AND executed_at IS NULL));

-- ── Transporte simulado: perdão entre a retirada da fila e o envio ──
CREATE TEMP TABLE retirada AS
  SELECT id FROM public.mensagem_automatica WHERE id = current_setting('r.m11')::uuid AND status = 'aprovado' AND executed_at IS NULL;
SELECT pg_temp.ok('retirada pegou a cobrança aprovada por ID', (SELECT count(*) = 1 FROM retirada));
SELECT pg_temp.login('aaaaaaaa-0000-4000-8000-000000000001'); SET LOCAL ROLE authenticated;
SELECT public.financeiro_perdoar_titulo('cobranca', 'b1100000-0000-4000-8000-000000000011', 100, 'PERDOAR', 'Perdão entre fila e envio (teste)');
SELECT set_config('r.conf11', public.mensagem_automatica_conferir_para_envio(current_setting('r.m11')::uuid)::text, true);
INSERT INTO pg_temp.transporte(mensagem_id)
  SELECT (current_setting('r.conf11')::jsonb->>'mensagem_id')::uuid WHERE (current_setting('r.conf11')::jsonb->>'pode_enviar')::boolean;
RESET ROLE;
SELECT pg_temp.ok('conferência imediata por ID barra a cobrança perdoada',
  (current_setting('r.conf11')::jsonb->>'pode_enviar')::boolean = false AND current_setting('r.conf11')::jsonb->>'motivo' = 'perdoado',
  current_setting('r.conf11'));
SELECT pg_temp.ok('o transporte não enviou a cobrança perdoada', NOT EXISTS (SELECT 1 FROM pg_temp.transporte));
SELECT pg_temp.ok('a mensagem fica cancelada como perdoado, sem envio registrado',
  (SELECT status = 'cancelado' AND cancelado_motivo = 'perdoado' AND executed_at IS NULL FROM public.mensagem_automatica WHERE id = current_setting('r.m11')::uuid));
SELECT pg_temp.ok('o título perdoado e o registro de perdão ficam (histórico)',
  (SELECT status = 'forgiven' AND perdao_id IS NOT NULL AND amount = 100 FROM public.billing WHERE id = 'b1100000-0000-4000-8000-000000000011'));

-- Controle positivo: o lembrete passa na conferência, sai e é registrado; depois disso não libera reenvio.
SELECT pg_temp.login('aaaaaaaa-0000-4000-8000-000000000001'); SET LOCAL ROLE authenticated;
SELECT set_config('r.confl11', public.mensagem_automatica_conferir_para_envio(current_setting('r.l11')::uuid)::text, true);
INSERT INTO pg_temp.transporte(mensagem_id)
  SELECT (current_setting('r.confl11')::jsonb->>'mensagem_id')::uuid WHERE (current_setting('r.confl11')::jsonb->>'pode_enviar')::boolean;
SELECT public.mensagem_automatica_marcar_enviado(t.mensagem_id, 'Grupo fictício (teste)', 'envio-teste-l11') FROM pg_temp.transporte t;
SELECT set_config('r.confl11b', public.mensagem_automatica_conferir_para_envio(current_setting('r.l11')::uuid)::text, true);
RESET ROLE;
SELECT pg_temp.ok('lembrete válido passa na conferência e o envio é registrado',
  (current_setting('r.confl11')::jsonb->>'pode_enviar')::boolean
  AND (SELECT count(*) = 1 FROM pg_temp.transporte)
  AND (SELECT executed_at IS NOT NULL FROM public.mensagem_automatica WHERE id = current_setting('r.l11')::uuid),
  current_setting('r.confl11'));
SELECT pg_temp.ok('depois de enviada, a conferência não libera reenvio',
  (current_setting('r.confl11b')::jsonb->>'pode_enviar')::boolean = false AND current_setting('r.confl11b')::jsonb->>'motivo' = 'ja_enviada');

-- Segurança da conferência
SELECT pg_temp.login('a1000000-0000-4000-8000-000000000001'); SET LOCAL ROLE authenticated;
SELECT pg_temp.falha('cliente não usa a conferência de envio',
  format($$SELECT public.mensagem_automatica_conferir_para_envio(%L)$$, current_setting('r.m21')), 'CENTRAL_ADMIN_REQUIRED');
SELECT pg_temp.falha('autenticado não chama a conferência do agente',
  format($$SELECT public.mensagem_automatica_conferir_para_envio_por_agente('hermes-teste', %L)$$, current_setting('r.m21')), 'permission denied');
RESET ROLE;
SET LOCAL ROLE anon;
SELECT pg_temp.falha('anon não usa a conferência de envio',
  format($$SELECT public.mensagem_automatica_conferir_para_envio(%L)$$, current_setting('r.m21')), 'permission denied');
RESET ROLE;

-- ── Lote misto: perdoado, pago e em aberto na mesma mensagem ──
SELECT pg_temp.login('aaaaaaaa-0000-4000-8000-000000000001'); SET LOCAL ROLE authenticated;
SELECT public.financeiro_perdoar_titulo('cobranca', 'b4100000-0000-4000-8000-000000000041', 100, 'PERDOAR', 'Lote misto (teste)');
RESET ROLE;
UPDATE public.billing SET status = 'paid', paid_amount = 50, paid_date = '2020-11-20' WHERE id = 'b4200000-0000-4000-8000-000000000042';
SELECT pg_temp.ok('lote: perdoado + pago = pagou_e_perdoado', pg_temp.motivo(current_setting('r.m41')) = 'pagou_e_perdoado', pg_temp.motivo(current_setting('r.m41')));
SELECT pg_temp.ok('lote: perdoado + em aberto = perdoado_parte', pg_temp.motivo(current_setting('r.m42')) = 'perdoado_parte', pg_temp.motivo(current_setting('r.m42')));
SELECT pg_temp.ok('lote: só perdoado = perdoado (não "pagou")', pg_temp.motivo(current_setting('r.m43')) = 'perdoado', pg_temp.motivo(current_setting('r.m43')));
SELECT pg_temp.ok('lote sem perdão segue igual: só pago = pagou', pg_temp.motivo(current_setting('r.m44')) = 'pagou', pg_temp.motivo(current_setting('r.m44')));
SELECT pg_temp.ok('lote sem perdão segue igual: pago + aberto = pagou_parte', pg_temp.motivo(current_setting('r.m45')) = 'pagou_parte', pg_temp.motivo(current_setting('r.m45')));
SELECT app_private.mensagens_automaticas_conferir();
SELECT pg_temp.ok('a conferência cancela o lote misto com o motivo certo',
  (SELECT status = 'cancelado' AND cancelado_motivo = 'pagou_e_perdoado' FROM public.mensagem_automatica WHERE id = current_setting('r.m41')::uuid)
  AND (SELECT status = 'cancelado' AND cancelado_motivo = 'perdoado_parte' FROM public.mensagem_automatica WHERE id = current_setting('r.m42')::uuid));

UPDATE public.billing SET amount=81 WHERE id='b2100000-0000-4000-8000-000000000021';
SELECT pg_temp.ok('valor mudou depois da aprovação', pg_temp.motivo(current_setting('r.m21')) = 'titulo_alterado');
UPDATE public.billing SET amount=80 WHERE id='b2100000-0000-4000-8000-000000000021';
-- ── Pausa e inatividade depois da aprovação ──
UPDATE public.profiles SET cobranca_pausada = true WHERE id = 'a2000000-0000-4000-8000-000000000002';
SELECT pg_temp.ok('régua pausada depois da aprovação para a cobrança', pg_temp.motivo(current_setting('r.m21')) = 'cobranca_pausada', pg_temp.motivo(current_setting('r.m21')));
SELECT pg_temp.ok('pausa da cobrança não mexe no lembrete', pg_temp.motivo(current_setting('r.l21')) IS NULL);
UPDATE public.profiles SET plan_status = 'inactive' WHERE id = 'a3000000-0000-4000-8000-000000000003';
SELECT pg_temp.ok('cliente inativo depois da aprovação para a cobrança', pg_temp.motivo(current_setting('r.m31')) = 'cliente_inativo', pg_temp.motivo(current_setting('r.m31')));
SELECT pg_temp.ok('inatividade financeira preserva lembrete de aprovação', pg_temp.motivo(current_setting('r.l31')) IS NULL, pg_temp.motivo(current_setting('r.l31')));
SELECT app_private.mensagens_automaticas_conferir();
SELECT pg_temp.ok('a conferência cancela a pausada e a inativa e mantém o lembrete aprovado',
  (SELECT status = 'cancelado' AND cancelado_motivo = 'cobranca_pausada' FROM public.mensagem_automatica WHERE id = current_setting('r.m21')::uuid)
  AND (SELECT status = 'cancelado' AND cancelado_motivo = 'cliente_inativo' FROM public.mensagem_automatica WHERE id = current_setting('r.m31')::uuid)
  AND (SELECT status = 'aprovado' FROM public.mensagem_automatica WHERE id = current_setting('r.l21')::uuid));

-- ── CRM pelo plano: perdoado e baixado fora do atraso; pausa só tira o aviso ──
INSERT INTO public.client_extras(id, client_id, nome, categoria, cobranca, valor, inicio, dia_vencimento, status) VALUES
  ('e5000000-0000-4000-8000-000000000005', 'a5000000-0000-4000-8000-000000000005', 'CRM fictício', 'crm', 'mensal', 10, '2020-09-01', 10, 'ativo'),
  ('e6000000-0000-4000-8000-000000000006', 'a5000000-0000-4000-8000-000000000005', 'E-mail fictício', 'email', 'mensal', 39.90, '2020-09-01', 5, 'ativo');
INSERT INTO public.produto_contas(id, nome, client_id, extra_id, cobranca_por, estado, email_ativo) VALUES
  ('c5000000-0000-4000-8000-000000000005', 'Conta fictícia', 'a5000000-0000-4000-8000-000000000005', 'e5000000-0000-4000-8000-000000000005', 'plano', 'ativa', true);
INSERT INTO public.billing(id, client_id, type, amount, status, due_date, paid_date, paid_amount, extra_id, competencia, description) VALUES
  ('b5100000-0000-4000-8000-000000000051', 'a5000000-0000-4000-8000-000000000005', 'extra', 10, 'paid', '2020-10-10', '2020-10-10', 10, 'e5000000-0000-4000-8000-000000000005', '2020-10-01', 'CRM fictício · 10/2020'),
  ('b5500000-0000-4000-8000-000000000055', 'a5000000-0000-4000-8000-000000000005', 'extra', 10, 'partial', '2020-09-10', '2020-09-12', 5, 'e5000000-0000-4000-8000-000000000005', '2020-09-01', 'CRM fictício · 09/2020'),
  ('b5200000-0000-4000-8000-000000000052', 'a5000000-0000-4000-8000-000000000005', 'extra', 10, 'pending', '2020-11-10', NULL, NULL, 'e5000000-0000-4000-8000-000000000005', '2020-11-01', 'CRM fictício · 11/2020'),
  ('b5300000-0000-4000-8000-000000000053', 'a5000000-0000-4000-8000-000000000005', 'extra', 10, 'pending', '2099-01-10', NULL, NULL, 'e5000000-0000-4000-8000-000000000005', '2099-01-01', 'CRM fictício · 01/2099');
SELECT public.produto_crm_recalcular('c5000000-0000-4000-8000-000000000005');
SELECT pg_temp.ok('CRM: parcial (baixa) não conta; atraso desde o pendente mais antigo',
  (SELECT estado = 'atrasada' AND (atrasada_desde AT TIME ZONE 'America/Sao_Paulo')::date = '2020-11-10'
     FROM public.produto_contas WHERE id = 'c5000000-0000-4000-8000-000000000005'));
SELECT pg_temp.login('aaaaaaaa-0000-4000-8000-000000000001'); SET LOCAL ROLE authenticated;
SELECT public.financeiro_perdoar_titulo('cobranca', 'b5200000-0000-4000-8000-000000000052', 10, 'PERDOAR', 'CRM (teste)');
RESET ROLE;
SELECT public.produto_crm_recalcular('c5000000-0000-4000-8000-000000000005');
SELECT pg_temp.ok('CRM: perdoada sai do atraso e a linha fica como histórico',
  (SELECT estado = 'ativa' AND atrasada_desde IS NULL FROM public.produto_contas WHERE id = 'c5000000-0000-4000-8000-000000000005')
  AND (SELECT status = 'forgiven' AND perdao_id IS NOT NULL FROM public.billing WHERE id = 'b5200000-0000-4000-8000-000000000052'));
INSERT INTO public.billing(id, client_id, type, amount, status, due_date, extra_id, competencia, description) VALUES
  ('b5400000-0000-4000-8000-000000000054', 'a5000000-0000-4000-8000-000000000005', 'extra', 10, 'pending', '2020-12-10', 'e5000000-0000-4000-8000-000000000005', '2020-12-01', 'CRM fictício · 12/2020');
SELECT public.produto_crm_recalcular('c5000000-0000-4000-8000-000000000005');
SELECT pg_temp.ok('CRM: nova vencida em aberto volta a avisar',
  (SELECT estado = 'atrasada' AND (atrasada_desde AT TIME ZONE 'America/Sao_Paulo')::date = '2020-12-10' FROM public.produto_contas WHERE id = 'c5000000-0000-4000-8000-000000000005'));
UPDATE public.profiles SET cobranca_pausada = true WHERE id = 'a5000000-0000-4000-8000-000000000005';
SELECT pg_temp.ok('CRM: régua pausada tira o aviso do cliente ativo na hora (sem cortar acesso)',
  (SELECT estado = 'ativa' AND atrasada_desde IS NULL AND cobranca_por = 'plano' FROM public.produto_contas WHERE id = 'c5000000-0000-4000-8000-000000000005'));
UPDATE public.profiles SET cobranca_pausada = false WHERE id = 'a5000000-0000-4000-8000-000000000005';
SELECT pg_temp.ok('CRM: retomar a régua devolve o aviso',
  (SELECT estado = 'atrasada' AND (atrasada_desde AT TIME ZONE 'America/Sao_Paulo')::date = '2020-12-10' FROM public.produto_contas WHERE id = 'c5000000-0000-4000-8000-000000000005'));


UPDATE public.billing SET extra_id = NULL WHERE id IN ('b5100000-0000-4000-8000-000000000051','b5400000-0000-4000-8000-000000000054');
SELECT public.produto_crm_recalcular('c5000000-0000-4000-8000-000000000005');
SELECT pg_temp.ok('CRM: perdão preserva conta ativa sem baixa',
  (SELECT estado = 'ativa' AND atrasada_desde IS NULL FROM public.produto_contas WHERE id = 'c5000000-0000-4000-8000-000000000005'));
UPDATE public.produto_contas SET estado='suspensa' WHERE id='c5000000-0000-4000-8000-000000000005';
SELECT public.produto_crm_recalcular('c5000000-0000-4000-8000-000000000005');
SELECT pg_temp.ok('CRM: perdão sem baixa não reativa conta suspensa',
  (SELECT estado='suspensa' FROM public.produto_contas WHERE id='c5000000-0000-4000-8000-000000000005'));
UPDATE public.billing SET extra_id='e5000000-0000-4000-8000-000000000005' WHERE id IN ('b5100000-0000-4000-8000-000000000051','b5400000-0000-4000-8000-000000000054');
SELECT public.produto_crm_recalcular('c5000000-0000-4000-8000-000000000005');

-- ── Central do e-mail: perdoado e baixado fora; aviso respeita pausa e inatividade ──
INSERT INTO public.billing(id, client_id, type, amount, status, due_date, paid_date, paid_amount, extra_id, competencia, description) VALUES
  ('b6100000-0000-4000-8000-000000000061', 'a5000000-0000-4000-8000-000000000005', 'extra', 39.90, 'pending', '2020-11-05', NULL, NULL, 'e6000000-0000-4000-8000-000000000006', '2020-11-01', 'E-mail fictício · 11/2020'),
  ('b6200000-0000-4000-8000-000000000062', 'a5000000-0000-4000-8000-000000000005', 'extra', 39.90, 'pending', '2020-10-05', NULL, NULL, 'e6000000-0000-4000-8000-000000000006', '2020-10-01', 'E-mail fictício · 10/2020'),
  ('b6300000-0000-4000-8000-000000000063', 'a5000000-0000-4000-8000-000000000005', 'extra', 39.90, 'partial', '2020-09-05', '2020-09-06', 20, 'e6000000-0000-4000-8000-000000000006', '2020-09-01', 'E-mail fictício · 09/2020'),
  ('b6400000-0000-4000-8000-000000000064', 'a5000000-0000-4000-8000-000000000005', 'extra', 39.90, 'pending', '2099-02-05', NULL, NULL, 'e6000000-0000-4000-8000-000000000006', '2099-02-01', 'E-mail fictício · 02/2099');
SELECT pg_temp.login('aaaaaaaa-0000-4000-8000-000000000001'); SET LOCAL ROLE authenticated;
SELECT public.financeiro_perdoar_titulo('cobranca', 'b6200000-0000-4000-8000-000000000062', 39.90, 'PERDOAR', 'E-mail (teste)');
SELECT set_config('r.e1', (SELECT (x->'cobranca')::text FROM jsonb_array_elements(public.produto_email_central()) x
                            WHERE x->>'conta_id' = 'c5000000-0000-4000-8000-000000000005'), true);
RESET ROLE;
SELECT pg_temp.ok('e-mail: perdoada e parcial fora do atraso; próximo vencimento é o aberto mais antigo',
  (SELECT j->>'em_atraso' = '1' AND j->>'em_atraso_real' = '1' AND j->>'perdoadas' = '1'
          AND j->>'proximo_vencimento' = '2020-11-05' AND j->'aviso_suspenso' = 'null'::jsonb
     FROM (SELECT current_setting('r.e1')::jsonb AS j) s), current_setting('r.e1'));
UPDATE public.profiles SET cobranca_pausada = true WHERE id = 'a5000000-0000-4000-8000-000000000005';
SELECT pg_temp.login('aaaaaaaa-0000-4000-8000-000000000001'); SET LOCAL ROLE authenticated;
SELECT set_config('r.e2', (SELECT (x->'cobranca')::text FROM jsonb_array_elements(public.produto_email_central()) x
                            WHERE x->>'conta_id' = 'c5000000-0000-4000-8000-000000000005'), true);
RESET ROLE;
SELECT pg_temp.ok('e-mail: régua pausada zera o aviso e guarda o atraso real',
  (SELECT j->>'em_atraso' = '0' AND j->>'em_atraso_real' = '1' AND j->>'aviso_suspenso' = 'cobranca_pausada'
     FROM (SELECT current_setting('r.e2')::jsonb AS j) s), current_setting('r.e2'));
UPDATE public.profiles SET cobranca_pausada = false, plan_status = 'inactive' WHERE id = 'a5000000-0000-4000-8000-000000000005';
SELECT pg_temp.login('aaaaaaaa-0000-4000-8000-000000000001'); SET LOCAL ROLE authenticated;
SELECT set_config('r.e3', (SELECT (x->'cobranca')::text FROM jsonb_array_elements(public.produto_email_central()) x
                            WHERE x->>'conta_id' = 'c5000000-0000-4000-8000-000000000005'), true);
RESET ROLE;
SELECT pg_temp.ok('e-mail: cliente inativo não gera aviso de atraso',
  (SELECT j->>'em_atraso' = '0' AND j->>'em_atraso_real' = '1' AND j->>'aviso_suspenso' = 'cliente_inativo'
     FROM (SELECT current_setting('r.e3')::jsonb AS j) s), current_setting('r.e3'));
SELECT pg_temp.login('a1000000-0000-4000-8000-000000000001'); SET LOCAL ROLE authenticated;
SELECT pg_temp.falha('cliente não lê a central do e-mail', $$SELECT public.produto_email_central()$$, 'administração');
RESET ROLE;

-- ── Parcelas ficam fora deste acréscimo ──
SELECT pg_temp.ok('a régua continua só com cobranças (sem parcelas)',
  NOT EXISTS (SELECT 1 FROM public.mensagem_automatica m, jsonb_array_elements(m.itens) i WHERE i ? 'installment_id'));

SELECT n, teste, ok, detalhe FROM pg_temp.r ORDER BY n;
ROLLBACK;
