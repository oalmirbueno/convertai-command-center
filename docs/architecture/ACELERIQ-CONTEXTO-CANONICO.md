# Aceleriq OS — contexto canônico do ecossistema

## Identidade

A Aceleriq é uma operação de Engenharia de Crescimento apoiada no Método A.C.E.L.E.R.A.: Analisar, Clarear, Estruturar, Lançar, Executar, Revisar e Acelerar. O Aceleriq OS organiza estratégia, execução, aprovações, arquivos, clientes, operação, financeiro e memória permanente.

## Fontes da verdade

1. O painel é a fonte da verdade do estado operacional e dos dados por cliente.
2. O GitHub é a fonte da verdade do código, prompts versionados e arquitetura.
3. O Segundo Cérebro guarda memória estratégica persistente e aprendizados.
4. MCP fornece acesso vivo e autorizado; não substitui banco nem documentação.

## Ambiente existente

- Repositório canônico: `oalmirbueno/convertai-command-center`.
- Projeto Lovable: Aceleriq Comando OS.
- Backend atual: Supabase/Postgres `jjjtkowvxemvituvywvf`; painel `https://aceleriq.online`.
- Atualização confirmada por Almir em 12/09/2026: a migração do projeto anterior `gicbrgagstyvbaaumprj` para o atual já ocorreu. A data exata e o procedimento dessa migração não foram auditados neste lote. Referências ao projeto anterior em artefatos legados são históricas e não definem o destino de uma nova implantação. Lovable continua no fluxo do frontend e da compatibilidade.
- Hospedagem verificada em 21/10/2026: o frontend público é servido pelo Worker Cloudflare `aceleriq-painel` (`wrangler.jsonc` e workflow `deploy-cloudflare-pages.yml`). O domínio e a URL `workers.dev` serviam a revisão `cc53d61e` antes do PR #94. O Lovable permanece no fluxo de edição e compatibilidade; seu Preview não comprova a revisão de uma branch. Procedimento em [`CLOUDFLARE-PAGES.md`](../hospedagem/CLOUDFLARE-PAGES.md) e portabilidade no [`ADR-0003`](decisions/ADR-0003-portabilidade-do-frontend-e-endpoints-mcp.md).
- O runtime portátil não exige Lovable para MCP, IA ou e-mail: IA usa provider OpenAI-compatible/OpenAI, o transporte chama Resend diretamente e os hooks portáteis usam Standard Webhooks. `LOVABLE_API_KEY` e `/functions/v1/mcp` permanecem somente como fallbacks de transição.
- O sistema já é usado por clientes e pela equipe; evolução deve ser incremental e compatível.
- Neste lote, não criar novo Cloud nem migrar de plataforma. “Migration” significa SQL incremental e controlado no mesmo banco; uma eventual migração do projeto Supabase exige plano, autorização e validação próprios.

## Arquitetura inegociável

- Blackboard: agentes não trocam estado diretamente; leem e escrevem pelo painel.
- Uma lógica central e interfaces compatíveis para GPT Work, Codex/Claude Code, OpenClaw e Hermes.
- Silo real por cliente imposto por autenticação, autorização e RLS.
- Credenciais nunca saem do servidor.
- Toda transição, aprovação, publicação e notificação importante é auditável.
- LLM raciocina e cria; código determinístico executa publicação, filas, retries e métricas.
- Kill switch e orçamento operacional por cliente desde o início.

## Dois Kanbans conciliados

- Kanban interno dos agentes: visível apenas para admin e equipe. Mostra análise, geração, revisão, falhas e execução automática.
- Kanban normal do cliente: continua simples e mostra entregas e avanço real.
- Uma entrega interna gera ou atualiza automaticamente o item correspondente no fluxo visível ao cliente, sem expor raciocínio dos agentes.

## Fluxo de conteúdo e aprovação

1. Estratégia e briefing usam contexto, marca, contrato, referências e métricas.
2. Criador gera versão, artefatos e justificativa estratégica.
3. Gate 1: aprovação humana da agência.
4. Gate 2: aprovação humana do cliente quando o tipo de entrega exigir.
5. Reprovação exige feedback; uma nova versão é criada sem interromper os outros conteúdos da rotina.
6. Após três ciclos automáticos, escalar para humano.
7. Aprovado e agendado entra em fila determinística; publicação possui idempotência e retry.
8. Métricas alimentam o próximo ciclo e a memória permanente.

Documentos estratégicos e técnicos podem ser apenas disponibilizados ao cliente, sem Gate 2, conforme regra do contrato e do tipo de entrega. Aprovação formal acontece no painel, não por mensagem de WhatsApp.

