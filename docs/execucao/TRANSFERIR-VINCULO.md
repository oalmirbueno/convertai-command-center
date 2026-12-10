# Transferir vínculo de execução entre operadores (MCP 2.58.0, proposta)

Estado: **proposta**. Nada aplicado, publicado nem implantado.

## Por que

O vínculo `78408586` estava `in_progress` com `fred`. Uma run documental terminou `done`, mas o vínculo não fechou, porque `operator_report_event` preserva o status quando `work_kind = documental`. Não havia rota segura para passar o vínculo a outro operador sem mexer no card do Kanban.

## Contrato da ferramenta `aceleriq_operator_transfer`

Escopo `aceleriq:write`. Fica fora das chaves restritas a cliente. Entrada fechada (`additionalProperties: false`):

| Campo | Obrigatório | Papel |
|---|---|---|
| `operator` | sim | Origem e assinatura: precisa ser o dono atual do vínculo. |
| `link_id` | sim | UUID de `operator_task_links.id`. |
| `to_operator` | sim | Slug do destino: precisa existir, estar ativo e ser diferente da origem. |
| `note` | não | Até 500 caracteres. Vira o `next_step` do vínculo e entra na auditoria. |

Autoria: a camada `autoria.ts` continua conferindo e, quando preciso, reescrevendo **somente** `operator`, que passa a ser o operador padrão da credencial. `to_operator` não passa pela autoria e nunca é trocado. Se `operator` for reescrito, ele deixa de ser o dono e o banco recusa com `not_owner`, ou seja, a falha é fechada.

## RPC `public.operator_transfer_task(_link_id, _from_operator_slug, _to_operator_slug, _actor, _note)`

Migration `supabase/migrations/20261210135028_operator_transfer_task.sql`.

1. `app_private.require_rpc_link_staff(_link_id)`: admin global, equipe só no cliente da tarefa do vínculo; o serviço MCP continua chamando. O ator vem de `rpc_audit_actor`.
2. Exige a flag `operators_layer` ligada.
3. Recusa origem igual ao destino (`mesmo_operador`), destino inexistente ou inativo (`operator_not_found` ou `operator_inactive`) e origem inexistente.
4. Pega `pg_advisory_xact_lock` pelo operador de destino e só então faz `SELECT ... FOR UPDATE` no vínculo, decidindo sobre a linha relida. O lock por destino serializa transferências de vínculos diferentes da mesma tarefa para o mesmo destino, que de outro modo passariam juntas pela checagem do item 9. O lock é solto no commit ou rollback e vale só entre chamadas desta função.
5. **Idempotência:** se o vínculo já está no destino, devolve `ja_estava_no_destino: true` sem escrever nada.
6. Exige que a origem seja o dono atual (`not_owner`).
7. Aceita só vínculo vivo: `queued`, `in_progress`, `review`, `awaiting_input` ou `blocked`. `done` e `parado` recusam com `link_not_live`.
8. Recusa se ainda há run `started`/`progress` no vínculo (`run_viva`). Pelo índice `operator_runs_uma_viva`, o primeiro `started` do destino colidiria com ela, e esta função não mexe em runs.
9. Recusa se o destino já tem outro vínculo vivo da mesma tarefa (`destino_ja_tem_vinculo`).
10. Atualiza o vínculo: `operator_id` passa ao destino, `status` vira `queued`, `agent_run_id`, `last_evidence` e `block_reason` ficam `null`, `approval_required` fica `false` e `next_step` recebe a nota ou "Transferido de X para Y: retome pelo diário."
11. Grava em `operator_audit_log`, que é imutável, o ator, o destino, a ação "vinculo transferido de X para Y: nota", o status anterior, a run_key anterior e a evidência anterior.

Não escreve em `tasks` (status, `assigned_to` e demais campos), `operator_runs`, `operator_deliveries`, `operator_participations`, `operator_approvals`, `project_memory`, editorial nem publicação. A resposta traz `card_status_intocado` e `responsavel_humano_intocado`, ambos lidos e não escritos, além de `runs_preservados` e `aprovacoes_pendentes_preservadas`.

Depois da transferência, o destino reporta com a própria `run_key`. `operator_report_event` encontra o vínculo por `(operator_id, kanban_task_id/painel_task_id)`, porque `agent_run_id` foi zerado. Os relatos da origem deixam de alcançar o vínculo.

## Preflight, aplicação e rollback

- **Preflight**, somente leitura: está no cabeçalho da migration e confere os guardas `require_rpc_link_staff` e `rpc_audit_actor`, o nome livre, o status `parado` no check e a trava da auditoria.
- **Aplicação:** pelo workflow forward-only, depois do merge, com backup confirmado e autorização explícita. Antes disso, a migration precisa ser registrada no manifesto: commitar e rodar `node scripts/registrar-migrations-no-manifesto.mjs`, depois ajustar `FORWARD`, `CLI_SPLIT` e a lista em `src/test/production-migration-view.test.ts`.
- **Rollback lógico:** `drop function if exists public.operator_transfer_task(uuid, text, text, text, text);`. Os vínculos já transferidos ficam como estão. Para desfazer uma transferência, transfira de volta antes do drop ou use a mão humana em `operator_human_action`. O rollback do MCP volta para 2.57.1, e a ferramenta some do catálogo sem tocar no banco.

## Testes

- `src/test/operator-transfer.test.ts` (vitest): a autoria troca só `operator`, `to_operator` não vira o operador padrão da credencial, o RPC não contém `update` em `public.tasks` e as duas saídas devolvem `card_status_intocado`.
- `supabase/functions/mcp-server/mcp_test.ts` (Deno): catálogo (248), escopo, schema fechado, guia e chave restrita.
- Smoke no Preview depois da aplicação: transferir um vínculo de teste vivo e conferir `tasks.status` e `assigned_to` antes e depois.
