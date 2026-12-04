# Baixa administrativa de entregas reprovadas no Estúdio (PR #174, revisão técnica)

**Situação em 04/12/2026: PR em rascunho. A produção continua pendente.** A migration não foi aplicada em nenhum banco de produção. O SQL foi validado só em PostgreSQL isolado, com 20 verificações, sobre uma base de testes sintética. Produção pendente. Nenhuma função foi publicada. A aplicação em produção e o deploy da alteração estrutural dependem de autorização explícita do Almir.

## Por que a revisão

O protótipo gravava o marcador em `estudio_trabalhos.direcao`. No PostgreSQL descartável, o gatilho `estudio_trabalhos_tocar` renovou `atualizado_em` ao gravar e ao desfazer. Com duas peças na mesma pauta, a Agenda passou a escolher a peça reprovada no lugar da substituta aprovada. Com duas peças no mesmo post, o gatilho de avisos também passou a apontar para a reprovada. Os testes usaram só dados sintéticos.

A revisão grava a baixa em uma tabela própria, por trabalho e rodada de entrega. Nenhuma coluna de `estudio_trabalhos` muda, inclusive `direcao` e `atualizado_em`, tanto ao arquivar quanto ao desfazer.

## Contrato

- **Tabela** `public.estudio_entrega_arquivos (trabalho_id, rodada)`: `client_id`, `arquivado_em`, `arquivado_por`, `motivo`, `desarquivado_em` e `desarquivado_por`. Desfazer não apaga a linha, só preenche `desarquivado_*`. Arquivar de novo na mesma rodada reaproveita a linha. A tabela não tem FK, de propósito, para não criar gatilhos de integridade nem pedir lock em `estudio_trabalhos` e `profiles`. A função confere trabalho e cliente sob lock.
- **Acesso:** RLS de leitura para a equipe (`is_staff`) com `can_access_client`. `authenticated` e `service_role` têm só `SELECT`. Não há política nem grant de escrita.
- **Escrita:** `public.estudio_arquivar_entrega_reprovada(p_trabalho_id, p_client_id, p_rodada, p_ator, p_desfazer, p_motivo)`. A função é `SECURITY DEFINER`, usa `search_path` vazio e só `service_role` executa. Ela trava a linha do trabalho com `SELECT ... FOR UPDATE`, que não dispara gatilhos. Confere cliente, `tipo = 'social'`, `origem = 'mesa'`, `entrega_status = 'reprovado'` e `entrega_rodada = p_rodada`. Depois grava apenas na tabela nova e confere `is_staff(p_ator)` como defesa em profundidade. Um trabalho de outro cliente recebe a resposta de inexistente.
- **Ação oficial:** `estudio-arte` `reprovado_arquivar { trabalho_id, client_id?, rodada?, desfazer?, motivo? }`. A guarda é a mesma das outras ações do Estúdio: `identificar` exige `is_staff`, e `garantirAcesso` exige `can_access_client` com o JWT de quem chama. A tela envia o cliente aberto e a rodada que viu. Uma chamada por id pode omitir a rodada e usa a rodada lida no momento, para entregas antigas fora da janela de 60 dias. Não há nova ferramenta MCP de escrita.
- **Recusas (409):** `nao_reprovado`, `rodada_mudou`, `cliente_diferente`, `anuncio`, `laboratorio` e `arquivo_da_arte_rapida`. Um trabalho inexistente ou de outro cliente recebe 404. Sem a migration, a resposta é 503 `baixa_indisponivel`.
- **Validade:** a baixa vale só na mesma rodada e enquanto a entrega estiver reprovada. Reabrir ou receber nova rejeição sobe a rodada. Reentregar ou aprovar muda o status. Nesses casos, a peça volta às listas sem reaplicar a baixa.
- **Idempotência e reversão:** repetir devolve `ja_estava: true` sem gravar. `desfazer: true` grava `desarquivado_em`.
- **Trilha:** `mcp_audit_log` registra `estudio_arquivar_reprovado` ou `estudio_desarquivar_reprovado` com client_id, trabalho_id, task_id, rodada e se houve mudança, incluindo recusas. A tabela guarda quem arquivou e quem desfez.
- **Legado:** `direcao.arte_rapida.arquivada_em`, gravado pelo `rapida_arquivar`, continua reconhecido na leitura em qualquer situação, mas a nova baixa nunca o grava. Para desfazer esse marcador, use a Arte Rápida. O botão Arquivar da faixa das pautas (agente-calendario) e o da Arte Rápida continuam iguais. As rotas de aprovar, publicar e apagar não mudaram.
- **Leitura única:** `_shared/arquivo-da-reprovacao.ts` (`estadoDoArquivo`, `marcadorDaRodada`) é usada pela tela, pelo MCP e pela `estudio-arte`. A ação de baixa fica em `estudio-arte/modulos/baixa-da-entrega.ts`, para manter o `_shared` dentro do limite de tamanho da suíte do MCP.