## Conexões oficiais e publicação externa

- Redes sociais são conectadas apenas por OAuth oficial. Senhas de clientes nunca são solicitadas ou armazenadas.
- Metadados sanitizados da conexão podem ficar no schema público com RLS; tokens e referências operacionais permanecem em schema privado e Vault.
- Descobrir ou conectar uma conta não ativa publicação automática. A ativação depende de um lote posterior com worker determinístico, kill switch, idempotência, retry e auditoria.
- O calendário congela a ordem e a integridade dos arquivos aprovados. O worker futuro só poderá consumir esse snapshot depois dos dois gates humanos.
- Sessões abandonadas, reconexões, expiração e desconexão devem revogar credenciais que não estejam servindo uma conexão ativa.
- A fundação inicial para Meta está descrita no [`ADR-0002`](decisions/ADR-0002-meta-oauth-e-fundacao-de-publicacao.md).

## Produção de ativos

- Carrosséis, artes e criativos: GPT Work com o melhor modelo visual disponível, seguindo manual do cliente e banco de referências.
- Vídeos: pipeline de código/Remotion e skills adequadas, podendo usar diferentes executores em nuvem.
- Documentos: padrão visual profissional, logo do cliente e da Aceleriq, alinhamento, hierarquia, espaçamento e ausência de sobreposição.
- Artes do cliente usam apenas a identidade do cliente; marca Aceleriq aparece em documentos institucionais, não nas artes, salvo quando o conteúdo é da própria Aceleriq.
- Cada ativo registra modelo, executor, versão, custo, referências e feedback que o originou.

## Agentes e conectividade

- Analista/Estrategista: lê métricas e memória, atualiza aprendizados e briefing.
- Criador: gera e revisa ativos; não aprova nem publica.
- Publicador: worker determinístico, não LLM.
- Comercial: diagnóstico de leads com gate humano antes de proposta.
- GPT Work, Codex/Claude Code, OpenClaw e Hermes acessam capacidades autorizadas pelo mesmo ecossistema MCP.
- Preferência econômica: usar assinaturas existentes para trabalho interativo; APIs pagas de modelos só entram quando aprovadas e justificadas.

## Onboarding

Contrato assinado → cadastro do cliente → projeto e permissões → manual de marca e referências → contexto/Segundo Cérebro → estratégia e documentos iniciais → aprovação interna para ativar automação. Entregas respeitam contrato, com excedente planejado apenas quando protege margem e fidelização.

## Financeiro e ofertas

Planos-base editáveis: R$ 597, R$ 1.197, R$ 2.297, R$ 5.597 e Sob Medida. Serviços avulsos são variáveis. O painel deve calcular receita, custos fixos, equipe, ferramentas, custo por cliente/peça, margem, capacidade, projeções e ponto de equilíbrio. Vídeo inicia a partir do plano de R$ 1.197 conforme catálogo vigente.

## Método de entrega técnica

1. Ler código e estado remoto atuais.
2. Definir lote, riscos e critério de aceite.
3. Criar branch a partir do `main` atualizado.
4. Implementar sem misturar lotes.
5. Testar, revisar diff e abrir draft PR.
6. Validar Preview e fluxos de admin/cliente.
7. Fazer merge após aprovação humana.
8. Aplicar migrations pelo workflow GitHub forward-only compatível com o ledger do projeto alvo, somente no tip atual de `main`, depois de confirmar backup restaurável e checklist privado real; nunca usar reset, seed, repair, `--include-all` ou escrita manual na ledger de produção. O workflow atualizado usa a view revisada por projeto, com sentinelas para versões já aplicadas e SQL somente para as pendentes; o gerador histórico permanece fora do caminho de implantação do backend novo.
9. Confirmar o binding OAuth no banco e só então publicar ou reverter o MCP pelo workflow GitHub a partir de SHA imutável, validando o smoke remoto.
10. Confirmar sincronização no Lovable e gerar, quando aplicável, o artefato portátil a partir do mesmo commit.
11. Publicar no host atual aprovado somente depois do aceite. Na Cloudflare, testar a versão de Preview antes de direcionar tráfego; o merge no `main` dispara o workflow de publicação. Confirmar o SHA servido em `/version.json`, além do status do workflow.

## Estado atual de referência

