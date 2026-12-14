-- Executar SOMENTE em PostgreSQL isolado (PGlite) com o recorte do runner + migrations aplicadas.
-- Tudo é fictício e fica dentro de uma transação revertida; não aponta projeto nem envia nada.
BEGIN;
CREATE TEMP TABLE r(n serial, teste text, ok boolean, detalhe text);
GRANT ALL ON r TO PUBLIC; GRANT ALL ON SEQUENCE r_n_seq TO PUBLIC;
CREATE FUNCTION pg_temp.ok(_teste text, _ok boolean, _detalhe text DEFAULT NULL) RETURNS void LANGUAGE sql AS
$$ INSERT INTO pg_temp.r(teste, ok, detalhe) VALUES (_teste, COALESCE(_ok, false), _detalhe) $$;
CREATE FUNCTION pg_temp.falha(_teste text, _sql text, _trecho text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN EXECUTE _sql; PERFORM pg_temp.ok(_teste, false, 'passou sem erro');
EXCEPTION WHEN OTHERS THEN PERFORM pg_temp.ok(_teste, position(lower(_trecho) IN lower(SQLERRM)) > 0, SQLERRM); END $$;
CREATE FUNCTION pg_temp.login(_id text, _role text DEFAULT 'authenticated') RETURNS void LANGUAGE sql AS
$$ SELECT set_config('request.jwt.claims', jsonb_build_object('sub', _id, 'role', _role)::text, true)::text IS NOT NULL $$;
-- Recebido no caixa (mesma regra das telas): parcial e pago pelo paid_amount.
CREATE FUNCTION pg_temp.caixa() RETURNS numeric LANGUAGE sql AS $$
  SELECT COALESCE((SELECT sum(CASE WHEN status = 'paid' THEN COALESCE(NULLIF(paid_amount, 0), amount) ELSE paid_amount END)
                     FROM public.billing WHERE status IN ('paid', 'partial') AND type <> 'ads_recharge'), 0)
       + COALESCE((SELECT sum(CASE WHEN status = 'paid' THEN amount ELSE paid_amount END)
                     FROM public.payment_installments WHERE status IN ('paid', 'partial')), 0) $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO PUBLIC;

-- Pessoas fictícias
INSERT INTO public.user_roles(user_id, role) VALUES
  ('aaaaaaaa-0000-4000-8000-000000000001', 'admin'),
  ('c1c1c1c1-0000-4000-8000-000000000001', 'client'),
  ('c2c2c2c2-0000-4000-8000-000000000002', 'client'),
  ('bbbbbbbb-0000-4000-8000-000000000009', 'manager');
INSERT INTO public.profiles(id, plan_status, plan_renewal_date, plan_value, plan_name, overdue_since, client_type) VALUES
  ('c1c1c1c1-0000-4000-8000-000000000001', 'active', '2020-11-10', 100, 'Plano Teste', '2020-11-11', 'hybrid'),
  ('c2c2c2c2-0000-4000-8000-000000000002', 'active', '2099-01-10', 80, 'Plano Outro', NULL, 'recurring'),
  ('c3c3c3c3-0000-4000-8000-000000000003', 'inactive', NULL, NULL, NULL, NULL, 'one_off');

-- Cobranças do cliente 1: renovação vencida, parcial original + saldo, paga, recarga, mês corrente/futura.
INSERT INTO public.billing(id, client_id, type, amount, status, due_date, paid_date, paid_amount, description) VALUES
  ('b0000000-0000-4000-8000-000000000001', 'c1c1c1c1-0000-4000-8000-000000000001', 'renewal', 100, 'pending', '2020-11-10', NULL, NULL, 'Renovação · Plano Teste'),
  ('b0000000-0000-4000-8000-000000000002', 'c1c1c1c1-0000-4000-8000-000000000001', 'one_off', 300, 'partial', '2020-11-15', '2020-11-16', 100, 'Site (parcial: R$ 100,00 de R$ 300,00)'),
  ('b0000000-0000-4000-8000-000000000003', 'c1c1c1c1-0000-4000-8000-000000000001', 'one_off', 200, 'pending', '2020-11-15', NULL, NULL, 'Saldo restante: R$ 200,00'),
  ('b0000000-0000-4000-8000-000000000004', 'c1c1c1c1-0000-4000-8000-000000000001', 'renewal', 150, 'paid', '2020-10-10', '2020-10-10', 150, 'Renovação · Plano Teste'),
  ('b0000000-0000-4000-8000-000000000005', 'c1c1c1c1-0000-4000-8000-000000000001', 'ads_recharge', 50, 'pending', '2020-11-01', NULL, NULL, 'Recarga'),
  ('b0000000-0000-4000-8000-000000000006', 'c1c1c1c1-0000-4000-8000-000000000001', 'extra', 120, 'pending', '2099-12-20', NULL, NULL, 'Suporte · 12/2099'),
  ('b0000000-0000-4000-8000-000000000007', 'c2c2c2c2-0000-4000-8000-000000000002', 'renewal', 80, 'pending', '2020-11-10', NULL, NULL, 'Renovação · Plano Outro'),
  ('b0000000-0000-4000-8000-000000000008', 'c3c3c3c3-0000-4000-8000-000000000003', 'one_off', 60, 'pending', '2020-09-01', NULL, NULL, 'Avulso antigo');
INSERT INTO public.project_payments(id, project_id, client_id, total_value, entry_amount, installments_count) VALUES
  ('d0000000-0000-4000-8000-000000000001', NULL, 'c1c1c1c1-0000-4000-8000-000000000001', 1200, 500, 2);
INSERT INTO public.payment_installments(id, payment_id, installment_number, amount, due_date, status, paid_amount, paid_date, description) VALUES
  ('e0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', 0, 500, '2020-10-05', 'pending', 0, NULL, 'Entrada'),
  ('e0000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000001', 1, 400, '2020-11-05', 'partial', 150, '2020-11-06', 'Parcela 1/2'),
  ('e0000000-0000-4000-8000-000000000003', 'd0000000-0000-4000-8000-000000000001', 2, 300, '2099-01-05', 'pending', 0, NULL, 'Parcela 2/2');

SELECT set_config('r.caixa_antes', pg_temp.caixa()::text, true);
SELECT set_config('r.renov_antes', (SELECT count(*) FROM public.billing WHERE type = 'renewal')::text, true);

-- ── Segurança: só admin autenticado ──
SELECT pg_temp.login(NULL); SET LOCAL ROLE authenticated;
SELECT pg_temp.falha('sem login não perdoa',
  $$SELECT public.financeiro_perdoar_titulo('cobranca','b0000000-0000-4000-8000-000000000001',100,'PERDOAR')$$, 'PERDAO_EXIGE_LOGIN');
RESET ROLE;
SET LOCAL ROLE anon;
SELECT pg_temp.falha('anon não executa a RPC',
  $$SELECT public.financeiro_perdoar_titulo('cobranca','b0000000-0000-4000-8000-000000000001',100,'PERDOAR')$$, 'permission denied');
RESET ROLE;
SELECT pg_temp.login('c1c1c1c1-0000-4000-8000-000000000001'); SET LOCAL ROLE authenticated;
SELECT pg_temp.falha('cliente não perdoa a própria cobrança',
  $$SELECT public.financeiro_perdoar_titulo('cobranca','b0000000-0000-4000-8000-000000000001',100,'PERDOAR')$$, 'PERDAO_SO_ADMIN');
UPDATE public.billing SET status = 'forgiven' WHERE id = 'b0000000-0000-4000-8000-000000000001';
SELECT pg_temp.ok('cliente não alterou nada pela RLS',
  (SELECT status = 'pending' FROM public.billing WHERE id = 'b0000000-0000-4000-8000-000000000001'));
RESET ROLE;
SELECT pg_temp.login('bbbbbbbb-0000-4000-8000-000000000009'); SET LOCAL ROLE authenticated;
SELECT pg_temp.falha('gestor (não admin) não perdoa',
  $$SELECT public.financeiro_perdoar_titulo('cobranca','b0000000-0000-4000-8000-000000000001',100,'PERDOAR')$$, 'PERDAO_SO_ADMIN');
RESET ROLE;

-- ── Confirmação explícita de título e saldo ──
SELECT pg_temp.login('aaaaaaaa-0000-4000-8000-000000000001'); SET LOCAL ROLE authenticated;
SELECT pg_temp.falha('sem a palavra de confirmação não perdoa',
  $$SELECT public.financeiro_perdoar_titulo('cobranca','b0000000-0000-4000-8000-000000000001',100,'sim')$$, 'CONFIRMACAO_OBRIGATORIA');
SELECT pg_temp.falha('saldo confirmado diferente do atual não perdoa',
  $$SELECT public.financeiro_perdoar_titulo('cobranca','b0000000-0000-4000-8000-000000000001',90,'PERDOAR')$$, 'SALDO_MUDOU');
SELECT pg_temp.falha('saldo zero não é confirmação',
  $$SELECT public.financeiro_perdoar_titulo('cobranca','b0000000-0000-4000-8000-000000000001',0,'PERDOAR')$$, 'SALDO_CONFIRMADO_OBRIGATORIO');
SELECT pg_temp.falha('origem inválida',
  $$SELECT public.financeiro_perdoar_titulo('outra','b0000000-0000-4000-8000-000000000001',100,'PERDOAR')$$, 'ORIGEM_INVALIDA');
SELECT pg_temp.falha('título inexistente',
  $$SELECT public.financeiro_perdoar_titulo('cobranca','b0000000-0000-4000-8000-0000000000ff',100,'PERDOAR')$$, 'TITULO_NAO_ENCONTRADO');
SELECT pg_temp.falha('parcial original não tem saldo (o saldo mora na nova linha)',
  $$SELECT public.financeiro_perdoar_titulo('cobranca','b0000000-0000-4000-8000-000000000002',200,'PERDOAR')$$, 'TITULO_SEM_SALDO');
SELECT pg_temp.falha('cobrança paga não se perdoa',
  $$SELECT public.financeiro_perdoar_titulo('cobranca','b0000000-0000-4000-8000-000000000004',150,'PERDOAR')$$, 'TITULO_SEM_SALDO');
SELECT pg_temp.falha('recarga de anúncio fica fora do perdão',
  $$SELECT public.financeiro_perdoar_titulo('cobranca','b0000000-0000-4000-8000-000000000005',50,'PERDOAR')$$, 'TITULO_FORA_DO_PERDAO');

-- ── Perdão da renovação vencida ──
SELECT set_config('r.p1', public.financeiro_perdoar_titulo('cobranca','b0000000-0000-4000-8000-000000000001',100,'PERDOAR','Acordo comercial (teste)')->>'id', true);
RESET ROLE;
SELECT pg_temp.ok('renovação perdoada vira forgiven com perdao_id',
  (SELECT status = 'forgiven' AND perdao_id::text = current_setting('r.p1') FROM public.billing WHERE id = 'b0000000-0000-4000-8000-000000000001'));
SELECT pg_temp.ok('perdão não marca pago (sem paid_date nem paid_amount)',
  (SELECT paid_date IS NULL AND paid_amount IS NULL FROM public.billing WHERE id = 'b0000000-0000-4000-8000-000000000001'));
SELECT pg_temp.ok('perdão preserva valor, vencimento e descrição originais',
  (SELECT amount = 100 AND due_date = '2020-11-10' AND description = 'Renovação · Plano Teste' FROM public.billing WHERE id = 'b0000000-0000-4000-8000-000000000001'));
SELECT pg_temp.ok('registro guarda autor, data, saldo e competência',
  (SELECT perdoado_por = 'aaaaaaaa-0000-4000-8000-000000000001' AND perdoado_em IS NOT NULL AND saldo_perdoado = 100
          AND competencia = '2020-11-01' AND vencimento = '2020-11-10' AND status_anterior = 'pending'
          AND client_id = 'c1c1c1c1-0000-4000-8000-000000000001' AND motivo = 'Acordo comercial (teste)'
     FROM public.financeiro_perdoes WHERE id::text = current_setting('r.p1')));
SELECT pg_temp.ok('auditoria registra o perdão com o autor',
  EXISTS (SELECT 1 FROM public.payment_audit_log WHERE entity_id = 'b0000000-0000-4000-8000-000000000001' AND action = 'forgiven'
          AND performed_by = 'aaaaaaaa-0000-4000-8000-000000000001' AND old_status = 'pending' AND new_status = 'forgiven' AND old_amount = 100));
SELECT pg_temp.ok('perdoar renovação não cria a próxima mensalidade nem avança o ciclo',
  (SELECT count(*) FROM public.billing WHERE type = 'renewal')::text = current_setting('r.renov_antes')
  AND (SELECT plan_renewal_date = '2020-11-10' FROM public.profiles WHERE id = 'c1c1c1c1-0000-4000-8000-000000000001'));
SELECT pg_temp.ok('atraso do cliente continua enquanto sobra outra cobrança vencida',
  (SELECT overdue_since = '2020-11-11' FROM public.profiles WHERE id = 'c1c1c1c1-0000-4000-8000-000000000001'));
SELECT pg_temp.ok('régua (pending vencida) não vê mais a cobrança perdoada',
  NOT EXISTS (SELECT 1 FROM public.billing WHERE id = 'b0000000-0000-4000-8000-000000000001' AND status = 'pending'));

-- ── Duplicação e idempotência ──
SELECT pg_temp.login('aaaaaaaa-0000-4000-8000-000000000001'); SET LOCAL ROLE authenticated;
SELECT pg_temp.falha('perdoar de novo o mesmo título é recusado',
  $$SELECT public.financeiro_perdoar_titulo('cobranca','b0000000-0000-4000-8000-000000000001',100,'PERDOAR')$$, 'TITULO_JA_PERDOADO');
SELECT set_config('r.p3', public.financeiro_perdoar_titulo('cobranca','b0000000-0000-4000-8000-000000000003',200,'PERDOAR',NULL,'pedido-teste-0003')->>'id', true);
SELECT pg_temp.ok('mesma chave devolve o mesmo perdão (repetido)',
  (SELECT x->>'id' = current_setting('r.p3') AND (x->>'repetido')::boolean
     FROM (SELECT public.financeiro_perdoar_titulo('cobranca','b0000000-0000-4000-8000-000000000003',200,'PERDOAR',NULL,'pedido-teste-0003') AS x) s));
SELECT pg_temp.falha('mesma chave em outro título é recusada',
  $$SELECT public.financeiro_perdoar_titulo('cobranca','b0000000-0000-4000-8000-000000000006',120,'PERDOAR',NULL,'pedido-teste-0003')$$, 'CHAVE_JA_USADA');
RESET ROLE;
SELECT pg_temp.ok('um perdão ativo por título',
  (SELECT count(*) = 1 FROM public.financeiro_perdoes WHERE titulo_id = 'b0000000-0000-4000-8000-000000000003'));
SELECT pg_temp.ok('saldo da parcial perdoado; a parcial original e o recebido de 100 ficam',
  (SELECT status = 'partial' AND paid_amount = 100 AND perdao_id IS NULL FROM public.billing WHERE id = 'b0000000-0000-4000-8000-000000000002'));
SELECT pg_temp.ok('sem vencida em aberto, o atraso do cliente é limpo',
  (SELECT overdue_since IS NULL FROM public.profiles WHERE id = 'c1c1c1c1-0000-4000-8000-000000000001'));

-- ── Parcelas: pendente e parcial ──
SELECT pg_temp.login('aaaaaaaa-0000-4000-8000-000000000001'); SET LOCAL ROLE authenticated;
SELECT pg_temp.falha('parcela parcial exige o saldo líquido (400 - 150)',
  $$SELECT public.financeiro_perdoar_titulo('parcela','e0000000-0000-4000-8000-000000000002',400,'PERDOAR')$$, 'SALDO_MUDOU');
SELECT set_config('r.pi2', public.financeiro_perdoar_titulo('parcela','e0000000-0000-4000-8000-000000000002',250,'PERDOAR')->>'id', true);
SELECT set_config('r.pi1', public.financeiro_perdoar_titulo('parcela','e0000000-0000-4000-8000-000000000001',500,'PERDOAR')->>'id', true);
RESET ROLE;
SELECT pg_temp.ok('parcela parcial perdoada mantém partial e o recebido de 150',
  (SELECT status = 'partial' AND paid_amount = 150 AND paid_date = '2020-11-06' AND perdao_id::text = current_setting('r.pi2')
     FROM public.payment_installments WHERE id = 'e0000000-0000-4000-8000-000000000002'));
SELECT pg_temp.ok('registro da parcela guarda o recebido anterior',
  (SELECT recebido_antes = 150 AND saldo_perdoado = 250 AND valor_do_titulo = 400 FROM public.financeiro_perdoes WHERE id::text = current_setting('r.pi2')));
SELECT pg_temp.ok('parcela pendente perdoada vira forgiven sem recebido',
  (SELECT status = 'forgiven' AND COALESCE(paid_amount, 0) = 0 AND paid_date IS NULL FROM public.payment_installments WHERE id = 'e0000000-0000-4000-8000-000000000001'));
SELECT pg_temp.ok('perdão não altera o caixa (recebido antes = depois)',
  pg_temp.caixa()::text = current_setting('r.caixa_antes'), pg_temp.caixa()::text || ' vs ' || current_setting('r.caixa_antes'));
SELECT pg_temp.ok('saldo em aberto líquido depois dos perdões (só a futura 300 + extra 120 + recarga)',
  (SELECT COALESCE(sum(amount - COALESCE(paid_amount, 0)), 0) FROM public.billing WHERE client_id = 'c1c1c1c1-0000-4000-8000-000000000001' AND status = 'pending' AND perdao_id IS NULL AND type <> 'ads_recharge') = 120
  AND (SELECT COALESCE(sum(amount - COALESCE(paid_amount, 0)), 0) FROM public.payment_installments WHERE status IN ('pending', 'partial') AND perdao_id IS NULL) = 300);

-- ── Gravação direta protegida ──
SELECT pg_temp.login('aaaaaaaa-0000-4000-8000-000000000001'); SET LOCAL ROLE authenticated;
SELECT pg_temp.falha('admin não grava forgiven direto (só pela RPC)',
  $$UPDATE public.billing SET status='forgiven' WHERE id='b0000000-0000-4000-8000-000000000006'$$, 'PERDAO_SO_PELO_SERVIDOR');
SELECT pg_temp.falha('admin não liga perdao_id direto',
  format($$UPDATE public.billing SET perdao_id=%L WHERE id='b0000000-0000-4000-8000-000000000006'$$, current_setting('r.p1')), 'PERDAO_SO_PELO_SERVIDOR');
SELECT pg_temp.falha('não nasce cobrança já perdoada',
  $$INSERT INTO public.billing(client_id,type,amount,status,due_date) VALUES ('c1c1c1c1-0000-4000-8000-000000000001','one_off',10,'forgiven','2020-01-01')$$, 'PERDAO_SO_PELO_SERVIDOR');
SELECT pg_temp.falha('não desfaz perdão tirando o perdao_id',
  $$UPDATE public.payment_installments SET perdao_id=NULL WHERE id='e0000000-0000-4000-8000-000000000002'$$, 'PERDAO_SO_PELO_SERVIDOR');
UPDATE public.billing SET status = 'pending', paid_amount = 100, paid_date = '2020-12-01' WHERE id = 'b0000000-0000-4000-8000-000000000001';
SELECT pg_temp.ok('título perdoado não volta a pendente nem vira pago por update direto',
  (SELECT status = 'forgiven' AND paid_amount IS NULL AND paid_date IS NULL FROM public.billing WHERE id = 'b0000000-0000-4000-8000-000000000001'));
SELECT pg_temp.falha('título perdoado não se apaga direto',
  $$DELETE FROM public.billing WHERE id='b0000000-0000-4000-8000-000000000001'$$, 'TITULO_PERDOADO_E_HISTORICO');
SELECT pg_temp.falha('parcela perdoada não se apaga ao recriar o plano',
  $$DELETE FROM public.payment_installments WHERE payment_id='d0000000-0000-4000-8000-000000000001'$$, 'TITULO_PERDOADO_E_HISTORICO');
SELECT pg_temp.falha('autenticado não altera o registro de perdão',
  format($$UPDATE public.financeiro_perdoes SET saldo_perdoado=1 WHERE id=%L$$, current_setting('r.p1')), 'permission denied');
SELECT pg_temp.falha('autenticado não chama o rollback interno',
  format($$SELECT app_private.financeiro_desfazer_perdao(%L,'x')$$, current_setting('r.p1')), 'permission denied');
RESET ROLE;
SELECT pg_temp.falha('nem o dono do banco altera o registro de perdão',
  format($$UPDATE public.financeiro_perdoes SET saldo_perdoado=1 WHERE id=%L$$, current_setting('r.p1')), 'PERDAO_E_HISTORICO');
SELECT pg_temp.falha('nem o dono do banco apaga o registro de perdão',
  format($$DELETE FROM public.financeiro_perdoes WHERE id=%L$$, current_setting('r.p1')), 'PERDAO_E_HISTORICO');

-- ── Isolamento entre clientes e nada interno para o cliente ──
SELECT pg_temp.login('c1c1c1c1-0000-4000-8000-000000000001'); SET LOCAL ROLE authenticated;
SELECT pg_temp.ok('cliente não lê o registro interno de perdão', (SELECT count(*) = 0 FROM public.financeiro_perdoes));
SELECT pg_temp.ok('cliente vê a própria cobrança dispensada', (SELECT status = 'forgiven' FROM public.billing WHERE id = 'b0000000-0000-4000-8000-000000000001'));
SELECT pg_temp.ok('cliente não vê cobrança de outro cliente', NOT EXISTS (SELECT 1 FROM public.billing WHERE client_id = 'c2c2c2c2-0000-4000-8000-000000000002'));
RESET ROLE;
SELECT pg_temp.login('c2c2c2c2-0000-4000-8000-000000000002'); SET LOCAL ROLE authenticated;
SELECT pg_temp.ok('outro cliente não vê as cobranças nem as parcelas do primeiro',
  NOT EXISTS (SELECT 1 FROM public.billing WHERE client_id = 'c1c1c1c1-0000-4000-8000-000000000001')
  AND NOT EXISTS (SELECT 1 FROM public.payment_installments));
RESET ROLE;
SELECT pg_temp.ok('a cobrança do outro cliente segue intacta',
  (SELECT status = 'pending' AND perdao_id IS NULL FROM public.billing WHERE id = 'b0000000-0000-4000-8000-000000000007'));
SELECT pg_temp.login('aaaaaaaa-0000-4000-8000-000000000001'); SET LOCAL ROLE authenticated;
SELECT pg_temp.ok('admin lê o registro de perdão', (SELECT count(*) = 4 FROM public.financeiro_perdoes));
RESET ROLE;

-- ── Edição em lote não muda o perdoado ──
SELECT pg_temp.login('aaaaaaaa-0000-4000-8000-000000000001'); SET LOCAL ROLE authenticated;
UPDATE public.billing SET amount = 999, description = 'Renovação · Plano Novo' WHERE client_id = 'c1c1c1c1-0000-4000-8000-000000000001' AND type IN ('renewal', 'extra') AND status <> 'paid';
RESET ROLE;
SELECT pg_temp.ok('lote mudou o aberto e manteve o perdoado (só a descrição acompanha)',
  (SELECT amount = 999 FROM public.billing WHERE id = 'b0000000-0000-4000-8000-000000000006')
  AND (SELECT amount = 100 AND status = 'forgiven' AND description = 'Renovação · Plano Novo' FROM public.billing WHERE id = 'b0000000-0000-4000-8000-000000000001'));

-- ── Rollback lógico de um perdão ──
SELECT app_private.financeiro_desfazer_perdao(current_setting('r.p1')::uuid, 'Lançado no cliente errado (teste)', 'aaaaaaaa-0000-4000-8000-000000000001');
SELECT pg_temp.ok('desfazer volta o título ao status anterior',
  (SELECT status = 'pending' AND perdao_id IS NULL AND amount = 100 FROM public.billing WHERE id = 'b0000000-0000-4000-8000-000000000001'));
SELECT pg_temp.ok('desfazer preserva o registro e marca autor/data',
  (SELECT desfeito_em IS NOT NULL AND desfeito_por = 'aaaaaaaa-0000-4000-8000-000000000001' AND saldo_perdoado = 100 FROM public.financeiro_perdoes WHERE id::text = current_setting('r.p1')));
SELECT pg_temp.falha('desfazer duas vezes é recusado',
  format($$SELECT app_private.financeiro_desfazer_perdao(%L,'de novo')$$, current_setting('r.p1')), 'PERDAO_JA_DESFEITO');
SELECT pg_temp.login('aaaaaaaa-0000-4000-8000-000000000001'); SET LOCAL ROLE authenticated;
SELECT pg_temp.ok('depois de desfeito, pode ser perdoado de novo',
  (public.financeiro_perdoar_titulo('cobranca','b0000000-0000-4000-8000-000000000001',100,'PERDOAR')->>'id') IS NOT NULL);
RESET ROLE;

-- ── Apagar o cliente inteiro continua possível; o histórico do perdão fica ──
SELECT pg_temp.login('aaaaaaaa-0000-4000-8000-000000000001'); SET LOCAL ROLE authenticated;
SELECT set_config('r.p8', public.financeiro_perdoar_titulo('cobranca','b0000000-0000-4000-8000-000000000008',60,'PERDOAR')->>'id', true);
RESET ROLE;
DELETE FROM public.profiles WHERE id = 'c3c3c3c3-0000-4000-8000-000000000003';
SELECT pg_temp.ok('cascata do cliente apagado leva a cobrança perdoada',
  NOT EXISTS (SELECT 1 FROM public.billing WHERE id = 'b0000000-0000-4000-8000-000000000008'));
SELECT pg_temp.ok('registro do perdão sobrevive ao cliente apagado',
  EXISTS (SELECT 1 FROM public.financeiro_perdoes WHERE id::text = current_setting('r.p8')));

SELECT n, teste, ok, detalhe FROM pg_temp.r ORDER BY n;
ROLLBACK;