## Leitores

- **Tela do Estúdio:** `baixaDoEstudio.ts` lê em lotes as linhas ativas dos trabalhos carregados e junta a da rodada atual como `arquivo_da_entrega`. Isso vale para a lista do mês, o item avulso e a arte rápida aberta. Se a tabela não existir, a tela segue sem baixa. Qualquer outro erro sobe.
- **MCP `aceleriq_estudio_trabalhos`:** lê a view `estudio_trabalhos_com_baixa`, liberada só para `service_role`. Com `entrega_status=reprovado`, o filtro `arquivado_internamente = false` roda no banco antes do `range`, então a paginação e o cursor continuam corretos em clientes com muitas peças. Os itens listados trazem `arquivado_internamente`, `arquivado_em` e `arquivo_origem` (`baixa` ou `arte_rapida`), e o trabalho reprovado e baixado sai com `entrega_status: "arquivado"` e `entrega_status_historico: "reprovado"` (nada muda no banco; outros estados ficam como antes). Com `entrega_status=arquivado`, o filtro (entrega bruta `reprovado` e `arquivado_internamente = true`) roda no banco antes do `range`. Sem a view, durante deploy incremental, o MCP volta para `estudio_trabalhos` com aviso, o filtro de reprovadas tira apenas o legado e o de `arquivado` usa só o marcador legado (`not is null`), preservando o cursor.
- **Caixa "Precisa de você" (painel e MCP):** saem da ação o trabalho com baixa na rodada atual, com marcador legado da Arte Rápida ou com pauta realmente arquivada. A pauta que tem post vale pelo `editorial_posts.archived_at` do post do mesmo trabalho e cliente (um post ativo preserva o trabalho mesmo com a tarefa arquivada); sem post, vale `tasks.deleted_at`. A leitura é só leitura: nada é escrito na Agenda. Os arquivos e eventos desses trabalhos continuam associados ao Estúdio e não reaparecem como arquivo avulso. Rejeições ativas e o escopo por cliente continuam iguais. Se a leitura das baixas falhar por erro real, a fonte `rejeicoes` vai para `fontes_com_erro`, e a caixa avisa que pode estar incompleta.

## Casos concretos (Segundo Cérebro, consulta da Infra)

- **Casa:** a peça tem o marcador da Arte Rápida, e o post na Agenda ainda está planejado. Com a regra nova, sai da caixa pelo legado, sem gravar nada e sem que os arquivos dela virem avulsos.
- **Mirante:** as duas pautas já estão arquivadas (`tasks.deleted_at`), e o Estúdio ainda aparece pendente. Com a regra nova, as duas saem da caixa pela pauta arquivada. Para tirá-las também da lista de reprovadas do Estúdio e do MCP, falta aplicar a baixa por id depois da migration.
- Nenhum id real foi colocado na migration nem nos testes.

## Preflight (somente leitura, no banco alvo, antes de aplicar)

1. Confirme que não há objeto com o mesmo nome: `to_regclass('public.estudio_entrega_arquivos')`, `to_regclass('public.estudio_trabalhos_com_baixa')` e `to_regprocedure('public.estudio_arquivar_entrega_reprovada(uuid,uuid,integer,uuid,boolean,text)')`. Os três devem ser nulos.
2. Confirme as dependências: `public.is_staff(uuid)` e `public.can_access_client(uuid)` existem, e `estudio_trabalhos` tem as colunas `tipo`, `origem`, `entrega_status`, `entrega_rodada`, `direcao`, `client_id`, `task_id` e `post_id`.
3. Anote, como linha de base: `count(*)`, `max(atualizado_em)` e um checksum de `md5(string_agg(id::text || atualizado_em::text, ',' ORDER BY id))` de `estudio_trabalhos`, mais os mesmos dados de `tasks` e `editorial_posts` dos clientes de teste.
4. Confirme backup restaurável e o checklist privado, conforme o fluxo forward-only do workflow `Deploy Supabase Database`.