- O PR 106 foi publicado em 28/10/2026 com topo compacto, controles e resultados em colunas quando há largura e campos maiores; confira [`BOLSO-ESPACO-CRIACAO.md`](../membros/BOLSO-ESPACO-CRIACAO.md).
- O PR 108 foi publicado em 28/10/2026: rolagem principal no estúdio, ajuste de formato móvel e aviso voluntário de atualização na área de membros. Conferência e reversão em [`BOLSO-ROLAGEM-LIVRE.md`](../membros/BOLSO-ROLAGEM-LIVRE.md).
- PR 109 em revisão: assistente com escolha e avanço intuitivos, revisão por etapas, topo sem título/saldo repetidos, volta por ícone, título/data alinhados e navegação compacta. Recolhimento fica na própria lateral e cartões respeitam a largura da coluna. Conferência em [`BOLSO-FLUXO-CLARO.md`](../membros/BOLSO-FLUXO-CLARO.md). Este registro não confirma publicação do novo lote.

- Lote em revisão de 27/10/2026: Bolso e Mesa Ads compartilham um núcleo puro de estratégia e direção criativa, preservando adaptadores, dados, créditos e autorizações independentes. Área de membros refinada, sem schema novo ou ativação de geração/pagamentos. Contrato, pesquisa e conferência em [`BOLSO-MOTOR-CRIATIVO.md`](../membros/BOLSO-MOTOR-CRIATIVO.md). Não confirma publicação ou homologação real do fornecedor.

- Lote em revisão de 21/10/2026: templates Profile em composição determinística no Estúdio/Mesa/Livre, Organização sobre o Workspace existente, filtros Trendy e calendário por período. Contratos, preservação das versões, custos, aprovação e publicação estão em [`PROFILE-TRENDY-ORGANIZACAO.md`](../mesa/PROFILE-TRENDY-ORGANIZACAO.md). Não há nova migration; esta referência não confirma implantação em produção.
- Complemento do PR #94: o Diretor pesquisa imagens reais da Wikimedia ou importa uma imagem pública com origem; a escolha entra nas fontes do Profile, sem alterar a geração anterior. Capturas e logos preservam seus pixels na composição. Um marcador manual pode indicar o botão real de uma captura; telas autenticadas exigem a captura da sessão correta.

- Lote em revisão de 23/11/2026: chave MCP presa a um projeto e um operador, com envio de MP4 à pauta e pedido de revisão humana da agência fechados por padrão (opt-in da concessão, perfil de autoria dedicado não-admin e `MCP_PROJECT_VIDEO_WRITE`). Contrato, janela do PUT e ativação em [`2026-11-23-mcp-project-video-upload.md`](../security/2026-11-23-mcp-project-video-upload.md). Nada aplicado nem publicado.

