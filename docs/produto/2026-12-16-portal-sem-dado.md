# Portal do cliente: "sem dado" quando falha ou ausência (16/12/2026)

Lote `codex/sem-dado1612`, exclusivo do portal do cliente. Publicado na Cloudflare em 16 de dezembro às 12h59 BRT (b72d747). PR #229 em revisão.

## Regra

- Consulta que falhou sem dado anterior, valor nulo, vazio ou ilegível → a tela mostra **"sem dado"** (`SEM_DADO` de `src/lib/semDado.ts`).
- Indicador numérico que dependeria do dado ausente (barra, minigráfico, %, anel de progresso, situação do saldo) **some**, em vez de ser desenhado como zero.
- **Zero real continua zero**: saldo `0` segue "R$ 0,00 · Sem saldo"; progresso `0` segue "0%"; lista vazia de verdade segue "Nenhum…".
- Com dado válido o número é **exatamente** o de antes (testes comparam com cópias literais das funções antigas).
- Não muda contrato de API, gravação, status, cálculo financeiro com dados válidos nem a área de anúncios.

As regras puras estão em `src/lib/clientes/financeiroSemDado.ts` (sem React, sem rede).

## O que mudou

| Tela | Antes (falha/ausência) | Agora |
|---|---|---|
| Financeiro · Plano | `R$ NaN/mês`; leitura falhou → "Nenhum plano encontrado" | "sem dado" |
| Financeiro · Próximo pagamento | `R$ NaN` / falta calculada com 0 | "sem dado"; minigráfico some se alguma das últimas cobranças não tem valor |
| Financeiro · Saldo de anúncios | saldo `null` → "R$ 0,00 · Sem saldo" e barra vazia; leitura falhou → seção sumia | "sem dado", sem barra nem pílula; leitura falhou → seção com "sem dado" |
| Financeiro · "Nenhuma recarga pendente" | afirmado mesmo com a leitura das recargas falhando | só aparece quando a leitura deu certo |
| Financeiro · Projetos avulsos | total `null` → `R$ NaN`, "0% pago"; parcela paga sem valor → `NaN` | total/pago "sem dado"; %, barra e "restante" somem |
| Financeiro · linhas de pagamento/parcela | `R$ NaN`; parcial sem `paid_amount` → "R$ 0,00 de X" | "sem dado" |
| Financeiro · Pagamentos | leitura falhou → "Nenhum pagamento registrado." | "sem dado" |
| Financeiro · aviso de erro | não incluía a falha de projetos avulsos | inclui |
| Relatórios · minigráfico | ponto ausente desenhado como 0 (queda falsa) | minigráfico some se a série não está completa |
| Relatórios · números do cartão | `null` → "null"/erro no `toFixed` | "sem dado" |
| Início · Aprovações pendentes | falha → "0" e "Tudo em dia: nada esperando você" | "sem dado" / "Não foi possível conferir agora" |
| Início · Entregas liberadas, aba Entregas, entregas no mês por frente | falha → 0 / "Nenhuma entrega liberada ainda." | "sem dado" (sem contador na aba) |
| Início · Programados / No mês / No total | consulta engolia o erro (`[]`) → zeros | erro é lançado; métricas "sem dado" |
| Início · etapas por projeto | falha → "0/0 etapas" | "etapas: sem dado" |
| Início · média e anel de progresso | projeto sem `progress` contava 0% | fora da média; anel some e o texto diz "progresso: sem dado" |
| Início · Pagamento em atraso | cobrança vencida sem valor somava 0 | "Pagamento em atraso: sem dado" |
| Projeto · Progresso (cabeçalho e Informações) | `null` → "0%" e barra | "sem dado", sem barra |
| Projeto · aba Pagamentos (resumo) | plano não lido → "Nenhum plano…"; parcelas não lidas → "R$ 0,00 pago"; total nulo → `NaN` | "sem dado"; barras somem. Diálogos de edição do admin intactos |

`useClientDashboardData` ganhou o campo aditivo `semDado` (`pendentes`, `entregues`, `etapas`, `publicacoes`); `avgProgress` passou a `number | null` (sem consumidores fora do hook). O painel aceita mocks antigos sem `semDado`.

## Pontos restantes (auditados, fora deste lote)

