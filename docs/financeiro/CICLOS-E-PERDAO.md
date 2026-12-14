# Financeiro: ciclos por serviço e perdão auditável

Lote de 14/12/2026, branch `codex/financeiro-ciclos`. Nada foi aplicado no banco remoto nem publicado.

## O que muda

### Regra única (`src/lib/financeiro/ciclosDoCliente.ts`)

- **Grupos no mesmo cliente:** mensalidade, adicionais e avulsos/parcelas, separados por serviço (plano,
  cada extra, cada projeto, avulsos soltos). A marca explícita precede o `type`: cobrança ligada a um extra
  único é avulso; ligada a mensal/comissão é adicional; sem marca, `renewal` é mensalidade, `extra` é
  adicional e o resto é avulso. Recarga de anúncio e freela ficam fora.
- **Marca do projeto:** `projects.brand` explícito precede a marca derivada de `project_type`, no filtro,
  nos cartões e nos rótulos.
- **Saldo líquido:** cobrança só deve em `pending` (a parcial já tem o saldo numa nova `pending`); parcela
  de projeto deve `amount - paid_amount` em `pending`/`partial`; perdoado não deve.
- **Virada do mês:** o título mantém competência e vencimento originais. Faixas: vencidos, este mês, próximo
  mês, depois e histórico.
- **Para ficar em dia:** soma só os vencidos. Não antecipa previsão, não repete o saldo da parcial e não
  renova avulso.
- **Previsão do próximo ciclo:** só serviço ativo (plano não pausado/encerrado/interno; extra mensal ativo,
  a partir do início e até o encerramento), só para o mês atual e o próximo, deduplicada por serviço e
  competência contra qualquer título existente (aberto, pago, parcial ou perdoado). Previsão não grava nada
  e não avisa ninguém.

### Telas

- **Ficha do cliente (admin), aba Plano e cobrança:** novo bloco "Cobranças por serviço"
  (`CiclosDoClienteAdmin`), com grupos, faixas, previsão, histórico filtrável (situação, grupo, serviço,
  competência) e perdão. O editor antigo (`CobrancasDoCliente`) continua abaixo; título perdoado fica sem
  edição e sem "Recebi".
- **Portal do cliente:** "Suas cobranças" com a mesma separação, sem dado interno (sem botão, autor ou
  motivo; perdoado aparece como "Dispensado"). Recargas cobradas ficam numa lista própria. "Próximo
  pagamento" usa o saldo líquido.
- **Visão geral do Financeiro (admin):** cartões e listas na mesma régua. Parcelas pelo saldo líquido;
  "Vencidos antes de <mês>" com lista própria somando no "Atrasado"; plano sem cobrança vira
  "Previsto sem cobrança" (fora de "A receber"); "Próximo mês" = lançado + previsto deduplicado.
- **Plano de pagamento do projeto (`TabPayments`):** "Falta" pelo saldo líquido; parcela perdoada sem
  edição; recriar o plano agora confere o erro da exclusão (antes duplicava as parcelas).

### Perdão (`supabase/migrations/20261214181400_financeiro_ciclos_e_perdao.sql`)

- `public.financeiro_perdoar_titulo(_origem, _titulo_id, _saldo_confirmado, _confirmacao, _motivo, _chave)`:
  `SECURITY DEFINER`, só admin autenticado (`has_role` no servidor), palavra `PERDOAR`, saldo confirmado
  igual ao atual (centavos), trava da linha (`FOR UPDATE`), trava por título e por chave
  (`pg_advisory_xact_lock`), índice único de perdão ativo por título e de chave.
- Cobrança `pending` vira `forgiven`. Parcela sem recebido vira `forgiven`; parcela com recebido continua
  `partial` (o recebido segue no caixa) e ganha `perdao_id`.
- Não marca pago, não grava `paid_date`/`paid_amount`, não cria entrada de caixa, não envia aviso. Sai da
  régua (que lê `pending`), da renovação e dos atrasados. `overdue_since` só é limpo se não sobrar vencida.
- Auditoria: `financeiro_perdoes` (append-only, leitura só admin, sem FK para sobreviver ao cliente
  apagado) e `payment_audit_log` (`action = 'forgiven'`).
- Proteção de gravação direta: gatilho em `billing` e `payment_installments` recusa criar/forjar perdão
  fora da RPC, mantém o título perdoado como estava (só a descrição acompanha o nome do serviço) e recusa
  apagá-lo diretamente. Apagar o cliente inteiro (cascata) continua possível; o registro fica.

## Preflight

A migration aborta antes de mudar qualquer coisa se faltar `billing`, `payment_installments`,
`project_payments`, `payment_audit_log`, `profiles`, `has_role` ou `auth.uid`, ou se o status `forgiven`
já estiver em uso sem a tabela de perdões. Antes de aplicar, conferir também (leitura):

```sql
SELECT count(*) FROM public.billing WHERE status = 'forgiven';           -- esperado 0
SELECT count(*) FROM public.payment_installments WHERE status = 'forgiven'; -- esperado 0
SELECT to_regclass('public.financeiro_perdoes');                          -- esperado NULL
```

Aplicar só pelo workflow forward-only, com backup restaurável e aprovação explícita (ver contexto canônico).

## Rollback lógico

- **Front:** reverter o commit. O front novo funciona antes da migration (lê com `*`; o perdão avisa que
  depende da atualização do banco) e o antigo funciona depois dela (as colunas novas são opcionais).