## Ordem de Preview (ambiente descartável)

1. Aplique a migration no banco descartável e repita o preflight 3. Os checksums devem ficar iguais.
2. Publique a `estudio-arte` no Preview. Em uma peça reprovada, arquive e desfaça. Repita o checksum de `estudio_trabalhos` depois de cada passo. Ele não pode mudar.
3. Com uma peça reprovada antiga e uma substituta aprovada na mesma pauta e no mesmo post, confirme que a Agenda e os avisos continuam na substituta ao arquivar e ao desfazer.
4. Faça as recusas: aprove em outra aba e confirme 409 `nao_reprovado`; reabra e confirme 409 `rodada_mudou`; use outro cliente e confirme 409 ou 404. Com um usuário cliente, chame a função pela API e confirme a recusa por falta de permissão para executar. Com um usuário cliente, leia a tabela e confirme zero linhas.
5. Publique o MCP no Preview. Em `aceleriq_estudio_trabalhos`, sem filtro, o item baixado deve trazer `arquivado_internamente: true`. Com `entrega_status=reprovado`, ele deve ficar fora e o cursor deve percorrer todas as páginas sem repetir item.
6. Publique o frontend no Preview. Confira o selo "reprovada, arquivada", o botão Desarquivar, o texto do legado da Arte Rápida e a caixa "Precisa de você" no painel e em `aceleriq_listar_precisa_de_voce`.
7. Confira que o Arquivar da faixa das pautas e o da Arte Rápida se comportam como antes.

Uma ordem diferente também é tolerada. Um frontend ou MCP publicado antes do banco segue sem baixa e com aviso. Uma `estudio-arte` antes do banco responde 503 `baixa_indisponivel`.

## Rollback lógico

- **Código:** reverter o frontend, o MCP e a `estudio-arte` não corrompe dados, porque nenhuma linha existente foi alterada. Os leitores antigos simplesmente ignoram a tabela nova.
- **Desligar a escrita sem perder a trilha:** `REVOKE EXECUTE ON FUNCTION public.estudio_arquivar_entrega_reprovada(uuid, uuid, integer, uuid, boolean, text) FROM service_role;`. A ação passa a responder erro de permissão.
- **Desfazer baixas:** chame a mesma ação com `desfazer: true`. Em lote e com autorização, use `UPDATE public.estudio_entrega_arquivos SET desarquivado_em = now(), desarquivado_por = <id da equipe> WHERE desarquivado_em IS NULL AND ...`. Isso não afeta outras tabelas.
- **Remover objetos (só com autorização):** `DROP VIEW public.estudio_trabalhos_com_baixa;` e `DROP FUNCTION public.estudio_arquivar_entrega_reprovada(uuid, uuid, integer, uuid, boolean, text);`. Exporte a tabela antes de qualquer `DROP TABLE`. O `DROP TABLE` não é necessário para o rollback.

## Testes

- `src/test/estudio-arquivar-reprovado.test.tsx`: ação, idempotência, rodada, escopo, peças com tarefa ou post compartilhados mantendo linhas e ordenação, leitura da tela e migration lida como texto.
- `src/test/esteira-precisa-de-voce.test.ts` e `src/test/mcp-precisa-de-voce.test.ts`: caixa do painel, caso Casa, pauta arquivada, rodada nova e paridade entre painel e MCP.
- `supabase/functions/mcp-server/painel_test.ts`: view, filtro antes do `range`, cursor em 250 peças e recuo sem a migration.
- `supabase/functions/mcp-server/modulos/precisa-de-voce-e-revisao_test.ts`: caixa do MCP com baixas, legado, pauta arquivada, escopo e erros.
- Não foi feito teste de produção. A função SQL ainda precisa de prova em banco descartável, nos passos 1 a 4 do Preview.
