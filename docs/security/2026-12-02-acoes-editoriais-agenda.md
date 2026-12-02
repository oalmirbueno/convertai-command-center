# Ações da Agenda pelo MCP: arquivar, restaurar e reabrir cancelada (02/12/2026)

Lote em revisão. **Nada aplicado, nada publicado.** A migration `20261202190000` não foi aplicada em nenhum banco e não está registrada como aplicada em nenhum ledger. O MCP 2.51.0 não foi publicado.

## O que entra

| Tool | O que faz | O que nunca faz |
| --- | --- | --- |
| `aceleriq_arquivar_post` | Post sem publicação, ou com todas canceladas, vai para `production_status = 'archived'` com `archived_at`. Some da Agenda e da Simulação. | Não cancela publicação. Publicação planejada, agendada, publicada ou com falha é recusa sem mudança. |
| `aceleriq_restaurar_post_arquivado` | Desfaz só o arquivamento feito pela tool acima e devolve o estado de produção anterior. | Não restaura arquivamento da Agenda (`archive_editorial_post`) nem de outro caminho. |
| `aceleriq_reabrir_publicacao_cancelada` | Publicação cancelada de conteúdo ainda aprovado volta a `planned`, sem data e com o selo de aprovação desligado. | Não agenda. A data vem de uma pessoa na Agenda. |

Nenhuma das três agenda, publica, manda aviso, apaga, muda tarefa ou altera arquivo e legenda.

## Permissões (todas já existentes)

- Escopo MCP `editorial:write` e o cliente dentro do escopo de dados da credencial (`dataScopeAllowsClient`), conferido no handler antes de qualquer escrita.
- Identidade: só a conexão OAuth da própria pessoa. Chave de API não age nestas três tools, nem com a sessão do dono da chave. A RPC roda com `auth.uid()` de quem está conectado.
- No banco: `public.editorial_can_publish_client` (admin, ou gestor atribuído ao cliente).
- Trava `public.editorial_lock_task_sync()` no início das três RPCs.
- `confirmar = true`, `motivo` (10 a 500 caracteres), versão esperada e `idempotency_key` (padrão `umaVez`). O banco também reconhece a repetição pelo `p_mutation_id` do arquivar e do restaurar.

## A) Guarda do post arquivado

`editorial_posts_guard` segue recusando com `archived editorial posts are immutable`. A migration troca só essa linha, na definição que estiver no banco, e para sem mudar nada se o trecho não existir exatamente uma vez.

A recusa só não acontece quando `editorial_post_restore_is_authorized` devolve verdadeiro, e isso exige tudo ao mesmo tempo:

1. Transição exata: sai de `archived`, `archived_at` volta a nulo, o destino é `draft`, `production` ou `ready`, e nenhuma outra coluna muda (comparação de todas as colunas, menos `production_status`, `archived_at`, `version` e `updated_at`).
2. Pessoa autenticada (`auth.uid()` não nulo) com `editorial_can_publish_client` no cliente do post, conferido dentro da guarda.
3. Um único evento `post_restored` do mesmo post, com `actor_id` igual à pessoa, `archived_version` igual à versão arquivada e `version` igual à seguinte.
4. Esse evento aponta para um `post_archived` com `reversible = true`, origem `arquivar_post_editorial_reversivel`, a mesma versão arquivada e `from_status` igual ao destino.
5. O evento foi gravado nesta transação: `created_at` igual ao início da transação e `xmin` ainda em andamento (`txid_status`). Uma linha visível e não confirmada só pode ser da própria transação.

Sem `set_config`, sem troca de papel e sem escrita direta: `editorial_posts` e `editorial_events` continuam só com `SELECT` para `authenticated` e `service_role`, então o evento só nasce dentro de função do banco.

O restaurar ainda recusa quando: as publicações, o arquivo principal, a tarefa ou a impressão digital da aprovação não batem com a evidência; já existe revisão mais nova do post; a arte foi para outro conteúdo ativo; a tarefa ligada já tem outro conteúdo ativo ou mudaria de etapa.

## B) Reabrir cancelada de conteúdo aprovado

Estado do repositório: desde `20261111143000`, a transição `reopen` aceita mídia publicável além de arquivo editável, zera a data, deixa o selo desligado e mantém o motivo. Ela também refaz a impressão digital sem conferir a anterior. Por isso a tool não chama a transição direto.

