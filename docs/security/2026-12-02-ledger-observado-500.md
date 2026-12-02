# Ledger observado em 02/12/2026: 500 entradas, nada pendente

Nota curta do lote que destrava a release sem migration do PR #183. Nenhum SQL foi executado, reparado ou reescrito; só o snapshot do projeto `jjjtkowvxemvituvywvf` mudou.

## O que mudou

- `supabase/deployment-baselines/jjjtkowvxemvituvywvf.json` passa a registrar as 500 entradas lidas do catálogo (somente leitura): as 484 revisadas em 25/11 seguem idênticas e as 16 aplicadas depois entram no fim, com versão, nome e hash exatamente como observados.
- `pending_migrations` fica vazio. O preflight continua exato: pronto só com as 500 linhas idênticas; linha a menos, a mais, renomeada ou com hash diferente é drift.
- Escopo inalterado (`ledger_stability_only`): o snapshot detecta drift de metadados e não comprova o conteúdo do SQL histórico.

Das 16 novas, 12 têm arquivo local com a mesma versão. As três `acq_n8n_ig_*` (`20261130161709`, `20261130161931`, `20261130162404`) não têm arquivo nesta árvore, e `grupos_para_agentes` está no banco como `20261202130411`, enquanto o arquivo local é `20261202100000` (mesmo padrão de `20261119224325` e `20261120090000`). É registro do observado, não decisão deste lote.

## Corte e Meta: fora deste lote

Estas três migrations não estão aplicadas no banco e não fazem parte do PR #183:

- `20261125202100_mcp_project_grants.sql`
- `20261125202200_mcp_project_video_upload.sql`
- `20261125211700_meta_conexao_token_da_conta.sql`

Os arquivos e o manifesto global (`migration-manifest.sha256`, `production-migration-baseline.json`) ficam intactos. Elas saem apenas da lista de pendentes deste projeto, porque o banco já tem versões mais novas aplicadas e o workflow é forward-only: preencher um buraco exigiria `--include-all` ou `migration repair`, ambos proibidos. Não foram marcadas como executadas.

Para irem ao banco, precisam de versões incrementais novas (timestamp posterior a `20261202130411`), revisadas e autorizadas em lote próprio, compatíveis com o replay local/CI em que os arquivos antigos continuam rodando. Até lá, o passo "aplicar `20261125202100` e `20261125202200`" de [`2026-11-23-mcp-project-video-upload.md`](2026-11-23-mcp-project-video-upload.md) fica suspenso e o diagnóstico da Meta segue respondendo `nao_verificado` para o token por conta.

## Conferência e rollback

```bash
npm test -- --run src/test/project-migration-ledger.test.ts src/test/project-migration-view.test.ts
node scripts/prepare-project-migration-ledger.mjs --project-ref jjjtkowvxemvituvywvf --list-versions | wc -l   # 500
```

Rollback lógico: reverter este commit. Não há alteração de banco a desfazer.
