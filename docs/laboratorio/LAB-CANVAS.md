# Laboratório em canvas (INF-24)

Pedido do Almir em 07/12/2026: refazer o Laboratório num canvas de fundo branco, limpo e organizado, começando pelo
funil de venda. O funil passa a morar dentro do Laboratório, e o Lab inteiro (inclusive os sites de cada cliente)
segue o mesmo formato.

## Fase 1 (branch `infra/lab-canvas`, só preview)

- **Início novo** (`src/features/lab-canvas/telas/InicioDoLab.tsx`). Fundo branco, com "O que vamos criar hoje?",
  atalhos, funis prontos pela escada de valor, saldo e projetos recentes.
  - O Início antigo continua em `?aba=inicio&classico=1`.
- **Intake estilo Typeform** (`IntakeTypeform.tsx`). Uma pergunta por tela, nesta ordem: dono, produto, funil,
  canais, contexto e revisão. Enter segue.
  - No fim, monta o canvas pelo modelo, sem custo.
- **Dono do produto.** Aceleriq (os 20 produtos do seed v2), cliente ou livre.
  - Com a Aceleriq, objetivo, produto, preço e entregas vêm do seed. "Decisão do Almir" e "pendente" aparecem
    exatamente assim.
- **Mapa** (`EditorDoMapa.tsx` + `QuadroDoMapa.tsx`). Canvas branco com grade de pontos, que cabe na tela sozinho
  (auto-fit) e tem zoom +/-.
  - Cartões grandes em três formas: página (miniatura de navegador com preço), canal (ícone redondo) e bloco (pastel,
    no estilo Make).
  - As setas levam valor: verde para venda a mais, vermelho para recusa, tracejado para laço de volta.
  - Os chips do rodapé mostram entrada, aceite e objetivo.
- **Canvas aninhado.** Anúncios abre campanha, conjunto, públicos, criativos e resultados, com breadcrumb.
- **Nós inteligentes** (`PainelDaEtapa.tsx`):
  - Prévia viva do site num iframe navegável (computador ou celular, e também em tamanho grande). O aviso de
    X-Frame-Options e o "abrir em nova aba" ficam sempre à vista.
  - WhatsApp escolhido entre os grupos que o painel já lista. É só anotação: nada é enviado.
  - A campanha vem da Mesa Ads (leitura, com o estado ACTIVE).
  - Os criativos vêm da Mesa Ads (`ads_creatives`) e da Agenda (`editorial_posts`).
  - Os resultados vêm de `ads_campaign_daily` (30 dias). O que não tem fonte aparece como "sem dado".
  - Ações de anúncio levam ao fluxo da Mesa Ads, que já tem aprovação.
- **Painel lateral.** Biblioteca de etapas com busca (no estilo Make) e Resumo (no estilo Geru), com produto, fontes de
  tráfego, números e pizza das etapas por grupo.
- **Modelos:**
  - Das referências: tripwire, brand awareness e webinar/lançamento.
  - Também: quiz, low ticket e high ticket por call.
  - Do artigo de Bernardo Werneck (X, 01/12/2026): isca digital, grátis + frete, VSL, desafio, receptivo, prospecção
    direta e indicações.
  - Todo valor de modelo vem marcado como **exemplo**.
- **Persistência.** Fica em `lab_projetos.canvas`, sem tabela nova.
  - É 1 nó do tipo `funil` (`mapa_do_funil`), com `dados.formato = "lab-canvas-v1"` e `dados.mapa`. Isso passa no
    `canvasValido` da função como ela está.
  - `AbaProjetos` abre esse projeto no editor novo, e os outros no editor atual.

Não entram nesta fase: DDL, migration, mudança na função `laboratorio`, escrita em anúncio, verba, WhatsApp ou
cliente.

## Fase 2 (planejado)

1. **Agente no canvas novo.** O `planejar` da função passa a devolver operações sobre o mapa (adicionar etapa, ligar,
   preencher copy), com o mesmo modelo e custo à vista do Lab. Hoje o intake monta pelo modelo, e o contexto fica
   salvo no projeto.
2. **Migrar as ferramentas para o mesmo canvas.** Cada uma vira um modelo de mapa com nós que rodam (custo antes,
   como hoje):
   - low ticket (produto + página + checkout)
   - montar empresa
   - carrossel e criativos (nós do Estúdio)
   - quiz de qualificação
   - webinar
   - lead page
   - lançamento
   - UGC e influência
   - marca, logo e identidade visual
   - sites por cliente
3. **Miniatura real das páginas** (print do site no servidor) no lugar da miniatura desenhada.
4. **Leitura de vendas por etapa** (Kiwify/gateway → checkout, upsell e compra) e **conversas por número** de
   WhatsApp, só leitura.
5. **Tabelas próprias**, se o mapa crescer além do jsonb: a DDL proposta pelo Embala em
   `produtos-aceleriq/funis/spec-funis.sql` (12 tabelas `funil_*`). Só com o OK do Almir.
6. **Aposentar o Início antigo** e o editor antigo quando tudo tiver migrado.

## Ajustes da v2 (07/12/2026, após a revisão do Almir)

- **Janela em vez de painel lateral.** Clicar numa etapa abre uma janela grande no centro (fundo escurecido; fecha com X, Esc ou clique fora; rola só por dentro). "+ Etapa" e "Resumo" também são janelas. Duplo clique em uma etapa com canvas de dentro (Anúncios) continua entrando no sub-canvas; a janela traz o botão "Abrir o canvas de dentro".
- **Arrasto corrigido.** Causa: o cartão seguia o mouse, mas ao soltar ele era arredondado para a célula da grade e, se a célula já tinha outro cartão (ou era a mesma), o movimento era descartado e o nó voltava. Agora a posição é livre (`x`, `y` = centro do cartão, em px do mundo, guardada em `lab_projetos.canvas`, encaixe de 16 px ao soltar), as setas e os valores nelas recalculam durante o arrasto, Shift/Ctrl/⌘ marca vários e move juntos. Os ouvintes ficam na janela (o gesto não se perde fora do cartão).
- **Menos ruído.** Cartões enxutos (ícone, nome, uma linha; preço só quando existe e uma vez só: se a seta que chega já traz o valor, o cartão não repete). "sem dado" saiu dos cartões (fica na janela). Paleta Aceleriq: #00A500, preto, branco e neutros. Setas finas; laços tracejados repetidos saíram do modelo tripwire.
- **Abrir a página.** Aceita "aceleriq.com" sem https e caminhos do painel (`/proposta/...`). Duas visões: **Imagem** (captura da página por serviço público de captura, funciona com site que proíbe quadro) e **Ao vivo** (iframe; é o padrão só para o painel, `*.workers.dev`, `aceleriq.online` e endereços de teste). `aceleriq.com` manda `frame-ancestors` restrito e **não pode** ser embutido: ali vale a imagem + "Abrir em nova aba". Sugestões de link vêm de `social_client_identity.website` (cliente) e `agencia_dados.site` (Aceleriq), só leitura.
- **Sem rolagem da página.** O editor trava a rolagem do `html` e o canvas ocupa a janela toda; a roda do mouse dá zoom no cursor (rolagem fina do trackpad e Shift movem; Ctrl/⌘+roda e pinça dão zoom). Na home do Lab a página não rola: só a galeria e a coluna da direita rolam por dentro.