`reabrir_publicacao_cancelada_sem_data` confere antes, na mesma transação e com as mesmas travas: publicação cancelada nas duas versões esperadas, post pronto e não arquivado, impressão digital gravada igual à atual, mídia do plano igual ao arquivo principal e publicável, e legenda do plano igual à do post. Só então chama `transition_editorial_publication_unlocked(..., 'reopen', ...)`, que confere projeto e conta ativa e ligada. No fim exige `planned`, sem data e sem selo; qualquer outra coisa desfaz tudo.

Consequências assumidas:

- O selo desligado impede `aceleriq_reagendar_publicacao` e o robô "agenda sozinha" de agendar o plano. A pessoa abre o post na Agenda, escolhe a data e salva.
- `first_comment` e `alt_text` voltam como estavam no plano cancelado.
- Plano com legenda própria, diferente da legenda do post, é recusado. É uma escolha conservadora que a revisão pode afrouxar.
- `aceleriq_criar_publicacao_de_aprovado` e `aceleriq_reagendar_publicacao` não mudaram: continuam recusando cancelada.

## C) Cancelar plano com aprovação pendente ou reprovada: recusa mantida

A guarda que recusa é a da transição `cancel`, quando o plano está no selo (`included_in_approval_snapshot`) e o arquivo não é editável nem publicável:

```
cannot cancel a plan while its approval is in progress; create a revision
```

Ela não foi tocada. Motivos:

- **Aprovação pendente.** A impressão digital da aprovação inclui a lista de publicações não canceladas. Cancelar no meio exige regravar essa impressão digital com uma decisão aberta. A decisão do cliente (`decide_file_approval`) confere a versão do arquivo, não a impressão digital: quem abriu a tela com o plano aprovaria um conjunto diferente do que viu, e o registro da agência ficaria com uma impressão digital e o do cliente com outra. Não há como amarrar isso atomicamente sem mudar o fluxo de decisão.
- **Reprovada.** Não há decisão aberta, mas o cancelamento teria que copiar o ramo `cancel` para fora da transição canônica ou abrir a guarda geral. O fluxo da casa já resolve.

Caminho humano na Agenda:

1. Pendente com o cliente: "Retirar da aprovação" (`withdraw_file_client_approval`). O arquivo volta a rascunho interno e o cancelamento normal passa.
2. Reprovada: pedir a nova versão. A revisão nasce com o plano, e o save do post anterior cancela os planos antigos (`removed_from_plan`).
3. Qualquer um dos dois: arquivar o post pela Agenda (`archive_editorial_post`), que cancela os planos `planned` e `failed`.
4. Ou esperar a decisão: depois de aprovada, o cancelamento normal passa.

## Verificação que falta (não foi executada neste lote)

Nenhum comando foi rodado: o ambiente em que a proposta foi escrita não tinha shell. Rodar antes de abrir o PR:

```bash
node scripts/registrar-migrations-no-manifesto.mjs   # depois do commit da migration
npm test -- --run
npm run typecheck
npm run build
npm --prefix integrations/lovable-mcp-compat run verify
npm --prefix integrations/lovable-mcp-compat run generate
git diff --check
deno test --allow-all supabase/functions/mcp-server/modulos/acoes-editoriais_test.ts
deno test --allow-all supabase/functions/mcp-server/mcp_test.ts
supabase test db   # banco local descartável, nunca o de produção
```

## Checklist de Preview

- [ ] Banco de Preview com a migration: a conferência do fim do arquivo SQL devolve tudo `true`.
- [ ] Arquivar pela Agenda (botão atual) continua funcionando e continua irreversível.
- [ ] `aceleriq_arquivar_post` em post com publicação planejada: recusa, e o post e a publicação ficam como estavam.
- [ ] Arquivar e restaurar um post com tarefa: a tarefa não muda de etapa nas duas pontas.
- [ ] Post restaurado volta a aparecer na Agenda e na Simulação; o histórico mostra "Conteúdo arquivado" e "Conteúdo restaurado".
- [ ] Reabrir uma cancelada aprovada: planejada, sem data; 30 minutos depois continua sem data (o robô não agendou).
- [ ] Com chave de API de dono admin: as três tools respondem `exige_oauth`.

## Reversão

- MCP: voltar para a 2.50.0 pelo workflow do MCP. Não reverte o banco.
- Banco (lógico, sem apagar histórico): reaplicar `editorial_posts_guard` de `20260909100000_admin_apaga_sem_briga.sql` e `REVOKE EXECUTE` das três RPCs novas. Posts arquivados por elas continuam arquivados e válidos; eventos `post_restored` ficam no histórico.
