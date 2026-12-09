# Grupos de projetos no Laboratório e nos Funis (INF-26)

> **Atualização 08/12/2026 (DDL aprovado pelo Almir):** os grupos saíram do projeto de sistema e moram em tabelas próprias,
> migration `supabase/migrations/20261208193628_lab_grupos.sql`: `lab_grupos` (grupos), `lab_grupo_itens` (item → grupo, cascade ao apagar o grupo)
> e `lab_grupo_sementes` (produto do seed → rascunho; some se o projeto for excluído). RLS: a equipe lê (is_staff), só admin grava (has_role admin),
> então a trava "só admin altera" agora é do banco. O painel grava por REST, linha a linha (`diferencaDoRegistro` em `repositorio.ts`).
> O projeto `[sistema]` nunca chegou a ser criado no banco; o código dele saiu (o filtro `ehProjetoDeSistema` ficou só como proteção).
> O texto abaixo é o registro da fase sem DDL.


Pedido do Almir (08/12/2026, via Embala): organizar as listas em grupos para os projetos não ficarem misturados.
Branch `infra/lab-grupos` (a partir da main com o Lab canvas, PR #209). Só preview: sem DDL aplicada, sem publicar função, sem merge.

## O que existe

- **Criar, renomear, apagar o grupo** (os projetos vão para "Sem grupo"; nenhum projeto é apagado), **mover** um projeto (menu "Mover para…" no cartão e arrastando o cartão para o bloco do grupo), **filtrar** por grupo (fichas com a contagem), **recolher e expandir** (por grupo ou "Recolher todos"; lembrado neste navegador).
- **Só admin altera.** Os outros veem os grupos, a contagem, filtram e recolhem; não aparece botão de alterar nem o cartão arrasta.
- **Onde aparece:** aba **Projetos** do Laboratório (lista clássica de cartões, agora agrupada) e nova aba **Funis** (só os mapas de funil, formato `lab-canvas-v1`). Os dois usam os **mesmos grupos**: um projeto está em um grupo só, em qualquer das duas listas.
- **Grupos sugeridos** (botão "Criar grupos sugeridos", só admin, só quando faltam; nada é gravado sozinho): Caixa, Produtos próprios, Aceleriq de Bolso, GATUM, Modelos.
- **Montar funil a partir do seed:** em cada grupo da aba Funis, o botão abre uma janela com os produtos do seed previstos para o grupo (e "Outros produtos do seed"). "Montar rascunho" cria **um** mapa rascunho (`Rascunho · <produto>`) no grupo, com o modelo que o jeito de vender sugere e a oferta e o preço do seed como estão. Não existe ação em massa; um clique, um mapa. Quem já foi montado vira "Abrir rascunho".
- **Início:** arquivados ficam de fora por padrão ("Projetos recentes"); o filtro **Arquivados** lista e **Desarquivar** devolve o projeto. O projeto de sistema dos grupos nunca aparece.
- **MCP (código, não publicado):** `aceleriq_lab_canvas_mapas` lista só os ativos; parâmetro opcional `incluir_arquivados: true` traz todos. A versão do MCP não foi mexida (2.57.0): o ajuste entra na próxima publicação.

## Onde o grupo fica guardado (sem DDL)

Um projeto "de sistema" em `lab_projetos`: nome `[sistema] Grupos do Laboratório e dos Funis (não apagar)`, `status = 'arquivado'` (não aparece em nenhuma lista), `client_id = null`, com um nó `funil` de id `grupos_do_lab` e
`canvas.nos[0].dados = { formato: "lab-grupos-v1", registro: { formato, grupos: [{id, nome, cor, ordem}], atribuicoes: { <projeto_id>: <grupo_id> }, sementes: { <produto_id_do_seed>: <projeto_id> } } }`.

- Leitura: direto por REST (a RLS deixa a equipe ler `lab_projetos`).
- Escrita: pela função `laboratorio` já publicada (`projeto_criar`, `projeto_arquivar`, `projeto_salvar` com `versao_esperada`). Dois admins ao mesmo tempo: conflito de versão (409) relê e reaplica a mesma mudança (até 3 vezes).
- A chave de cada item é o id do projeto, ou `produto:<id>` para um cartão do seed (a tela `/funis` do PR #206, congelado, pode usar o mesmo registro).
- Apagar um projeto não limpa a atribuição dele, mas ela é ignorada (grupo ou projeto que não existe mais não conta).

### Avaliação: `lab_projetos.config.grupo`

Cabe no CHECK (só valida `auto_ate_usd`), mas **não serve sozinho, e não dá para gravar sem mexer em função**:
1. A única escrita do `config` é a função `laboratorio` (`projeto_salvar`/`projeto_config`), que hoje só grava `auto_ate_usd` e **recusa** `config` sem um `auto_ate_usd` válido (400). Gravar `config.grupo` exige mudar e publicar a função (fora do combinado). A RLS dá só SELECT para a equipe.
2. `projetos_listar` não devolve `config`: a lista precisaria de outra leitura por REST (dá para fazer) ou mudar a função.
3. `config.grupo` só diz "este projeto está no grupo X". **Não guarda o grupo em si** (nome, cor, ordem, grupo vazio, renomear): renomear viraria N escritas e grupo vazio não existiria. Também não cobre os cartões do seed, que não têm projeto.
Conclusão: o registro único em `lab_projetos` de sistema atende o pedido hoje. `config.grupo` fica como espelho opcional para depois (junto com a mudança na função).

### Limite conhecido: "só admin altera" é regra da tela
A função `laboratorio` deixa qualquer pessoa da equipe com acesso gravar um projeto, então a trava de admin está na tela. Para travar no servidor, a proposta é uma tabela própria com escrita só por admin: `supabase/migrations/20261208193628_lab_grupos.sql` (aplicada em 08/12/2026 com o OK do Almir).

## Quais produtos do seed vão para qual grupo

Seed: `src/features/funis-vendas/seed/ofertas-icps.json` (20 produtos, cada um com `slug_painel`; idêntico a `/workspace/comercial-aceleriq/ofertas-icps/ofertas-icps.json`). O caminho `/cursor/stores/bot/funis/ofertas-icps.json` não existe nesta box. Código: `GRUPO_DO_PRODUTO` em `src/features/grupos-de-projetos/sugeridos.ts`.

| Grupo | Produtos (slug_painel) |
|---|---|
| **Caixa** (10) | SiteBolt (`sitebolt`), Sites cinematográficos premium (`sites-premium`), Tráfego pago (`trafego`), Social media (`social`), Google Meu Negócio (`gmn`), Sistemas web (`sistemas`), Aplicativos (`apps`), Automação com IA sob medida (`automacao`), Agentes de IA, Expediente (`expediente`), Vídeo com IA (`video`) |
| **Produtos próprios** (8) | Aceleriq OS (`os`), Já Limpo (`jalimpo`), Atrai (`atrai`), Cliente de Volta (`cdv`), CRM Aceleriq (`crm`), E-mail profissional (`email`), E-mail automático pelo Kiwify (`email-kiwify`), Aceleriq Clínica (`clinica`) |
| **Aceleriq de Bolso** (1) | Aceleriq de Bolso (`bolso`) |
| **GATUM** (1) | GATUM (`gatum`) |
| **Modelos** (0) | nenhum: fica para os modelos de funil para clientes |

Os 5 do pedido ficam onde foi dito (SiteBolt, sites premium e tráfego em Caixa; OS, Já Limpo, Atrai, Cliente de Volta e CRM em Produtos próprios). O resto segue o `grupo` do próprio seed (serviços da agência → Caixa; ferramentas SaaS → Produtos próprios). É sugestão: dá para mover o projeto depois. A decisão de pôr os serviços além dos três citados em Caixa, e e-mail, e-mail Kiwify e Clínica em Produtos próprios, é minha, para o Almir conferir.

## Código

`src/features/grupos-de-projetos/`: `modelo.ts` (regras puras), `sugeridos.ts` (grupos e mapeamento), `repositorio.ts` (registro em `lab_projetos`), `usarGrupos.ts` (hook, só admin), `ListaAgrupada.tsx` (a lista), `JanelasDosGrupos.tsx` (nome, apagar, seed), `semente.ts` (rascunho do seed), `AbaFunis.tsx`.
Integração: `AbaProjetos.tsx`, `pages/Laboratorio.tsx` (aba Funis), `InicioDoLab.tsx` (Arquivados), `lib/laboratorio/api.ts` (`listarProjetosArquivados`, `desarquivarProjeto`, `ehProjetoDeSistema`).
Testes: `src/test/grupos-modelo.test.ts`, `grupos-lista.test.tsx`, `grupos-inicio-arquivados.test.tsx`; MCP: `INF-26` em `supabase/functions/mcp-server/mcp_test.ts`.

## Leva E (INF-26, 08/12): Projetos e Funis por tipo

- **Uma tela, dois filtros.** A aba Funis agora é a mesma `AbaProjetos` com `tipo="funil"`: mesmo cartão, mesma lista agrupada, mesmo canvas e mesmo editor ao abrir. Não existe mais a lista "mista".
- **Onde mora o tipo (sem DDL):**
  1. `mapa.tipo` dentro do canvas (`lab-canvas-v1`). É escolhido no "Novo funil / Novo mapa" (alternador Funil/Projeto no topo do intake) e trocado no cabeçalho do editor.
  2. `lab_projetos.config.tipo` para projetos antigos e arquivados (gravado pelo admin, sem tocar no canvas; o `projeto_config` faz merge e preserva a chave).
  3. Sem os dois: mapa do Lab canvas = funil; projeto antigo = projeto.
- **Grupos compartilhados entre as abas.** O mesmo grupo (ex.: Caixa) aparece em Projetos e em Funis, cada aba mostrando só os seus itens. Seção vazia na aba fica escondida (aparece ao arrastar, ao filtrar por ela, e para o admin na aba Funis, onde dá para montar do seed). Escolha feita para não duplicar grupos com o mesmo nome.
- **Seções com rolagem.** Cada grupo rola por dentro (até 640 px) e recolhe pelo cabeçalho.
- **Cartão.** Capa com a miniatura SVG real do mapa (`MiniaturaDoMapa`: etapas e setas nas posições do canvas, cores e ícones do catálogo); projetos antigos usam a prévia real dos nós. Logo ao lado do nome (`LogoDoMapa`): Atrai, Aceleriq Clínica e Já Limpo (símbolo aprovado, copiado do storage privado mcp-files em 08/12, aprovado pelo Almir às 18h02) têm arte própria; os demais produtos Aceleriq usam a logo da Aceleriq; GATUM e o Modelo usam monograma; mapas de cliente usam a logo do cliente ou monograma.
