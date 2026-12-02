# Catálogo de Tools

Fonte de verdade: `tools/list` no endpoint configurado em
`ACELERIQ_MCP_URL`.
Com Bearer, o servidor devolve somente as tools permitidas para a credencial.
Este catálogo é um snapshot legível da superfície administrativa.

O catálogo abaixo descreve a superfície completa para admin. No endpoint
legado, manager, design, traffic e chaves sem escopo `admin` veem somente as
tools já protegidas por cliente: clientes, projetos, tarefas, calendário
editorial e as escritas operacionais correspondentes. As tools `memory_*`
também permanecem disponíveis por não usarem tabelas de cliente. As demais
ficam ocultas e falham fechadas até receberem o mesmo recorte por
`team_client_assignments`.

## Sem escopo (públicas)
| Tool | Descrição |
| --- | --- |
| `aceleriq_health` | Ping do servidor. |
| `aceleriq_capabilities` | Tools + escopos disponíveis para a chave. |

## `aceleriq:read`
| Tool | Uso |
| --- | --- |
| `aceleriq_search` | Busca textual em clientes/projetos/tarefas/relatórios/workspace. |
| `aceleriq_fetch` | Fetch pontual por `{ type, id }`. |
| `aceleriq_list_clients` | Lista de clientes reais. |
| `aceleriq_get_client_context` | Dossiê consolidado do cliente. |
| `aceleriq_list_projects` | Filtros por cliente/status. |
| `aceleriq_get_project` | Marcos + tarefas + arquivos + relatórios. |
| `aceleriq_list_tasks` | Filtros por projeto/cliente/status/assignee. |
| `aceleriq_list_editorial_calendar` | Calendário deduplicado por cliente, projeto, período, formato e status; inclui posts standalone, planos, contas e carrossel seguro. Opcionais: `approval_status` (aprovação do cliente no arquivo raiz) e `detalhe="enxuto"`. |
| `aceleriq_aprovacoes_recentes_por_post` | Posts que o cliente aprovou nas últimas N horas e que ainda esperam agenda (escopo `editorial:read`). Só leitura. |
| `aceleriq_simulacao_grade` | Próximos 12 posts de Mesa > Redes > Instagram > Simulação, com a cor de fundo medida na capa (escopo `editorial:read`). Só leitura. |
| `aceleriq_list_reports` | Metadados de relatórios. |
| `aceleriq_get_report` | Métricas, highlights, próximos passos. |
| `aceleriq_list_briefings` | Briefings existentes. |
| `aceleriq_get_briefing` | Respostas do cliente. |
| `aceleriq_list_workspace_nodes` | Nós do workspace (pastas/arquivos/vídeos). |
| `aceleriq_get_workspace_node` | Metadados de um nó. |
| `aceleriq_list_files` | Arquivos de entrega/aprovação. |

## `aceleriq:write`
| Tool | Regras rígidas |
| --- | --- |
| `aceleriq_create_task` | Allowlist de campos; `source='mcp'` forçado; idempotente. |
| `aceleriq_create_editorial_item` | Cria tarefa publicável com cliente, projeto, formato e data; prefixo de origem `mcp:editorial:`; nunca aprova, agenda ou publica. |
| `aceleriq_update_task` | Nunca troca `project_id`, `source`, `created_at`, propriedade. |
| `aceleriq_complete_task` | Recusa se já `done`. |
| `aceleriq_create_report_draft` | `status='draft'`; `client_id` derivado; sem publicação/envio. |

## `memory:read`
| Tool | Uso |
| --- | --- |
| `memory_get_context` | Pilha canônica (`AGENTS_MEMORY_BRIDGE` → `agent-context` → `MEMORY.md` → `now.md`). |
| `memory_search` | GitHub Code Search restrito ao repo. |
| `memory_fetch` | Leitura por path relativo (com bloqueio de traversal). |
| `memory_list_pending_proposals` | Lista o inbox `memory/inbox/chatgpt/`. |

## `memory:propose`
| Tool | Regras |
| --- | --- |
| `memory_propose_update` | Grava **somente** em `memory/inbox/chatgpt/`; nome de arquivo gerado; nunca sobrescreve; commit isolado. |

## Tools deliberadamente ausentes
`create_client`, `update_client`, `delete_task`, `delete_project`, billing,
wallet, pagamentos, usuários, permissões, e-mails, publicação, aprovação
automática, envio para cliente. Nenhuma dessas será exposta por MCP.

## Argumentos editoriais

- `aceleriq_list_editorial_calendar` exige `client_id`; aceita `project_id`,
  `date_from`, `date_to`, `format`, `status`, `production_status`,
  `publication_status`, `include_unscheduled`, `limit` e `offset`.
- `delivery_type` é alias temporário de `format` na listagem. Valores
  conflitantes são rejeitados.
- Opcionais da listagem (MCP 2.51; sem eles a resposta é a de sempre):
  `approval_status` (`pending`, `approved` ou `rejected`) filtra pela aprovação
  do cliente no arquivo raiz do post (`files.approval_status`), antes da
  paginação, e tira as tarefas ainda sem post. Raiz arquivada ou ausente não
  tem status e nunca conta como `pending`. `detalhe="enxuto"` devolve por item
  só `post_id`, `title`, `approval_status` e `publications` (`id`, `status`,
  `scheduled_at`, `published_at`), sem ler mídia, lâminas, conta nem tarefa.
- `aceleriq_aprovacoes_recentes_por_post` exige `client_id`; aceita `horas`
  (1 a 168, padrão 24), `project_id`, `incluir_registradas_pela_equipe`,
  `limit` (até 100, padrão 25) e `offset`. Entra o post ativo cujo arquivo raiz
  está aprovado pelo cliente e cuja última decisão na janela é `client_approved`;
  fica de fora quem tem publicação agendada, publicada, com falha ou só
  cancelada, e quem está na fila de agendamento. Ordem fixa: aprovação mais
  nova primeiro, depois `post_id`. A janela volta em UTC e em Brasília. Não
  devolve arquivo, anexo, link, legenda, feedback nem nota interna.
- `aceleriq_simulacao_grade` exige `client_id`; aceita `conta_id`, `marca_id`
  e `medir_cor`. Devolve `posicao`, `id`, `titulo`, `data`, `data_confirmada`,
  `formato` e `cor_de_fundo` (`#RRGGBB` medido nos pixels da capa, ou `null`
  com `cor_de_fundo_motivo`). Roda com a sessão de uma pessoa (OAuth, ou chave
  de dono admin ou gestor). Não mostra o que está só no navegador de quem
  mexeu (rascunho de datas, post tirado da simulação, arte do acervo) nem a
  grade já publicada. Sem imagem, link, caminho de arquivo ou token.
- `aceleriq_create_editorial_item` exige `client_id`, `project_id`, `title`,
  `format`, `due_date`, `idempotency_key` e ao menos `description` ou
  `context`.
- `aceleriq_list_tasks` usa `status` e `only_open`.
- Toda escrita idempotente usa `idempotency_key`.

A prévia local confirmou a cor da capa armazenada e a recusa de acesso a outro cliente. Para liberar essa leitura no MCP, publique a função `mesa-instagram` antes de `mcp-server`.