1. `ConsultaCompetencias` (compartilhado admin/portal): não auditado a fundo para não mexer no admin; já não é exibido quando a leitura de cobranças/projetos falha.
2. `ClientLiveCampaigns` e `ReportDetail` (`Number(x) || 0` em gasto, impressões, alcance, cliques, CPM/CPC): área de anúncios, excluída por pedido.
3. `ClientJourneyUpdates` (Onde Estamos · Instagram): `row.reach || 0` na barra semanal e `Number(null)` (= 0) entrando na série do minigráfico.
4. `dashboardHelpers`: `clientProfile`, `clientPendingBilling` e `latestReport` ainda devolvem `null`/`[]` no erro. Não exibem número falso (o aviso de atraso/renovação apenas não aparece), mas uma falha some em silêncio.
5. `ClientFinanceiro.handleConfirmRecharge`: o texto do aviso à agência usa `Number(r.amount)`; ficou intocado para não mexer no caminho de gravação/notificação. Com valor ausente o texto sairia "R$ NaN".
6. Início · cartão "Onde estamos" no celular: com entregas não lidas diz "Estamos organizando o seu ciclo"; texto, não número.
7. `TabPayments` · dica "Pago parcial" usa `paid_amount || 0` (só aparece quando > 0, sem efeito visível).

## Complemento (lote métricas, 16/12): itens 1 a 3 tratados

- Onde Estamos · Instagram: semana sem alcance mostra "sem dado" e não desenha barra; minigráfico só com série completa.
- Campanhas ao vivo: investido/alcance da carteira "sem dado" quando um dia não trouxe gasto ou uma campanha não tem alcance; `adsLanguage` (compartilhado com o gestor) intacto.
- Relatório · detalhe: tabela por período e totais mostram "sem dado" para célula/coluna incompleta; cartão "Por métrica" sem total, tendência nem minigráfico com período ausente.
- `ConsultaCompetencias`: lançamento em aberto sem valor (ou parcela parcial sem o pago) aparece como "sem dado" e torna o total do quadro "sem dado". Com dados válidos, admin e portal idênticos.
- Regras puras em `src/lib/metricasSemDado.ts`; testes em `src/test/portal-metricas-sem-dado.test.tsx`.

## Testes

- `src/test/portal-sem-dado.test.ts`: regras puras, regressão contra as funções antigas, zero real e ausência.
- `src/test/portal-sem-dado-financeiro.behavior.test.tsx`: Financeiro (carteiras, cobranças, projetos avulsos, recargas, nada gravado).
- `src/test/portal-sem-dado-telas.behavior.test.tsx`: Relatórios, Início e aba Pagamentos do projeto.

Ambiente local com Node 26: o `localStorage` global do Node encobre o do jsdom e derruba testes antigos que chamam `localStorage.clear()` (falha anterior ao lote). A bateria direcionada passou com --no-experimental-webstorage. A suíte global foi interrompida com seis falhas ainda sem comparação de base.

## Preview e rollback

- Preview (cliente): Financeiro com e sem carteira de Ads, cobrança parcial, projeto avulso; Relatórios; Início no computador e no celular; abrir um projeto e a aba Pagamentos.
- Rollback: reverter o commit do lote. Sem schema, sem migration, sem Edge Function.

## Revisão local complementar

- Onde Estamos agora acusa falha em qualquer uma das sete consultas do retrato e permite nova tentativa. Se existir uma cópia anterior, avisa que a manteve.
- Sem série por período no relatório, preservar os totais e indicar ausência de evolução. Não gerar datas e valores por pesos.
- Campanhas com gasto incompleto não exibem custo unitário calculado sobre a parcela conhecida. A lista sem movimento continua oculta quando o gasto zero é válido.
- A revisão é de exibição. Não altera anúncios, cobrança, notificações nem as fontes que já tenham convertido ausência em zero antes de chegar ao portal. Os itens 4 a 6 acima ainda exigem revisão própria.

Na série de crescimento, o portal separa períodos sem a métrica de períodos com zero informado. O cálculo antigo continua disponível aos outros consumidores. No detalhamento, uma coluna pode aparecer depois da primeira linha. Uma série de zeros continua válida e a variação percentual sem base fica oculta.

Verificação local em 16/12 com 128 testes aprovados. Comando para Node 26

```sh
NODE_OPTIONS=--no-experimental-webstorage node_modules/.bin/vitest run portal- consulta-competencias ads-client-block ads-area --maxWorkers=2
```