- Lote em revisão de 27/11/2026 (branch `codex/softy-dispensa-agenda`, PR #180, integrado ao `main` de 04/12/2026 como MCP 2.54.0): a Agenda, `aceleriq_criar_publicacao_de_aprovado`, o reagendamento e o publicador passam a respeitar a regra exata `profiles.modo_aprovacao_do_cliente = 'dispensada'` pela migration proposta `20261204143219_agenda_respeita_aprovacao_dispensada.sql` (renumerada de `20261130173600`, que nunca foi aplicada, para vir depois de `20261203225935`; mesmos bytes e hashes; remenda as definições vivas e preserva os blocos INF-14 de 03/12) (predicado `editorial_file_client_approval_waived`, OR em `editorial_file_is_publishable`, evento `client_approval_waived` por publicação). Vale para a raiz aprovada pela agência, sem decisão nem trava, interna (`internal`/`none`/`requires_approval false`) ou já liberada (`approval`/`pending`/`requires_approval true`); post pronto sem selo grava o primeiro selo pelo save canônico; depois de revogada a regra, cancelar a publicação do mesmo arquivo e receber a baixa do que já saiu seguem possíveis, agendar e enviar não. Carrossel dispensado segue recusado (lâminas filhas exigem trava). Não grava aprovação nem decisão do cliente; portal segue igual. Nada aplicado nem publicado.
- Lote em revisão de 14/12/2026 (branch `codex/financeiro-ciclos`): Financeiro separa mensalidade, adicionais e avulsos/parcelas por serviço no admin e no portal, mantém vencidos na virada do mês, soma "para ficar em dia" sem previsão, prevê o próximo ciclo só de serviço ativo e deduplicado, e põe cartões e listas na mesma régua (marca explícita do projeto precede o tipo). Perdão de saldo só por admin via RPC transacional `financeiro_perdoar_titulo` (migration proposta `20261214181400_financeiro_ciclos_e_perdao.sql`), auditável e sem marcar pago nem mexer no caixa. Regras, preflight e rollback lógico em [`CICLOS-E-PERDAO.md`](../financeiro/CICLOS-E-PERDAO.md). Nada aplicado nem publicado.
- O Segundo Cérebro está ao vivo. Houve anteriormente um período de respostas transitórias 503, mantido aqui apenas como histórico; não tratar esse incidente como estado atual.
- O Ops foi descontinuado e está fora da arquitetura e do caminho crítico do Aceleriq OS. Artefatos legados com `ops` permanecem somente como histórico técnico: não devem ser chamados, ampliados, reativados ou removidos fora de um lote separado, reversível e explicitamente autorizado. Ops não é o Segundo Cérebro nem o OpenClaw.
- Baseline documental em 20/07/2026: `main` em `3129a07042a27bf6abfd6502383a1dbed407a9c1`, merge do PR #8 (`fix: tornar nova entrada financeira consistente`). Este SHA é uma fotografia histórica; antes de cada lote, confirmar novamente o `main` remoto.
- O `mcp-server`, acompanhado de `mcp-oauth-metadata`, é a superfície MCP portátil e independente do host do frontend. O endpoint `mcp` gerado para o Lovable permanece como compatibilidade controlada, sem ser o único caminho de integração.
- `Deploy Supabase Database`, `Deploy Supabase Public Edge` e `Deploy Supabase MCP` compartilham a concorrência `supabase-production`. O banco aplica migrations forward-only com backup confirmado. O lote não-MCP usa Preview não publicado para revisar os escopos, publica a allowlist de cinco Edge Functions, valida os contratos antigo e novo do Inbox e só então publica o frontend do mesmo SHA. O MCP publica ou reverte separadamente suas duas funções. A migration `20260807210000_bind_mcp_oauth_clients.sql` é pré-requisito obrigatório, e rollback MCP nunca reverte o banco.
- O manifesto normalizado do projeto anterior contém 96 aliases do histórico remoto anterior a `20260807210000`, duas migrations absorvidas por schema attestation e migrations forward fixadas individualmente, incluindo 12 aliases do runner. As contagens antigas documentadas eram uma fotografia histórica; esse manifesto não representa automaticamente o ledger do backend atual.
- O ledger de `jjjtkowvxemvituvywvf` foi inspecionado somente em leitura em 12/09/2026: 206 entradas existentes, das quais 201 não retêm SQL original. O snapshot por projeto em `supabase/deployment-baselines/` detecta drift de metadados e preserva essas entradas; não comprova replay do SQL histórico. O preflight MCP exige esse snapshot mais as duas correções incrementais de 12/09. Não copiar, reparar ou reexecutar o histórico do projeto anterior para satisfazer o preflight. Aprovação explícita, backup restaurável e checklist real continuam obrigatórios. O plano deste lote está em [`2026-09-12-release-and-preview.md`](../security/2026-09-12-release-and-preview.md).
- Um banco remoto realmente vazio recebe `supabase/bootstrap/legacy_prerequisites.sql` diretamente, uma única vez e sem registro em `schema_migrations`; só depois recebe a ledger versionada. A cópia temporária como migration é exclusiva de local/CI, e o bootstrap nunca deve ser aplicado ao banco atual já existente.
- As seis funções de IA usam `AI_API_KEY`/`AI_BASE_URL`/`AI_MODEL` ou `OPENAI_API_KEY`; e-mail usa `RESEND_API_KEY`; Auth e supressão usam `SEND_EMAIL_HOOK_SECRET` e `SUPPRESSION_WEBHOOK_SECRET` no formato Standard Webhooks.
- O contrato público de configuração está em [`ENVIRONMENT-INVENTORY.md`](../operations/ENVIRONMENT-INVENTORY.md); o inventário operacional real permanece privado. Release, rollback e migração estão em [`MCP-PORTABLE-DEPLOY.md`](../operations/MCP-PORTABLE-DEPLOY.md).
- O primeiro objetivo é estabilizar contexto, segurança e fluxo de trabalho antes de ampliar o ecossistema autônomo.
- A decisão proposta para classificação de tarefas e sincronização Kanban/editorial está registrada em [`ADR-0001`](decisions/ADR-0001-workstream-e-sincronizacao-editorial.md).
- A decisão de portabilidade do frontend e dos endpoints MCP está registrada no [`ADR-0003`](decisions/ADR-0003-portabilidade-do-frontend-e-endpoints-mcp.md), sem autorizar migração do backend atual.
- Mudanças futuras devem atualizar este documento e um registro de estado/decisões para evitar perda de contexto.