- **Parar novos perdões:**
  `REVOKE EXECUTE ON FUNCTION public.financeiro_perdoar_titulo(text, uuid, numeric, text, text, text) FROM authenticated;`
- **Desfazer um perdão:** `SELECT app_private.financeiro_desfazer_perdao('<id>', '<motivo>', '<admin>');`
  O título volta ao status anterior e o registro fica com `desfeito_em/por/motivo`. Não exposto a
  `authenticated`.
- **Remover o schema:** só com autorização explícita e sem perdão ativo (desfazer todos antes): remover os
  gatilhos `billing_protege_perdao`, `payment_installments_protege_perdao`, as colunas `perdao_id`, a RPC e
  a tabela. Não faz parte deste lote.

## Testes

- Vitest (dados fictícios): `src/test/financeiro-ciclos-do-cliente.test.ts`,
  `src/test/financeiro-perdao.test.ts`, `src/test/financeiro-ciclos-tela.behavior.test.tsx`,
  `src/test/financeiro-cartoes-e-listas.test.ts`.
- SQL em PGlite (dados fictícios, transação revertida):
  `PGLITE_DIR=../ensaio1412 node supabase/testes/financeiro_perdao_runner.mjs`
  Cobre segurança (anon, cliente, gestor, sem login), confirmação, duplicação/idempotência, parcial,
  parcelas, caixa inalterado, renovação não disparada, gravação direta, isolamento, append-only, rollback
  lógico e cascata do cliente apagado.

## Checklist de Preview

1. Ficha de um cliente híbrido de teste: grupos e serviços corretos; vencidos com competência original.
2. Perdoar um título de teste: palavra, marcação, saldo; o título sai de vencidos e do cartão Atrasado.
3. Portal do mesmo cliente (visualização): "Dispensado", sem autor/motivo, sem botão.
4. Visão geral, mês atual: soma da lista "Vencidos antes" + atrasados do mês = cartão Atrasado.
5. Filtro de marca com projeto de `brand` explícito diferente do tipo: cartão e lista concordam.

## Lacunas conhecidas

- Os módulos do MCP/API (`supabase/functions/...`) ainda leem parcela `partial` sem olhar `perdao_id`;
  cobrança perdoada já sai deles porque não é `pending`.
- `CreateProjectModal` ainda recria o plano apagando parcelas (inclusive pagas) quando o projeto é editado;
  a cascata apaga também a parcela perdoada (o registro do perdão fica). Comportamento antigo, fora do lote.
- O executor externo antigo não consegue revalidar uma cobrança já retirada. O rascunho retém as cobranças na origem e preserva os lembretes de aprovação. Não habilitar a saída de cobrança pelo WhatsApp até integrar e testar a conferência por ID no último ponto de envio.

## Revisão dos avisos

- O verificador diário exige plano ativo sem pausa, um único título de renovação elegível no mês e a data exata do perfil. Usa o saldo e preserva a chave anterior por cliente, vencimento e marco. Uma divergência de data impede o aviso. Projetos só são pausados quando ativos, após nova leitura.
- O e-mail de cobrança recebe identificação do título, titular, vencimento e saldo. Na última etapa, cada tentativa compara os quatro campos e o endereço atual. Erro temporário mantém o fluxo de tentativas. Mensagem antiga sem vínculo ou inválida vai para a fila de falhas. Os demais e-mails seguem o fluxo original.
- O CFO mantém valores já recebidos e saldos pendentes no relatório, mesmo durante pausa. Só sugere cobrança a partir de perfis ativos sem pausa. CRM e central de e-mail separam perdão e baixa. Na ausência de pagamento, o perdão preserva uma conta de plano ativo já liberada e não ativa uma conta suspensa.
- A função de conferência por ID não é uma reserva exclusiva de transporte. Exigir coordenação e prevenção de duplicação no executor. Há um intervalo residual entre a última consulta e o aceite externo.
- [Plano das duas migrações e reversão](PLANO-223.md).

## Ciclo ativo e retomada

A segunda migração, `20261214181500_financeiro_ciclo_ativo.sql`, depende da primeira e das funções de extras e renovação da base. Conferir definições antes da aplicação. Só o estado `active` permite novos ciclos automáticos. A retomada marca a data local no servidor e preserva títulos anteriores. O botão de reativação deixa de lançar uma baixa presumida. Previsões são somente leitura. A primeira data do adicional é seu início. O gerador cobre o mês corrente e a janela de dez dias para o próximo, sem recompor meses passados. A função `meus_adicionais_ciclo_v1` só expõe campos de exibição do titular autenticado. Antes do SQL, a previsão do portal fica limitada ao plano.

Na prévia isolada, conferir também transição de pausa para ativo, saldo anterior, nenhum pagamento automático, data de corte e acesso com dois titulares. Antes de liberar o perdão, revisar consumidores externos e fila de lembretes. Para reversão, suspender a execução do gerador, restaurar as definições verificadas de renovação e extras, desativar o gatilho de retomada e revogar a função de leitura. Manter colunas, histórico e proteção de perdões. Não retornar a leitores que desconsideram perdões ativos.

O histórico remoto contém uma versão anterior ausente da base Git deste lote. Outras duas versões armazenam o SQL inteiro em um elemento, com hash integral igual ao arquivo e representação diferente da divisão da CLI. Reconciliar em revisão separada antes de qualquer aplicação. Não alterar o histórico para passar no controle.
