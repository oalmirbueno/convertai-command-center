# Sistema de design do painel Aceleriq

Frente D1, 26/09/2026. Fundação que todas as telas seguem: mobile, notebook e desktop.
A identidade continua (fundo escuro, verde Aceleriq `#00A600`/`#00FF66`, fonte Outfit). O que muda é
organização, densidade e consistência.

Pedido do dono (resumo): mais limpo e profissional, sem container empilhado, sem texto empilhado, mesa
na largura toda, seletor de mesa elegante, agente fixo com rolagem certa, estado que não se perde,
menos texto, nada piscando, nada travando.

Referência aplicada: a Mesa (`/mesa`, `src/pages/MesaDoCliente.tsx` e `src/components/mesa/Aba*.tsx`).
Componentes: `src/components/sistema/` (importe de `@/components/sistema`).

---

## 0. Redesenho de 14/11/2026 (vale por cima do que estiver abaixo)

Pedido do dono: "mais clean, enxuto, bonito, minimalista e moderno, quase igual às referências. Menos é mais.
Menos texto, informação direta, explicação longa atrás do '?'. Recolher mais leve e suave. Não perder função
nenhuma. Qualquer pessoa ou agente navega só de olhar. No celular também." Vale para **todas** as telas,
incluindo a casca (menu), as Mesas, o Dashboard e o Financeiro. Não muda: lógica, funções e a posição das
áreas em cada tela.

**O que mudou no sistema (uma fonte só):**

| Tema | Agora | Onde |
|---|---|---|
| Superfícies | Fundo levemente tingido; cartão branco (claro) ou um tom acima (escuro); borda fina; sombra quase nenhuma (`shadow-card`) | `src/index.css` |
| Destaque | UM só: o verde da marca (não mudou). Estado usa tons suaves: `bg-accent-soft`, `bg-success-soft`, `bg-warning-soft`, `bg-danger-soft`, `bg-info-soft` | `src/index.css`, `tailwind.config.ts` |
| Cantos | Cartão 20 px (`rounded-lg`), controle 12 px (`rounded-md`), etiqueta 8 px (`rounded-sm`), folha/janela 24 px (`rounded-xl`). Botão, etiqueta, aba e busca são **pílula** (`rounded-full`) | `tailwind.config.ts`, `estilos.ts` |
| Tipografia | Título de página 24 px (20 no celular); número de destaque 24 px e número grande de indicador 28 px (`texto.numeroGrande`), sempre `tabular-nums`; rótulo pequeno e apagado, **sem caixa alta** | `estilos.ts` |
| Abas | Aba aberta é pílula escura (`Etapas`, `PillTabs`); segmentado é faixa cinza com a opção em cartão (`SeletorCompacto`, `PillTabs variant="soft"`) | `sistema/`, `ds/` |
| Menu | Barra do topo em pílula na cor do tema; página aberta em pílula verde. Celular: barra de baixo com o ícone ativo em pílula verde | `AppLayout.tsx`, `MobileBottomNav.tsx` |
| Recolher | Seta que gira, conteúdo que desliza: `ds/Collapsible` (abre e fecha), `Secao`/`Painel` (abrem deslizando depois do clique) e todo `<details>` (desliza onde o navegador anima altura automática) | `ds/Collapsible.tsx`, `index.css` |
| Quadros | Coluna com fundo suave e canto grande, contagem em pílula no cabeçalho, cartão com canto de 12 px, rolagem por coluna | `QuadroKanban.tsx` |

**Componentes de tela** (`import { ... } from "@/components/ds"`): `PageHeader`, `Toolbar` + `SearchField`,
`Card` + `CardSurface`, `StatCard` + `StatGrid` + `Sparkline`, `PillTabs`, `Chip` + `DeltaChip` + `StatusDot`,
`Collapsible`, `HelpTooltip` (o "?"), `OverflowMenu` (o "…"), `EmptyState`, `DataTable`. São a camada de cima
dos primitivos de `src/components/sistema` (que continuam valendo: `Secao`, `Painel`, `FaixaDeNumeros`,
`SeletorCompacto`, `Etapas`, `MenuMais`, `AjudaRecolhida`, `EstadoVazio`, `JanelaCentral`).

**Regras de tela:**

1. Toda página começa com `PageHeader` (ou `CabecalhoDePagina`): título, no máximo uma linha de estado, o "?".
2. Indicador é `StatCard`: rótulo pequeno, número grande, variação em pílula. No máximo um `tone="accent"` por fileira.
3. Um botão principal por cartão ou área; o resto vai para o "…" (`OverflowMenu`/`MenuMais`).
4. Estado é `Chip` com tom (e bolinha quando ajuda); nada de etiqueta em caixa alta nem fonte mono em número.
5. Lista dentro de cartão: linhas com traço leve (`divide-border/60`) e fundo suave no hover, sem caixa por linha.
6. Continuam valendo: cartão só onde tem função (4.1), nada de cartão dentro de cartão, explicação no "?" (5),
   catraca do padrão visual (16), compatibilidade (14) e pop-up no centro (4.4).

A seção 1 (raio de 12 px, "painel não tem sombra") e a 2 (título de 20 px) foram atualizadas por esta seção.
A regra "Dashboard intocado" (4.0) foi revogada pelo dono em 14/11/2026.

### 0.1 Cor: 60-30-10 e contraste (19/11/2026)

Lógica de cor do @jorgedaweb (Combina, Sacana!) aplicada ao v4, só pelos tokens (`src/index.css`,
`tailwind.config.ts`) e pela lib de aparência (`src/lib/produto/aparencia.ts`). Nada de ajuste tela a tela.

**Regra.**

1. **60-30-10**: 60% base, 30% superfícies, 10% destaque. Texto neutro não conta como cor de marca.
2. **Um destaque saturado só**: o verde no painel; no produto CRM e E-mail, a cor que a empresa escolheu
   (`/app/conta?parte=aparencia`). O destaque é **preenchimento de botão/CTA**. Texto só fica no tom do
   destaque se passar 4,5:1; senão usa o tom de texto (`--primary-text`, mais fundo no claro).
3. **WCAG 2.2 AA**: texto normal 4,5:1; texto grande 3:1; botão, ícone e anel 3:1 contra o fundo **e** contra
   o cartão; texto dentro do botão 4,5:1.

| Papel | Tokens |
|---|---|
| 60% base | `--background`, `--sidebar-background` |
| 30% superfícies | `--card`, `--popover`, `--secondary`, `--muted` (e `--border`, `--input`) |
| 10% destaque | `--primary`, `--accent`, `--accent-solid` (cartão `.ds-accent`), `--ring`, `--chart-1`, `--sidebar-primary` |
| Texto no destaque | `--primary-foreground`, `--accent-foreground`, `--on-accent`, `--on-accent-muted` |
| Destaque como texto | `--primary-text` (classe `text-primary`) |
| Neutros de texto | `--foreground`, `--muted-foreground`, `--secondary-foreground` |

**O que mudou (antes, depois).** Painel escuro: nada (já passava em tudo; verde 14,53:1 no fundo).

| Token ou cor | Par | Antes | Depois |
|---|---|---|---|
| Claro: `--primary`, `--accent`, `--ring`, `--sidebar-primary`, `--sidebar-ring`, `--chart-1` (`145 80% 38%`, **mantido**) | botão / fundo | 2,59 | 2,59 (exceção do Almir, 19/11 15h14) |
| | botão / cartão | 2,91 | 2,91 (exceção do Almir) |
| | texto quase preto no botão | 6,73 | 6,73 |
| Empresa, escuro: azul, roxo, rosa (texto no botão branco para `0 0% 5%`) | texto no botão | 2,94 / 3,50 / 3,22 | 6,60 / 5,56 / 6,03 |
| Empresa, claro: laranja, ciano (texto no botão branco para `0 0% 5%`) | texto no botão | 3,73 / 4,00 | 5,21 / 4,85 |
| Empresa, claro: verde (igual ao painel, `145 80% 38%`) | botão / fundo e cartão | 2,59 / 2,91 | 2,59 / 2,91 (mesma exceção) |
| Empresa, claro: rosa (tom de texto `336 78% 40%`) | texto / fundo | 4,31 | 5,76 |
| Empresa, claro: laranja, ciano (tom de texto próprio) | texto / fundo | 3,31 / 3,56 | 5,04 / 4,95 |
| Empresa, claro: azul (tom de texto `216 88% 44%`, para ler também na etiqueta suave) | texto / accent-soft | novo par | 4,86 |

**Exceção decidida pelo dono (19/11/2026, 15h14).** O PR #160 baixou o verde do claro para 34% de luz (3,17:1 e 3,57:1). O Almir mandou manter o verde atual (`145 80% 38%`). Os 6 pares de botão e anel do verde no claro (painel e "verde" da empresa) ficam abaixo de 3:1 e estão em `EXCECOES_DO_DONO` (`src/lib/design/verificacoes.ts`): o script marca "exceção" e o teste só aceita esses pares e piso de 2,5:1. Qualquer outro par abaixo do mínimo continua reprovando. O texto em cima do botão passa 4,5:1 (6,73:1).

> **Nota (02/12/2026).** A paleta Aceleriq 2027 substitui esta exceção no preview (branch `rebrand/cores-2027`):
> no claro o botão e o anel passam a ser ônix (15,97:1 no fundo gelo, 18,88:1 no cartão) e `EXCECOES_DO_DONO`
> fica vazio. Se a paleta 2027 não for aprovada/publicada, esta exceção volta. Ver "Paleta Aceleriq 2027" no fim desta seção.

O `--accent-solid` do claro (`145 78% 46%`, cartão `.ds-accent`) é superfície, não botão, e ficou igual
(texto em cima 9,66:1); o poço dele (`--accent-solid-deep`, `145 80% 38%`) também (6,73:1).

**Cor da empresa.** `variaveisDaCor` agora troca o destaque inteiro, porque ele é um só: `--primary`, `--accent`,
`--ring`, `--chart-1`, `--primary-text`, `--success`, `--accent-soft`, `--success-soft` e o cartão `.ds-accent`
(`--accent-solid`, `--accent-solid-deep`, `--on-accent`, `--on-accent-muted`). Verde ou nada escolhido continua
`{}`. `contrasteDaCor(cor, tema)` devolve as razões e a nota; a prévia da Aparência mostra ao vivo "Texto no botão"
e "Botão no fundo" com a nota. Ids, nomes e ordem não mudaram (o banco valida os ids).

**Como conferir.** `npm run design:contraste` imprime a tabela inteira (152 pares, os dois temas e as seis
cores) e sai com código 1 se algo reprovar. A CI barra regressão em `src/test/contraste-tokens.test.ts`, que usa
as mesmas verificações (`src/lib/design/verificacoes.ts`). A conta fica em `src/lib/design/contraste.ts`.

**Verde só em ação principal e estado ativo (19/11/2026, pedido do dono).** O verde (`primary`, e `accent`/`success`
quando só enfeitam) é a única cor forte e fica só em: botão/CTA preenchido, link e botão de texto, estado
ativo/selecionado (aba, menu aberto, item escolhido, switch/checkbox ligado, `data-[state=*]`, `aria-*`), progresso,
carregando e foco. Virou neutro, nos dois temas: ícone decorativo (`text-muted-foreground`; o "marcado" `Check*`
fica), chip/etiqueta de tipo e status "ok" (`bg-muted text-foreground`), caixa de ícone (`bg-muted
text-muted-foreground`), título/número/texto verde (`text-foreground` ou `text-muted-foreground` no pequeno), borda e
anel de destaque (`border-border`, `ring-border`), fundo `bg-primary/N` e `bg-accent-soft` decorativos (`bg-muted`),
balão de quem pediu na conversa. `success` de estado real (pago, aprovado, no ar) mantém **um** dos três: texto verde
sobre `bg-muted`, sem fundo e borda verdes juntos. Ficam: paleta de categorias (redes, editorial), seta de tendência
verde/vermelha, menção `@`, marca sobre imagem e o quadro escuro do canvas da Mesa Foto. Catraca: `iconeVerdeDecorativo`
(seção 16) barra ícone novo com `text-primary` fixo fora de botão/link.

### Paleta Aceleriq 2027 (02/12/2026, preview)

Branch `rebrand/cores-2027`, ainda não publicada. Só cor: layout, componentes, texto, rotas e lógica iguais.
Fonte: `aceleriq-base-2027/rebranding/04-design-system/design-system/tokens.css`. Mapa completo (todos os
tokens, os dois temas e as cores fixas trocadas): `docs/design/PALETA-2027-MAPA.md`.

**Regra.** Lima `#C4FF41` é a cor da marca; texto sobre lima sempre ônix `#111111`. Escuro: área em ônix
esverdeado + verde-profundo `#05291C` (matiz 158), botão lima com texto ônix, anel lima. Claro: fundo gelo
`#EBECEE`, cartão branco, texto ônix, botão ônix com texto lima (variante aprovada `.aq-btn--txt-lima`), anel ônix.
Lava `#FF4F2A` só em erro/alerta (no claro, o tom de texto da lava `10.4 80% 40%`). Aviso (âmbar) e informação
(azul) são estados e ficaram. Musgo `#3F8E0B` é só do símbolo da logo, fora da UI. Logo não foi recolorida.

| Token | Tema | Antigo | Novo | Par medido | Razão |
|---|---|---|---|---|---|
| `--background` | escuro | `240 4% 4.5%` | `158 22% 6.5%` (ônix esverdeado) | foreground / background | 17,86 |
| `--card` | escuro | `240 5% 8.6%` | `158 40% 9%` (verde-escuro profundo) | foreground / card | 16,23 |
| `--muted`, `--secondary` | escuro | `240 5% 11.6%` | `158 30% 12%` | muted-foreground / muted | 6,77 |
| `--border` / `--input` | escuro | `240 4% 14%` / `19%` | `158 22% 16%` / `158 18% 21%` | (superfície) | — |
| `--primary`, `--accent`, `--ring`, `--sidebar-primary`, `--sidebar-ring`, `--accent-solid`, `--chart-1`, `--success`, `--primary-text` | escuro | `145 100% 50%` | lima `78.6 100% 62.7%` | primary / background; primary / card | 15,74; 14,30 |
| `--primary-foreground`, `--accent-foreground`, `--on-accent`, `--sidebar-primary-foreground` | escuro | `150 30% 4%` | ônix `0 0% 6.7%` | primary-foreground / primary | 15,94 |
| `--on-accent-muted` | escuro e claro | `150 45% 14%` / `13%` | ônix `0 0% 6.7%` (1º diff: oliva `78 60% 16%`, trocado na revisão) | on-accent-muted / accent-solid; / accent-solid-deep | 15,94; 12,91 |
| `--accent-solid-deep` | escuro e claro | `145 100% 41%` / `145 80% 38%` | líquen `69.9 77% 52.4%` | on-accent / accent-solid-deep | 12,91 |
| `--accent-soft`, `--success-soft` | escuro | `145 70% 11%` | `108 32.6% 17.5%` (lima a 12% no cartão) | primary-text / accent-soft | 10,31 |
| `--destructive` | escuro | `0 92% 66%` | lava `10.4 100% 58.2%` | destructive / card; destructive-foreground / destructive | 5,16; 5,75 |
| `--danger-soft` | escuro | `0 62% 15%` | `10 45% 12%` | destructive / danger-soft | 5,23 |
| `--card-ink` / `--card-ink-foreground` | escuro | `240 6% 94%` / `240 6% 7%` | gelo / ônix | card-ink-foreground / card-ink | 15,97 |
| `--card-ink-accent` | escuro | `145 85% 22%` | `80 90% 20%` (verde-oliva de texto) | card-ink-accent / card-ink; / card-ink-well | 6,03; 5,24 |
| `--chart-3` | escuro | `75 95% 62%` (lima antiga) | gelo `220 8.1% 92.7%` | (gráfico) | — |
| `--background`, `--muted`, `--secondary` | claro | `140 8% 94.5%` | gelo `220 8.1% 92.7%` | foreground / background | 15,97 |
| `--foreground` | claro | `240 8% 7%` | ônix | foreground / card | 18,88 |
| `--muted-foreground` | claro | `240 4% 40%` | `0 0% 34.5%` (#585858) | muted-foreground / background | 6,01 |
| `--primary`, `--ring`, `--sidebar-primary`, `--sidebar-ring`, `--primary-text` | claro | `145 80% 38%` / `145 85% 23%` | ônix | primary / background; primary / card | 15,97; 18,88 |
| `--primary-foreground`, `--sidebar-primary-foreground` | claro | `150 30% 4%` | lima | primary-foreground / primary | 15,94 |
| `--accent` / `--accent-foreground` | claro | `145 80% 38%` / `150 30% 4%` | menta-viva `73 83.6% 78.4%` / ônix | accent-foreground / accent | 16,07 |
| `--accent-soft`, `--success-soft` | claro | `145 65% 92%` | menta `71 83% 83%` | primary-text / accent-soft | 16,68 |
| `--success` | claro | `145 85% 23%` | `80 90% 20%` | success / card; success / success-soft | 7,13; 6,30 |
| `--accent-solid` | claro | `145 78% 46%` | lima | on-accent / accent-solid | 15,94 |
| `--destructive` | claro | `0 74% 45%` | `10.4 80% 40%` (tom de texto da lava) | destructive / card; destructive-foreground / destructive | 6,02; 6,02 |
| `--card-ink` / `--card-ink-accent` | claro | `240 6% 10%` / `145 100% 50%` | ônix / lima | card-ink-accent / card-ink | 15,94 |
| `--chart-1` | claro | `145 80% 38%` | verde-profundo `158 78% 9%` | (gráfico; a lima some no branco) | — |

Pares novos no `npm run design:contraste` (02/12): `destructive / background`, `destructive / card`,
`sidebar-primary / sidebar-background`, `sidebar-ring / sidebar-background` (3:1) e
`sidebar-primary-foreground / sidebar-primary` (4,5:1), nos dois temas. Resultado: 206 pares, 0 reprovados,
0 exceções. Mudou também o "um destaque só" do claro: `--accent` (menta-viva) e `--chart-1` (verde-profundo)
deixam de ser iguais ao `--primary` (ônix), conforme o DS 2027; no escuro continuam todos lima.

**Correções após a revisão do Codex (02/12/2026).**

1. Portal de membros: o portal troca `--primary` mas herdava o `--primary-text` do painel. Com portal claro e
   painel escuro, `text-primary` ficava lima no branco (1,18:1). Agora `membros-experiencia.css` define
   `--primary-text` nos dois temas do portal: ônix no claro (18,87:1 no cartão branco, 18,15:1 no fundo, 17,75:1 no accent) e lima
   no escuro (14,97:1 no cartão, 16,03:1 no fundo, 14,15:1 no popover, 10,29:1 no accent). Vale para as quatro
   combinações portal × painel, porque o portal fixa o próprio valor.
2. Gráficos institucionais (série "Atual" do comparativo, radar de desempenho do relatório, primeira cor da
   paleta do `SourceDashboard`): saiu a lima fixa (1,18:1 no claro) e entrou `hsl(var(--chart-1))`, lima no
   escuro e verde-profundo no claro. Paletas de categoria/rede e cores de dado do cliente ficaram.
3. Impressão (`@media print`): `.bg-primary` é forçado a ônix; agora o texto dele (e de
   `.text-primary-foreground` dentro) é forçado a lima `#C4FF41`, nos dois temas (no escuro ficava ônix no ônix).
4. Finanças (`CashFlow.tsx`, `InvestorCapital.tsx`) voltaram ao original: são paletas de categoria (dado).
5. `--on-accent-muted` passou do oliva `#334110` para ônix `#111111` nos dois temas: texto sobre lima é sempre ônix.
6. `index.html`: borda da dica da tela de erro `rgba(0,255,102,0.35)` → `rgba(196,255,65,0.35)` (lima).

### Rodada 2 (02/12/2026, aprovada pelo Almir)

Aprovada às 16h41 ("Sim, mais verde-escuro"; "Sim, troca tudo"). Só cor. Detalhe completo, com cada HEX trocado:
`docs/design/PALETA-2027-MAPA.md`, seção "Rodada 2".

**1. Escuro mais verde.** O cartão passa a ser o próprio verde-profundo `#05291C` e a página, o verde-profundo
escurecido `#031911`; as outras superfícies sobem de degrau no matiz 158 com saturação alta.

| Token (escuro) | Antes (rodada 1) | Depois | Par medido | Razão |
|---|---|---|---|---|
| `--background`, `--sidebar-background` | `158 22% 6.5%` | `158 78% 5.5%` (#031911) | foreground / background; lima / background | 17,47; 15,40 |
| `--card` | `158 40% 9%` | `158 78% 9%` (#05291c) | foreground / card; muted-foreground / card; destructive / card | 15,01; 7,39; 4,77 |
| `--popover` | `158 34% 11%` | `158 74% 12%` (#083525) | popover-foreground / popover; muted-foreground / popover | 13,01; 6,41 |
| `--muted`, `--secondary`, `--sidebar-accent` | `158 30% 12%` | `158 68% 13.5%` (#0b3a29) | muted-foreground / muted; foreground / muted; primary-text / muted | 6,00; 12,18; 10,73 |
| `--border` / `--input` | `158 22% 16%` / `158 18% 21%` | `158 60% 19.5%` / `158 54% 23%` | (superfície) | — |
| `--muted-foreground`, `--sidebar-foreground` | `158 6% 66%` | `158 10% 68%` | sidebar-foreground / sidebar-accent | 6,00 |
| `--secondary-foreground` | `158 6% 84%` | `158 10% 84%` | secondary-foreground / secondary | 8,93 |
| `--accent-soft`, `--success-soft` | `108 32.6% 17.5%` | `126.2 41.1% 18.6%` (lima a 12% no cartão novo) | primary-text / accent-soft; success / success-soft | 9,46; 9,46 |
| Estados sobre o cartão | iguais | iguais | success; warning; info; destructive | 13,22; 9,49; 6,48; 4,77 |
| Estados sobre o suave | iguais | iguais | warning / warning-soft; info / info-soft; destructive / danger-soft | 8,61; 6,29; 5,23 |
| Cor da empresa "roxo" (escuro) | `262 92% 70%` | `262 92% 72%` | roxo: texto / card (reprovava 4,48) | 4,91 |

Acompanham o fundo novo: `SUPERFICIES_DO_TEMA.dark` (`aparencia.ts`), `theme-color`, tela de carregamento/erro e
`<noscript>` do `index.html` e os dois manifestos (`#0D0D0D` → `#031911`), o modo escuro do Correio
(`correio-tema.css`, theme-color `#0A1A14` → `#031911`) e o do portal de membros (`membros-experiencia.css`).
Cartão de tinta (gelo), `.ds-ink` e impressão não dependem do fundo e ficaram.

Pares novos no `npm run design:contraste`: `popover-foreground / popover`, `foreground / muted`,
`muted-foreground / popover`, `muted-foreground / secondary`, `primary-text / muted`,
`sidebar-foreground / sidebar-accent`, `sidebar-accent-foreground / sidebar-accent` (4,5:1) e
`donut-ciclo-1|2|3 / card`, `donut-ciclo-1 / donut-ciclo-2` (3:1). Resultado: **228 pares, 0 reprovados, 0 exceções.**

**2. Donut "Conteúdos do ciclo".** Sem violeta nem cinza de texto: tokens `--donut-ciclo-1/2/3` aplicados por
`.donut-ciclo`; os outros gráficos não mudam. Escuro: lima (13,22 no cartão), verde médio `158 45% 40%` (4,22 no cartão; 3,09 contra o trilho; revisão do Codex) e
gelo a meia-luz `220 8% 69%` (7,04); lima × verde médio 3,14. Claro: ônix (18,88), verde médio `158 44% 30%` (6,06)
e cinza do gelo `220 6% 57%` (3,24); ônix × verde médio 3,11. Três partes não cabem a 3:1 entre todas e com o cartão
ao mesmo tempo; o respiro entre as partes (mostra o cartão) separa cada par. O "Aguardando" em âmbar é o estado real
de arquivos pendentes de aprovação, não o donut: ficou.

**3. "Troca tudo".** Página de venda do E-mail (neon → lima; fundo ônix; blocos em verde-profundo; neutros do gelo;
lava no erro; ônix em cima da lima; o texto fraco subiu de 3,9:1 para 6,72:1), e-mails transacionais em HEX sólido
(cabeçalho ônix com filete lima, botão lima com texto ônix 15,94:1, caixa escura verde-profunda, destaque no branco em
verde-profundo 15,67:1, nunca lima; cobrança com tom de texto por estado), e-mail da proposta e o verde padrão do
editor de vídeo e do quadro animado (`#00ff66` → `#c4ff41`). Pares medidos no mapa.

### Correção de 02/12 (faixa lima)

Bug visto em produção (INF-13, print do Almir, tema escuro, admin): no quadro "Conteúdos" da Agenda editorial
(`/calendario`, aba Conteúdos), entre a barra ("Todos os clientes", "Filtros") e as colunas, uma faixa **lima na
largura toda** com um bloco ônix arredondado dentro. Era o aviso "N conteúdos aprovados pelo cliente prontos para
agendar" (`src/pages/EditorialCalendar.tsx`): ele usava `.ds-accent` (o cartão sólido na cor da marca) como faixa e o
botão "Agendar aprovados" era `bg-foreground text-background`. Dentro do `.ds-accent` o `--foreground` vira ônix e o
`--background` não muda, então no escuro o botão ficava ônix com texto verde-profundo (texto invisível). Com o verde
antigo era o mesmo desenho, mas a lima 2027 deixou a faixa gritando.

Regra que sai daqui: **lima é detalhe ativo (botão, item ativo, ponto, borda, ícone), nunca faixa, aviso largo nem
fundo de linha de lista.** Aviso e faixa usam a superfície (`bg-card` com borda; `bg-muted` no poço). O `.ds-accent`
continua só para o cartão de destaque, no máximo um por fileira.

| Onde | Antes | Depois | Motivo |
|---|---|---|---|
| `EditorialCalendar.tsx` faixa "aprovados prontos para agendar" | `.ds-accent`; ícone `bg-foreground/10`; botão `bg-foreground text-background` | `border border-border bg-card`; ícone `bg-accent-soft text-primary`; botão `botao.primario` (lima com ônix no escuro, ônix com lima no claro) | A faixa enorme e o texto invisível do botão |
| `--accent` escuro (`index.css`) | `78.6 100% 62.7%` (lima) / texto ônix | `158 55% 19%` (#164B38) / texto `0 0% 98%` | É hover/foco/seleção de item de command, menubar, context-menu, navigation-menu, toggle e do calendário: lima pintava a linha inteira |
| `--accent` claro | `73 83.6% 78.4%` (menta-viva) / texto ônix | `82.9 72.4% 94.3%` (menta suave #F3FBE6) / texto ônix | Mesmo motivo |
| `CartaoDoDiaPrioritario.tsx` (fora do dia) | `bg-accent-soft` (menta larga no claro) | `border border-border bg-card` | Aviso largo; a lima fica no ícone. No próprio dia segue o `.ds-accent` |
| `email-landing.css` `.el-nota-boa` | `#eaf8b0` (menta) | `#f3fbe6` (menta suave) | Aviso na largura da carta |
| `Clients.tsx` ponto "standby" | `bg-accent` | `bg-accent-solid` | O ponto sumiria com o accent sutil; mantém a lima |
| `TimelinePage.tsx` selo "review" | `bg-accent/10 text-accent` | `bg-accent-soft text-primary` | No claro o texto menta-viva no branco não lia |

Contraste (`npm run design:contraste`): `accent-foreground / accent` 9,91 (escuro) e 17,76 (claro); pares novos
`popover-foreground / accent` (9,91; 17,76) e `muted-foreground / accent` (4,88; 6,69). **232 pares, 0 reprovados,
0 exceções.** `src/test/contraste-tokens.test.ts` agora trava o `--accent` sutil (não pode voltar a ser a lima).

Ficaram de propósito (a varredura acusa, mas é destaque): cartões `.ds-accent` e `bg-accent-solid` únicos por fileira
(Dashboard, Clientes, Financeiro, Mesas, Vendas, Escritório, "Aprovações pendentes" e "Próximo passo" do cliente),
barra de progresso 100% (Equipe), o pastel de etapa dos cartões "Publicado" do quadro (`bg-success-soft`, menta no
claro, como âmbar e azul nas outras etapas), a mensagem nova do mockup do E-mail (`#f3fbe6`). A cor da empresa do
produto (`variaveisDaCor`, `aparencia.ts`) ainda põe o tom forte no `--accent`; fica para um lote do produto.

## 1. Tokens

| Token | Valor | Uso |
|---|---|---|
| `--background` | `0 0% 5%` | Fundo da página. Nível 0. |
| `--card` | `0 0% 10%` | A única superfície elevada (Painel). Nível 1. |
| `--muted` | `0 0% 13%` | Poço dentro de um painel, faixa segmentada, esqueleto. Nível 2. |
| `--border` | `0 0% 17%` | Borda de painel e divisória fina. |
| `--primary` | verde da marca | Ação principal, etapa aberta, foco. Nunca fundo de área grande. |
| `--radius` | `0.75rem` | `rounded-lg` 12 px (painel), `rounded-md` 10 px (botão, campo), `rounded-sm` 8 px. Era 20 px. |
| Sombra | quase nenhuma | Só em popover/janela (já no shadcn). Painel não tem sombra. |

Três níveis de superfície, no máximo: fundo, painel, poço. Nada além disso.

Classes prontas em `src/components/sistema/estilos.ts`: `texto`, `conversa`, `campo`, `campoTexto`, `botao`,
`superficie`, `foco`, `etiqueta`, `larguraDaMesa`, `juntar`, `toqueCompacto` e, desde 28/09 (frente L0),
`espaco`, `lista`, `rolagem` e `ESCALA_DE_FONTE`. As regras em código (funções puras que o teste de catraca
usa e que qualquer teste de tela pode usar) ficam em `src/components/sistema/regras.ts`.

**Barras de rolagem** (28/09): quase invisíveis no painel inteiro (`src/index.css`, bloco "Barras de rolagem
quase invisíveis": fina, cor da letra a 7%, 18% com o mouse em cima). Nunca pintar barra de rolagem por tela.

`juntar` resolve conflito do Tailwind (tailwind-merge): a classe que vem depois vence, então
`juntar(botao.secundario, "h-8")` fica com 32 px (antes o `h-9` da base vencia pela ordem do CSS). Diferença
do padrão: trocar o tamanho da letra não apaga o `leading-*` anterior (os tamanhos do painel são arbitrários
e não trazem altura de linha).

## 2. Tipografia (escala fechada: 11, 12, 13, 14, 15, 20 e 24 px)

| Papel | Classe | Tamanho |
|---|---|---|
| Título da página | `texto.tituloPagina` | 20 px semibold, tracking -0.01em |
| Título de seção | `texto.tituloSecao` | 15 px semibold |
| Rótulo | `texto.rotulo` | 12 px medium, cinza |
| Corpo | `texto.corpo` | 13 px |
| Auxiliar | `texto.auxiliar` | 12 px cinza, uma linha |
| Etiqueta (novo) | `texto.etiqueta` | 11 px medium: contador, legenda miúda, pastilha. O menor tamanho do painel |
| Número (novo) | `texto.numero` | 24 px semibold, `tabular-nums`: KPI, total de destaque |
| Conversa | `conversa.mensagem` | 14 px com linha 1,6: só conversa com agente (seção 9) |

A escala é **fechada** (`ESCALA_DE_FONTE` em `estilos.ts`): nada fora dela. Sem CAIXA ALTA em subtítulo novo.
Números com `tabular-nums`.

**Tabela de troca (de/para).** Cada lote troca só nos arquivos dele; ninguém troca fonte em massa fora do lote.
Fonte vem depois de texto explicativo, cartões e rolagem (prioridade do dono em 28/09).

| Hoje | Vira | Observação |
|---|---|---|
| `text-[9px]`, `text-[10px]`, `text-[10.5px]` | `text-[11px]` / `texto.etiqueta` | 11 px é o piso |
| `text-[11.5px]` | `text-[12px]` / `texto.auxiliar` | |
| `text-[12.5px]` | `text-[12px]` (apoio) ou `text-[13px]` (corpo) | pelo papel do texto |
| `text-[13.5px]` | `text-[13px]` (ou 14 px se for conversa) | |
| `text-[16px]`, `text-[17px]`, `text-[18px]` em título | `texto.tituloSecao` (15) ou `texto.tituloPagina` (20) | |
| `text-[18px]`, `text-[22px]`, `text-[28px]`, `text-[34px]` em número | `texto.numero` (24) | |
| `text-xs` | `text-[12px]` | |
| `text-sm` | `text-[13px]` | |
| `text-base` | `text-[13px]` (corpo) ou `text-[14px]` (conversa) | |
| `text-lg`, `text-xl` em título | `texto.tituloSecao` / `texto.tituloPagina` | |
| `text-2xl` ou maior em número | `texto.numero` | |

Ficam como estão (contratos de teste): a pastilha `text-[11px]` de `execucao-areas-recolhiveis.test.ts:111` e os
14 px da conversa (`ui-recolher-e-conversa.test.tsx`). Dentro do próprio sistema, só `PainelDoAgente` (12,5 para
12 px) e `AreaDeTrabalho` (13,5 para 13 px) foram trocados. Ainda há 12,5 px no balão do "?", em `conversa.apoio`
e na faixa do `SeletorCompacto`; 10,5 e 11,5 px nas `Etapas`, no `SeletorDeMesa` e na lista do `SeletorCompacto`;
16 e 18 px na `FaixaDeNumeros`. Eles entram na troca quando o lote da tela que depende deles medir o efeito.

## 3. Espaçamento, grade e larguras

- Escala de 4/8: 4, 8, 12, 16, 20, 24, 32. Dentro de painel: 16 (celular) e 20 px.
- **Ritmo de espaço** (`espaco` em `estilos.ts`, 28/09). O espaço é o que separa, não a caixa:

  | Token | Classes | Uso |
  |---|---|---|
  | `espaco.pagina` | `min-w-0 space-y-6` | entre os blocos grandes da página (cabeçalho, barra, seções): 24 px |
  | `espaco.colunas` | `grid min-w-0 items-start gap-x-8 gap-y-7` | seções abertas lado a lado: 32 px entre colunas, 28 px entre linhas (o da Central) |
  | `espaco.grade` | `grid min-w-0 gap-4` | itens de grade que são uma coisa (mídia, criativo, oferta): 16 px |
  | `espaco.grupos` | `grid min-w-0 gap-x-6 gap-y-5` | grupos de funções: 24 px entre colunas, 20 px entre linhas |
  | `espaco.interno` | `p-4 sm:p-5` | respiro interno de um Painel ou item |

  O plano pedia 20 px entre blocos. Com as seções abertas (sem caixa), 20 px deixava os blocos colados, e a
  Central aberta já estava em 24 e 28 px. Por isso ficou 24.
- Mesa: a área de trabalho usa a tela toda até **1760 px** (`larguraDaMesa`), com os gutters do painel
  (16 px no celular, 24 px de 768 para cima). Nada de coluna estreita no meio.
- Colunas: grade (`grid`) com `minmax(0,1fr)`; todo filho de grade/flex com `min-w-0`.
- Lateral de agente: 320 px (1024), 360 px (1280), 400 px (1440).

### Faixas (breakpoints)

| Faixa | Largura | Tailwind |
|---|---|---|
| Celular | < 640 | base |
| Tablet | 640 a 1023 | `sm:` / `md:` |
| Notebook | 1024 a 1439 (1280x720, 1366x768) | `lg:` / `xl:` |
| Desktop | >= 1440 | `desk:` (novo; não misture `desk:` e `2xl:` no mesmo elemento) |

## 4. Hierarquia: uma superfície por nível

- **Nada de cartão dentro de cartão dentro de cartão.** Seções se separam por espaço e por uma linha fina
  (`border-t border-border`), não por caixas.
- `Painel` só quando o bloco precisa se destacar (formulário que é o assunto, lista que é uma coisa só,
  calendário, cartão de mídia). Dentro do painel: divisória ou poço (`superficie.poco`), nunca outro painel.
- Grupos recolhíveis viram lista com divisória (ver `Hub` em `ContextoHub.tsx`).

### 4.0 A regra final do dono (28/09)

Depois de várias idas e voltas no mesmo dia, nas palavras dele: "a interface tá bonita, tá tudo funcionando,
gosto do jeito que tá; a única coisa é ser menos poluído".

- **Menos poluído, no painel inteiro.** Não é redesenho: é tirar o excesso sem tirar função.
- **Dashboard intocado.** `/dashboard` (`AdminDashboard.tsx` e `src/components/dashboard`) já foi validado:
  nenhum lote mexe nele.
- **Tudo recolhe** (4.3): cada seção, bloco e área recolhe e volta com um controle pequeno.
- **Laterais recolhem para o lado** (4.3): agente e listas laterais viram uma tirinha fina.
- **Explicação sempre no "?"** (seção 5): na tela só o título e, no máximo, uma linha de estado.
- **Cartão só onde tem função** (4.1). Seção não vira cartão.
- **Fundo liso e barras de rolagem quase invisíveis** (4.1 e seção 1).

### 4.1 Fundo e cartões (28/09, pedido do dono)

- **Fundo liso** nos dois temas. Nada de grade, manchas ou gradiente atrás do conteúdo: no claro deixava
  a tela com cara de suja e, no escuro, as seções pareciam transparentes. Claro: `--background` cinza-gelo
  com cartão branco por cima; escuro: 5% com cartão a 10%.
- **Seção é aberta, nunca caixa.** Título, conteúdo e espaço; quando precisa, uma divisória fina. Dono, 28/09,
  depois de ver a Central em cartões: "não precisava; era só organizar melhor. Você criou um monte de
  containers, caixas, cartões… ficou parecendo que tudo está encaixotado, antigo, feio". A regra antiga
  ("telas com 2+ colunas: cada seção num cartão") está **revogada**. Seções lado a lado: `GradeDeSecoes`
  (ritmo de `espaco.colunas`), sem caixa.
- **Cartão só onde tem função**, nas palavras dele: "onde precisar, ter cartões e contêineres; você coloca
  onde precisa; onde não precisa, não coloca".
  - **Com cartão:** item de grade ou mídia (foto, criativo, oferta), formulário que é o assunto da tela,
    janela, painel flutuante, lista que é uma coisa só. Use o `Painel` ou `superficie.painel`.
  - **Sem cartão:** seção de página, grupo de funções, cabeçalho, barra de controles.
  - Na dúvida entre caixa e aberto, escolha aberto.
- `<Secao cartao>`: **não usar para seção**. A prop fica só para exceção pedida pelo dono.
- **Cartão, quando existe, é sólido** (`bg-card`). Nada de `bg-card/40`, `/50` ou `/60` em bloco de conteúdo;
  translúcido só em estado de passar o mouse, chip sobre foto, barra fixa ou vazio tracejado.
- **Lista moderna** (`lista` em `estilos.ts`, estilo Linear/Vercel): sem caixa por linha e sem traço duro.
  `ul` com `lista.aberta` (`-mx-2`, o texto alinha com o título); cada linha com `lista.linha` (canto, respiro
  e `hover:bg-muted/40`); a linha em destaque ("de hoje") com `lista.destaque` (verde bem leve, sem faixa
  lateral). Quando a lista precisa de separação, `lista.divisoria` (traço a 50%).
- A catraca (`src/test/padrao-visual-catraca.test.ts`) conta os cartões feitos à mão para **baixar**: cartão
  sem função sai (vira seção aberta); cartão com função passa a usar o `Painel` ou `superficie.painel`.

### 4.2 Organização e respiro (28/09, pedido do dono)

- **Título de seção numa linha só.** Nunca quebra; se faltar espaço, reticências. O resumo do bloco
  recolhido vai na linha **de baixo**, não ao lado espremendo o título. Armadilha medida em 28/09: margem
  negativa (`-ml-1`) no botão do título tira a mesma medida da largura calculada e o título corta com
  espaço sobrando; para alinhar, use `relative -left-1`.
- **Nada espremido numa linha só.** Uma barra de controles tem no máximo **duas linhas organizadas**; se
  ainda não couber, o resto vai para um **seletor lateral ou menu "..."**. Nunca uma terceira fileira.
- **Nada de linha nova para um seletor pequeno** (ex.: "Pautas do mês | Arte rápida"): ele entra numa
  barra que já existe.
- **Agrupar antes de empilhar.** Área com muitas funções (ex.: direção do Estúdio: foto, referência, link,
  arquivo, logo, gerador) vira grupos com título curto, em grade alinhada, com espaço entre os grupos e
  controles do mesmo tamanho; o secundário de cada grupo vai num "...".
- **Escolha entre poucas opções de tamanho/formato**: seletor compacto, não fileira de botões grandes.
- **Tirar poluição nunca é tirar função.** Toda função continua lá, só mais organizada.
- **Rolagem**: uma por região, nunca rolagem dentro de rolagem, nada cortado sem poder rolar.
- Componentes (seção 15): `BarraDeControles` (duas linhas; a de filtros que não cabe vira "Filtros (n)"),
  `MenuMais` (o "..."), `GrupoDeFuncoes` + `GradeDeGrupos` (agrupar com título curto e respiro, sem borda
  nem fundo) e `GradeDeSecoes` (seções abertas lado a lado).

### 4.3 Tudo recolhe (28/09, pedido do dono)

"Tudo tem que ter o negócio de recolher, bem minimalista, pouquinho, fechado."

- **`Secao` e `Painel` com título em texto já nascem recolhíveis** (abertos). O controle é uma setinha
  pequena antes do título ("Recolher"/"Mostrar"); clicar no título também alterna. A escolha fica guardada
  por pessoa, rota e chave. Chave automática: `auto:<rota>[:<cliente do ?client=>]:<título sem acento>`
  (`useChaveDeRecolher` em `TituloRecolhivel.tsx`), lida no momento de montar.
  - `recolher="<chave>"`: chave escolhida pela tela (ponha o cliente nela quando o cliente não está no
    endereço). Nesse modo o título inteiro é o botão (contrato antigo).
  - `recolher={false}`: não recolhe (bloco que não pode sumir).
  - Título que é elemento (não texto) não ganha chave automática: passe `recolher`.
  - Seção repetida numa lista (o mesmo título para cada item): passe `recolher` com o id do item; a chave
    automática é por título, e todas as seções de mesmo título na mesma tela recolheriam juntas.
  - Recolhido: fica o título e, embaixo, o `resumo` (ou a `descricao`, que é estado).
  - O padrão é aberto: nada some sozinho, e os testes que procuram o conteúdo continuam vendo. A setinha
    se chama "Recolher"/"Mostrar" (não leva o título no nome), então não muda o nome dos botões da tela.
- **Bloco que não é `Secao` nem `Painel`** (cabeçalho feito à mão): `TituloRecolhivel` + `useRecolhido(chave)`,
  ou vira `Secao`.
- **Laterais recolhem para o lado** (`AreaDeTrabalho`, de 1024 px para cima): recolhida, a lateral vira uma
  tirinha de 32 px (ícone, nome em pé, sem caixa, só um traço fino à esquerda) e a principal ganha a largura.
  O botão de recolher é o do `CabecalhoDoAgente`; lateral sem ele ganha um botão pequeno no vão entre as
  colunas (nunca por cima do conteúdo). A escolha fica guardada por área (`memoria`). No celular nada muda
  (botão flutuante e gaveta).

### 4.4 Pop-up e biblioteca abrem no centro, nunca na lateral (30/09, pedido do dono)

"Biblioteca abrir no padrão central e não na lateral, e qualquer pop-up assim abrir tudo no centro e não na
lateral."

- **Todo pop-up é `JanelaCentral`** (`src/components/sistema/JanelaCentral.tsx`): biblioteca, ficha, detalhe,
  lista de apoio, configuração, agente aberto por botão. No meio da tela a partir de 640 px; no celular ocupa
  a tela inteira (centralizada, sem subir de lado).
- Larguras: `sm` 440, `md` 560, `lg` 720, `xl` 960 e `tela` (quase a tela toda: biblioteca grande, editor).
- Cabeçalho fixo com título numa linha, "?" (`ajuda`) e Fechar; `descricao` é só estado curto; faixa extra
  (abas, progresso, filtro) em `abaixoDoTitulo`. Rodapé opcional com as ações.
- **Uma rolagem**: o corpo rola (`corpo="rola"`, altura até 88% da janela). Quando quem está dentro já rola
  sozinho (conversa de agente, `RegiaoRolavel` com memória), `corpo="fixo"`: a janela ganha altura definida e
  o corpo não rola. Nunca `h-[calc(100vh…)]`: a altura sai de `vh` com `dvh` por cima (`supports-[height:1dvh]`)
  e, no celular, de `fixed inset-0`.
- Foco preso dentro, Esc fecha, o foco volta para quem abriu (Radix Dialog). O aviso (Desfazer) continua
  clicável com a janela aberta.
- **Proibido em `src/`**: `Sheet`/`SheetContent` (qualquer `side`), `Drawer` do vaul e painel `fixed right-0`/
  `left-0` que abre por cima. O teste de contrato `src/test/janela-central.test.tsx` falha se aparecer um fora
  da lista fechada de exceções.
- **Exceções (não são pop-up)**: o agente fixo na lateral das mesas (`AreaDeTrabalho`, `PainelDoAgente`) e a
  gaveta dele no celular; o menu de navegação lateral do Ciclo no celular (`AdminCiclo.tsx`, a única
  `SheetContent`); o menu do app no celular (`AppLayout`, que já abre embaixo da barra); `Popover`,
  `DropdownMenu`, `Tooltip` e o "?" ancorados no botão; a paleta do Canvas da Mesa Foto (encosta na paleta
  para não cobrir as fotos); a lista de conversas dentro do Studio. Os primitivos `ui/sheet.tsx`,
  `ui/drawer.tsx` e `ui/sidebar.tsx` ficam só como definição.
- `JanelaDoCelular` (sobe de baixo no celular, no meio de 640 px para cima) continua para janelas curtas de
  ação; tela nova prefere a `JanelaCentral`.

## 5. Texto: menos, sempre

Dono, 28/09: "esse negócio de explicando, coloca um ponto de interrogação e já era".

- Página, aba, seção, conteúdo e ação mostram **só o título curto**. Todo subtítulo explicativo, parágrafo e
  texto extra embaixo de título vai para o **"?"** ao lado do título (`ajuda` em `CabecalhoDePagina`, `Secao`,
  `CabecalhoDeSecao`, `Painel`, `GrupoDeFuncoes`; ou `AjudaRecolhida`: passa o mouse no computador, toca no
  celular). Nada de parágrafo explicativo fixo. Na tela fica, no máximo, uma linha de **estado** curta.
- Auditoria: em desenvolvimento (`npm run dev`), `CabecalhoDePagina`, `CabecalhoDeSecao`/`Secao` e `Painel`
  avisam no console quando a `descricao` tem cara de explicação (mais de 60 caracteres ou frase com ponto):
  `avisarSeForExplicacao` em `AjudaRecolhida.tsx`. Não muda a tela nem a produção.
- Linha auxiliar é **estado** (contagem, data, "3 de 9 completos"), em uma linha. Não é explicação.
- Não repetir o que a barra já mostra (o nome do cliente está na casca: o título é "Contexto", não
  "Contexto de Fulano").
- Frases curtas, sem travessão, sem exclamação.

## 6. Botões e ações

- **Um primário por área** (`botao.primario`). O resto: `secundario` (borda) ou `discreto` (texto).
- **Botão sozinho não ocupa uma linha**: ações vão na linha do título da seção/página (à direita). No
  celular, ícone ou menu "...", na mesma linha.
- Ícone sozinho: `botao.icone` e sempre `aria-label`.
- Ícone com texto que no celular vira só ícone: `BotaoComIcone` (ou `RotuloLargo` dentro de um botão/link).
- Área de toque: abaixo de 768 px todo botão e link tem 44 px de altura mínima (`src/styles/responsive.css`),
  menos os compactos do sistema (classe `toque-compacto`, que já vem em `botao.*`, `SeletorCompacto`,
  `Etapas`, `SeletorDeMesa` e no "?"; ou atributo `data-compacto`): esses ficam no tamanho desenhado e ganham
  os 44 px por um pseudo-elemento invisível. Botão pequeno feito à mão: some `toqueCompacto` ou `data-compacto`.
- `BarraDeAcoes` para resumo + ações; `fixa` gruda no pé em formulário longo.

## 7. Navegação

- **Mesas**: `CascaDaMesa` (cabeçalho fino) com `SeletorDeMesa` ("Mesa ▾"), seletor de cliente, marca,
  etapas, ações e tela cheia. A fileira antiga "Mesa · Mesa Ads · ..." saiu.
- **Etapas/abas principais**: `Etapas` (sublinhado verde, número opcional, nunca corta o texto; no
  celular rola para o lado por dentro).
- **Navegação secundária e filtros**: `SeletorCompacto`. Até 4 opções = segmentado; mais de 4 = um
  seletor com ícone (lista). Ex.: Mesa Foto "Biblioteca, Modelos, Clones, Book, Canvas" e, na Biblioteca,
  "prompts, referências, produto, alimento, serviço..." viram um seletor.
- **Lista única das mesas**: `MESAS` em `src/components/mesa-foto/TrocaDeMesas.tsx` (nome, ícone,
  descrição, caminho). Mesa nova é uma linha lá. A linha da Mesa Edição (`/mesa-edicao`) está pronta no
  comentário, para entrar quando a rota existir.
- **Lançador** (`src/components/lancador/Lancador.tsx`, regras em `src/lib/lancador.ts`): um botão só para
  agente Aceleriq (voz e IA), "Ajuda: como fazer nesta tela", tour e atalhos. O cliente vê só o "?".
  Mora **nas barras, nunca flutuando**: de 768 px para cima, ícone na barra do topo (ao lado da busca);
  no celular, item da barra de baixo. O menu abre preso à barra. Alt+A abre o agente e "?" a ajuda (só a
  variante da largura atual responde). Nada de botão flutuante novo sobre o conteúdo: ação de tela vai na
  linha do título ou na barra.

## 8. Área de trabalho e rolagem

Dono: "o agente tem que ficar fixo; rolar um lugar não rola tudo; sempre separadinho".

- `AreaDeTrabalho`: de 1024 px para cima ocupa a altura da janela abaixo do cabeçalho (medida em px por
  JS, sem `dvh`, que o Safari 11 não tem; recalcula ao redimensionar, girar e ligar a tela cheia). Cada
  região rola sozinha; a página não rola junto (o body ganha `data-area-de-trabalho` e o CSS tira o recuo
  de baixo e tira o botão de ajuda de cima do campo do agente).
  - principal: rola por dentro (`RegiaoRolavel`), ou `principalRolavel={false}` e a aba põe a
    `RegiaoRolavel` só na lista longa (ex.: Entrega).
  - lateral: o agente, parado. Recolhível (lembra no navegador). `nasceRecolhida` começa recolhida enquanto
    a pessoa não escolheu (Canvas). Abrir de fora: `abrirLateralDaArea()` ou a prop `pedidoDeAbrir`.
  - **Celular e tablet: a página rola normal** (nada de caixa com rolagem própria prendendo o dedo) e o
    agente vira botão flutuante que abre em tela cheia (gaveta, fica montada: a conversa não se perde).
    Botão flutuante reserva o fim da página (`useReservaFlutuante`): rolando até o fim, nada fica por baixo dele.
- `RegiaoRolavel`: `modo="lg"` (padrão) só rola por dentro de 1024 para cima; `modo="sempre"` só em caixa
  de altura fixa em toda largura (conversa, janela). Sombra sutil em cima/embaixo quando há mais.
  `overscroll-behavior: contain`. Com `memoria`, **guarda a posição** (trocar de etapa, reabrir, dado
  novo chegando e esqueleto encolhendo não jogam para o topo; vale também sair e voltar). Trocar para uma
  chave sem posição guardada volta ao topo antes da pintura. O elemento que rola é `relative` (prende o que é
  absoluto lá dentro, como o select escondido do Radix, que esticava a página).
- Sticky só dentro da própria região. Nada grudado no topo por cima do conteúdo.
- **Regra de rolagem em código** (28/09): `max-h-[..] overflow-y-auto` sem prefixo dentro da página prende o
  dedo no celular. Use `rolagem.curta` / `rolagem.lista` / `rolagem.longa` de `estilos.ts`
  (`lg:max-h-[300|420|560px] lg:overflow-y-auto lg:overscroll-contain`: só rola por dentro de 1024 px para
  cima) ou a `RegiaoRolavel`. `rolagem.janela` (`max-h-[60vh]`) só em janela, popover ou gaveta. A regra é
  `rolagemPresaNoCelular` em `regras.ts`, e a catraca conta.
- **Nenhuma altura fixa `calc(100vh-Npx)` em área de trabalho** (28/09, dono: "nenhum espaço sobrando e nada
  cortado"): na tela cheia sobra faixa embaixo e, no modo normal, corta. Use `AreaDeTrabalho` ou
  `useAlturaQueCabe(ativo)` (mede de onde a área começa; null abaixo de 1024 px; mede de novo em resize,
  tela cheia, modo foco e depois das fontes). Janela e popover podem usar a altura da janela. A catraca conta
  `h-[calc(100vh` e `max-h-[calc(100vh` fora de janela.
- **A área vai até o fim da janela** (28/09): respiro de 12 px embaixo e nada mais. Principal e lateral sem
  recuo de baixo (o `lg:pb-24` e o `lg:pb-14` antigos reservavam lugar para o lançador que flutuava: deixavam
  ~60 px vazios embaixo do agente e faziam barra `sticky bottom-0` da aba parar 96 px acima do fim). A área
  mede de novo quando o cabeçalho da mesa muda de altura depois de montar (ResizeObserver no corpo e no
  cabeçalho, quando o navegador tem) e o piso é 300 px (440 cortava em 1345x602). Medido na demonstração em
  1280x720, 1345x602, 1366x768 e 1920x1080, cabeçalho em 1 e 2 linhas (também chegando depois) e tela cheia:
  área, lateral, região principal e barra sticky terminam em `innerHeight - 12`, sem rolagem da página.
- `scroll-mt-*` grande (para o cabeçalho da página) vira `lg:scroll-mt-4` dentro de região.

## 9. Agentes

`PainelDoAgente`: cabeçalho fixo (ícone, nome, uma linha, "?", recolher/fechar), topo fixo opcional
(modos), **mensagens rolando por dentro**, avisos fixos, **compositor fixo embaixo** (atalhos, campo,
microfone, enviar). Peças avulsas para agentes grandes: `CabecalhoDoAgente`, `MensagensDoAgente`,
`CompositorDoAgente` (o Agente do mês usa as peças dentro da janela grande; o diretor do Estúdio usa as
mesmas peças dentro da coluna dele, sem mudar comportamento).

Texto da conversa (dono, 28/09: "muito curtinho, não consigo ler"): 14 px com linha 1,6 em todo agente.
`TextoDoAgente` já nasce assim; o balão é `BalaoDaConversa de="usuario" | "agente"` (ou `conversa.balao` +
`conversa.doUsuario`/`conversa.doAgente` de `estilos.ts`); apoio dentro da conversa (vazio, lendo) é
`conversa.apoio`; o campo de digitar dentro do `CompositorDoAgente` fica em 14 px sozinho.

## 10. Formulários

- Rótulo **em cima**, altura única de campo (36 px, `campo`), apoio em uma linha embaixo, erro no lugar
  do apoio (`CampoDeFormulario` liga `id`, `aria-describedby`, `aria-invalid`).
- `GrupoDeCampos`: 2 colunas no computador, 1 no celular (3 com `colunas={3}` de 1024 para cima).
- Ajuda longa do campo: `ajuda` (o "?").

## 11. Estados

- **Vazio** (`EstadoVazio`): ícone discreto, título curto, uma linha, a ação que resolve. `compacto` dentro de listas.
- **Carregando** (`Carregando`): esqueleto **na região**, com a forma do que vem (`lista`, `grade`, `aba`).
  Nunca tela inteira bloqueada; nunca spinner solto no meio do nada.
- **Erro** (`EstadoDeErro`): o que houve em uma frase e "Tentar de novo".
- **Não trava**: ação longa roda sem congelar (botão com estado, cronômetro); o resto da tela segue usável.
- **Nada pisca**: esqueleto só na primeira carga (depois, dado velho fica na tela enquanto relê); nada
  alterna sozinho; imagem não some e volta; medidas só mudam quando mudam de verdade (a área nasce na altura
  certa, antes da pintura).

## 12. Estado que não se perde

`useEstadoDaTela(chave, inicial, { validar, esperaMs, rota })`: `useState` que lembra, por usuário + rota + chave
(ponha o cliente na chave). `rota` fixa a rota (página que troca de endereço sem desmontar, como o Comercial:
`useEstadoDoComercial` é só isso com `rota: "/comercial"`). Etapa/aba interna, filtros, seleção, rascunho de texto (grava com respiro de 300 ms),
posição de rolagem (via `RegiaoRolavel memoria`). Armazenamento com try/catch (Safari privado segue
funcionando sem lembrar). Vence em 30 dias. O que já vai para o servidor continua indo.

A Central tem uma versão anterior da mesma ideia (`src/components/central/useEstadoDaTela.ts`, prefixo
`tela:v1:`, com `useRolagemDaTela`). Ela continua lá de propósito: trocar agora mudaria o formato guardado e
apagaria o que a equipe já tem salvo. Tela nova usa o do sistema; quem redesenhar a Central migra com leitura
do formato antigo.

Na Mesa: parte aberta e modo do agente no Contexto, rascunho do agente de contexto e do agente do mês,
rolagem do Contexto, do Mês e da lista de Entrega. Etapa e mês já moram no endereço e em "onde parou".

## 13. Listas, tabelas e mídia

- Lista: linhas com divisória (`divide-y`), sem caixa por linha. Ação da linha à direita.
- Tabela: cabeçalho com `texto.rotulo`, números à direita com `tabular-nums`; no celular vira lista.
- Cartão de mídia: a imagem manda (sem moldura extra), legenda em uma linha, ações no hover (e sempre
  visíveis no celular). Proporção por `padding-bottom` (sem `aspect-ratio`). Nunca escurecer foto.

## 14. Compatibilidade (Safari 11 / Chrome 64)

Sem `gap` em flex (só em grid: use margem / `space-x` / `[&>*+*]:ml-2`), sem `aspect-ratio`, `:has`,
`min()/max()/clamp()` em classe arbitrária, lookbehind, `\p{}`, grupo nomeado, `.at()`, `Object.hasOwn`.
Sem `dvh/svh` como única medida. Sem ResizeObserver obrigatório (MutationObserver + resize).

## 15. Componentes (API)

| Componente | Props principais |
|---|---|
| `CascaDaMesa` | `mesa`, `titulo`, `clientId`, `marcaId?`, `cliente`, `marca?`, `etapas?`, `acoes?`, `telaCheia`, `abaixo?`, `etapasEmLinhaPropriaAte?: "xl" \| "2xl"`, `className?`, `children` |
| `SeletorDeMesa` | `atual`, `clientId`, `marcaId?`, `className?` (Alt+M abre; 1 a 9 escolhe) |
| `Etapas` | `itens: {valor, rotulo, dica?, contador?, destaque?, icone?, dados?, feita?, fechada?}[]`, `valor`, `onEscolher`, `rotulo` (aria-label), `numerar?`, `depois?`. `feita`: check pequeno no lugar do número (mesma largura) e ", concluída" para o leitor de tela. `fechada`: apagada e `aria-disabled`, sem `disabled` (o clique chega para a tela explicar por que não abre; continua nas setas) |
| `SeletorCompacto` | `opcoes: {valor, rotulo, icone?, contador?, descricao?, desativada?}[]`, `valor`, `onEscolher`, `rotulo`, `icone?`, `modo?`, `listaQuandoNaoCabe?` (o segmentado vira lista sozinho quando algum rótulo corta ou a faixa passa da borda; medido antes da pintura; ao alargar tenta de novo), `larguraTotal?` |
| `AreaDeTrabalho` | `children` (principal), `lateral?`, `rotuloDaLateral?`, `iconeDaLateral?`, `larguraDaLateral?: "padrao" \| "larga"`, `principalRolavel?`, `rotuloDoPrincipal?`, `memoria?` (lateral recolhida), `memoriaDaRolagem?`, `nasceRecolhida?`, `pedidoDeAbrir?` (muda a cada pedido). Função `abrirLateralDaArea()` abre de qualquer lugar (computador: tira do recolhido; celular: abre a gaveta). Recolhida, a lateral é uma tirinha de 32 px; lateral sem `CabecalhoDoAgente` ganha o botão pequeno no vão (4.3) |
| `useAlturaQueCabe` | `(ativo)` devolve `{ ref, altura, medir }`: altura em px que cabe na janela a partir de onde o elemento começa (null abaixo de 1024 px ou com `ativo` falso). Use `style={{ height: altura }}`; nunca `h-[calc(100vh-Npx)]` |
| `RegiaoRolavel` | `modo?: "lg" \| "sempre"`, `rotulo?`, `memoria?`, `sombras?`, `sobre?: "fundo" \| "cartao"`, `className?`, `classeDeFora?`, `onScroll?`, ref = o elemento que rola |
| `PainelDoAgente` | `titulo?`, `descricao?`, `icone?`, `acoes?`, `topo?`, `avisos?`, `compositor?`, `refDasMensagens?`, `rotuloDasMensagens?`, `semMoldura?`, `children` (mensagens) |
| `Secao` | `titulo?`, `descricao?` (estado), `acao?`, `ajuda?`, `divisoria?`, `nivel?`, `id?`, `data-*`. As ações quebram por dentro no celular (o título guarda 96 px). **Tudo recolhe** (4.3): com título em texto já nasce recolhível (setinha pequena, chave automática); `recolher="<area>:<bloco>:<cliente>"` escolhe a chave (o título vira o botão); `recolher={false}` desliga; `resumo?` (à vista recolhida; sem ele, a `descricao`), `recolhidaDeInicio?`. `cartao`: não usar para seção (4.1) |
| `CabecalhoDeSecao` | só o cabeçalho da Secao: `titulo?`, `descricao?`, `acao?`, `ajuda?`, `rotuloDaAjuda?`, `nivel?`, `icone?`, `truncar?`, `classeDoTitulo?`, `recolher?: { recolhido, onAlternar, resumo? }`, `className?`, `data-*`. Os cabeçalhos das mesas (`CabecalhoDaParte` da Mesa Ads, `CabecalhoDaEtapa` da Publicidade, `Cabecalho` dos Roteiros) usam este |
| `Painel` | `titulo?`, `descricao?`, `acao?`, `ajuda?` (o "?" ao lado do título; some na impressão), `rodape?`, `semEspaco?`, `as?`, `recolher?: string \| false`, `resumo?`, `recolhidoDeInicio?`. Com título em texto já nasce recolhível (setinha pequena). Só para o que tem função de cartão (4.1) |
| `CabecalhoDePagina` | `titulo`, `descricao?`, `acoes?`, `ajuda?`, `voltar?: {para, rotulo}`, `nivel?`. As ações quebram por dentro no celular (o título guarda 120 px) |
| `FaixaDeNumeros` | `itens?: {rotulo, valor, apoio?, aoLado?, ponto?, corDoValor?, lado?, extra?, para?, aoClicar?, dica?, chave?}[]` ou `children` com `CelulaDeNumero`; `rotulo?`, `colunas?: 1..6` (2 no celular; nunca mais que os itens), `grade?` (classes exatas), `tamanho?: "grande" \| "compacto"`, `apoioAoLado?`, `semMoldura?` (já dentro de um Painel), `data-*`. `para` = número que leva a outra tela (link de verdade) |
| `CelulaDeNumero` | `rotulo`, `valor`, `apoio?`, `lado?`, `destaque?`, `tamanho?`, `children` (barra, minigráfico) |
| `CampoDeBusca` | `valor`, `onMudar`, `placeholder`, `rotulo` (aria-label), `className?` (lupa, campo de 36 px, "Limpar busca") |
| `CampoDeEscolha` | `rotulo`, `children` (pílulas, segmentado), `className?`: rótulo em cima de controle que não é campo de texto |
| `BotaoComIcone` / `RotuloLargo` | `icone`, `rotulo` (some abaixo de 640 px; vira o aria-label), `variante?: keyof botao`, `onClick?`, `disabled?`, `type?`, `aria-label?`, `title?` / `children` |
| `JanelaCentral` | `aberta`, `onMudar?`, `onFechar?`, `titulo`, `icone?`, `descricao?` (estado), `descricaoOculta?`, `ajuda?` (o "?"), `rotuloDaAjuda?`, `acoes?`, `abaixoDoTitulo?`, `rodape?`, `largura?: "sm" \| "md" \| "lg" \| "xl" \| "tela"`, `corpo?: "rola" \| "fixo"`, `semEspaco?`, `classeDoCorpo?`, `rotulo?` (nome para leitor de tela), `rotuloDoFechar?`, `refDoCorpo?`, `aoAbrirFoco?`, `fecharNoFundo?`, `className?`, `data-*`. Todo pop-up (4.4): centro a partir de 640 px, tela inteira no celular, uma rolagem, Esc e foco do Radix |
| `JanelaDoCelular` | `aberta`, `titulo`, `onFechar`, `rodape?` (ações fixas), `larga?` (520 px), `rotuloDoFundo?`, `classeDoCorpo?`, `children`. Nasce no body (por cima da barra de baixo), sobe de baixo no celular, Esc fecha |
| `useReservaFlutuante` | `(ativo, altura = 72)`: enquanto um botão flutua sobre o conteúdo (abaixo de 1024 px), reserva essa altura no fim da página |
| `CampoDeFormulario` | `rotulo`, `apoio?`, `erro?`, `ajuda?`, `obrigatorio?`, `largo?`, `children` (o controle) |
| `GrupoDeCampos` | `titulo?`, `descricao?`, `colunas?: 1 \| 2 \| 3`, `children` |
| `EstadoVazio` / `Carregando` / `EstadoDeErro` | `titulo`, `descricao?`, `acao?`, `icone?`, `compacto?` / `forma?`, `linhas?`, `rotulo?` / `titulo?`, `descricao?`, `acao?` |
| `BarraDeAcoes` | `inicio?`, `fixa?`, `children` (botões) |
| `AjudaRecolhida` | `children` (texto), `rotulo?`, `titulo?`, `lado?` |
| `useEstadoDaTela` | `(chave, inicial, { validar?, esperaMs?, rota? })` devolve `[valor, mudar, esquecer]` |
| `BarraDeControles` | `rotulo` (aria-label do grupo), `inicio?` (linha 1, esquerda: a busca; encolhe), `acoes?` (linha 1, direita; um primário), `filtros?` (linha 2, uma faixa), `mais?: ItemDoMenu[]` (o "..." no fim da linha 1), `filtrosAtivos?` (contador), `rotuloDosFiltros?` ("Filtros"), `recolherFiltros?: "quando-nao-cabe" \| "sempre"`, `lateral?: "auto" \| "popover" \| "gaveta"` (auto: popover de 768 px para cima, `JanelaDoCelular` abaixo), `aoLimparFiltros?` ("Limpar filtros" no pé), `className?`. Nunca mais de duas linhas: a linha 2 que não cabe (medida antes da pintura, como o `SeletorCompacto`) sai inteira para o botão "Filtros (n)"; ao alargar a janela, volta. Nada some. `data-barra-de-controles`, `data-filtros="na-barra" \| "recolhidos"` |
| `MenuMais` | `itens: (ItemDoMenu \| false \| null)[]` com `{ rotulo, icone?, aoEscolher, perigo?, desativado?, separadorAntes?, dica? }`, `rotulo?` ("Mais ações"), `vertical?`, `alinhar?: "start" \| "end"`, `desativado?`, `className?`. Botão de ícone de 32 px com nome; perigo sempre por último, com traço antes; sem item, não desenha. Substitui os `DropdownMenu` com `MoreHorizontal` montados à mão |
| `GradeDeSecoes` | `colunas?: 2 \| 3`, `apartirDe?: "md" \| "lg" \| "xl"` (padrão lg), `lateral?: 280 \| 320 \| 360 \| 400` (conteúdo + coluna fixa à direita), `className?`, `data-*`. Seções ABERTAS lado a lado com `espaco.colunas`; filhos com `min-w-0`. Em dev avisa se um filho é `Secao cartao` |
| `GrupoDeFuncoes` | `titulo` (curto), `ajuda?` (o "?"), `mais?: ItemDoMenu[]` (o secundário do grupo, no "..." à direita do título), `acao?`, `grade?: 1 \| 2 \| 3` (controles em colunas iguais), `className?`, `data-*`. Sem borda e sem fundo: quem separa é o espaço. `role="group"` com o título como nome |
| `GradeDeGrupos` | `colunas?: 2 \| 3 \| 4` (máximo), `larguraMinima?` (240 px), `className?`. As colunas saem da largura da CAIXA, não da janela: a direção do Estúdio numa coluna estreita fica com 1 coluna. Ritmo de `espaco.grupos` |
| Tokens (28/09) | `espaco.pagina \| colunas \| grade \| grupos \| interno`; `lista.aberta \| divisoria \| linha \| destaque`; `rolagem.curta \| lista \| longa \| janela`; `texto.etiqueta`, `texto.numero`; `ESCALA_DE_FONTE`. Regras puras em `regras.ts`: `fontesForaDaEscala`, `rolagemPresaNoCelular`, `translucidoEmBloco`, `cartaoFeitoAMao`, `cantosForaDoToken`, `tituloQueQuebra`, `sombrasFortes`, `caixaAlta`, `alturasFixasDaJanela` |

Ficaram locais (um uso só, não promovidos): `Recolhivel` (EsteiraClientSheet), `SemanaNav` (AdminEsteira),
`useLarguraMinima(1280)` (AdminComercial). O "useEstreito/useLargura640" que Pedidos, Aprovações e Execução
repetiam virou `listaQuandoNaoCabe` do `SeletorCompacto`.

Impressão ("Salvar PDF"): `src/index.css` (`@media print`) põe o conteúdo do painel no fluxo normal (no
celular ele é uma camada fixa com rolagem própria), tira barras, lançador, agente e o que flutua, e deixa o
fundo branco. Área de trabalho e regiões com rolagem própria viram página corrida.

---

## 16. Checklist de revisão visual (toda tela, toda frente)

Rodar em **375, 768, 1280x720, 1366x768, 1440 e 1920**:

1. Sem rolagem lateral da página (`document.documentElement.scrollWidth <= innerWidth`).
2. Nenhuma coluna espremida, nenhum texto de etapa/botão cortado, nenhum buraco (coluna vazia ao lado).
3. Nada cortando outro elemento, nada sobreposto (inclusive botões flutuantes sobre campo ou ação).
4. No máximo 3 níveis de superfície; nenhum cartão dentro de cartão.
5. Só título curto; explicação no "?"; nenhuma linha auxiliar com mais de uma linha.
6. Um primário por área; nenhum botão sozinho numa linha inteira.
7. Filtros e navegação secundária com mais de 4 opções estão num seletor.
8. Formulário: rótulo em cima, campos da mesma altura, 2 colunas no computador e 1 no celular.
9. Rolar a área principal não mexe o agente; rolar a lista não rola a página; o campo do agente fica sempre visível.
10. Celular sem rolagem presa: nenhuma caixa com rolagem própria dentro da página (só janela/gaveta).
11. Trocar de etapa e voltar, reabrir um painel, chegar dado novo: a rolagem fica onde estava.
12. Sair e voltar (outra rota, recarregar): aba interna, filtros, seleção e rascunhos continuam lá.
13. Tela parada = nada muda sozinho (esperar 10 s olhando: nada pisca, pula ou troca de lugar).
14. Carregando mostra esqueleto na região; o resto da tela continua usável; erro com "Tentar de novo".
15. Foco visível no teclado em tudo que clica; ícone sozinho com `aria-label`.
16. Tela cheia da mesa (e Esc) funcionando; seletor de mesa leva o cliente junto.
17. Claro e escuro: fundo liso, cartões sólidos, nada transparente sobre o fundo.
18. Nenhum título de seção quebrado em duas linhas; resumo recolhido embaixo do título.
19. Nenhuma barra com mais de duas linhas de controles; o que sobra está num seletor ou menu.
20. Áreas com muitas funções agrupadas com título curto e respiro entre os grupos (ver 4.2).
21. Nenhuma seção, grupo, cabeçalho ou barra dentro de caixa; cartão só onde tem função (4.1).
22. Toda seção e bloco recolhe e volta; lateral recolhe para a tirinha (4.3).
23. Nenhum subtítulo ou parágrafo explicativo à vista: tudo no "?"; na tela só título e estado (seção 5).
24. Nenhum espaço sobrando embaixo nem área cortada, na tela normal e na tela cheia (seção 8).
25. A catraca passa: `npx vitest run src/test/padrao-visual-catraca.test.ts` (ver abaixo).
26. Nenhum pop-up na lateral: biblioteca, ficha e detalhe abrem na `JanelaCentral` (4.4); no celular, tela inteira.

**Catraca do padrão visual** (`src/test/padrao-visual-catraca.test.ts`, frente L0, 28/09): conta no código
inteiro (`src/**/*.tsx`, sem `ui/` e sem testes) o que o padrão tira e **falha se algum número subir**. Cada lote
baixa os números dos seus arquivos e, no mesmo commit, baixa o teto no teste (o teste avisa no console quando
um número caiu). Nunca suba um teto: use o token ou o componente do sistema. Números por arquivo:
`CATRACA_MOSTRAR=1 npx vitest run src/test/padrao-visual-catraca.test.ts`. Métricas: fonte fora da escala,
fonte com nome do Tailwind, translúcido em bloco, rolagem presa no celular, rolagem dentro de rolagem, altura
fixa pela janela, cartão feito à mão, seção em cartão, cartão dentro de cartão, parágrafo explicativo fixo
(90 ou mais caracteres fora de janela), descrição explicativa (texto de `descricao` com mais de 60 caracteres
ou frase), canto fora do token (`rounded-2xl`/`3xl`), título que quebra, sombra forte, caixa alta, `<h1>` feito
à mão e ícone verde decorativo (ícone do lucide com `text-primary` fixo fora de botão/link; ver 0.1). Prioridade dos lotes: parágrafo e descrição explicativos, cartão à mão e rolagem; fonte fica por último.

Como conferir sem o Supabase real (harness da D1, fora do repositório):
1. Subir o Vite pela API (`createServer`, `configFile: false`, `root` no repositório, `process.chdir` para
   ele) com `VITE_SUPABASE_URL=http://harness.supabase.test` e um plugin `transformIndexHtml` que injeta um
   script no `<head>`.
2. O script grava uma sessão falsa em `sb-harness-auth-token` e troca `window.fetch`: tudo que vai para
   `harness.supabase.test` recebe dados sintéticos (perfil admin, 3 clientes, algumas tarefas); qualquer
   `*.supabase.co` é recusado. WebSocket do tempo real vira um objeto mudo.
3. Playwright (o `chrome-headless-shell` já baixado) fotografa as 6 larguras e mede
   `scrollWidth`, elementos que passam da borda, altura das regiões e duas fotos com 6 s de diferença
   (tela parada tem de dar igual).
4. No fim: parar o servidor e apagar `node_modules/.vite-harness-*`.

## 17. Mapa de telas para as próximas frentes

| Área | Telas (rotas) | Arquivos principais |
|---|---|---|
| Mesas restantes (corpo) | `/mesa-ads`, `/mesa-foto`, `/mesa-videos`, `/mesa-publicidade`, `/mesa-roteiros` (e `/mesa-edicao` quando existir) | `src/pages/Mesa*.tsx`, `src/components/mesa-ads`, `mesa-foto`, `mesa-videos`, `mesa-publicidade`, `mesa-roteiros` |
| Mesa (restos) | Campanhas por dentro (CampanhaDetalhe), Estúdio (só aparência), fila de prioridades, custos | `src/components/mesa/Campanha*.tsx`, `AbaEstudio.tsx`, `FilaDePrioridades.tsx`, `PainelDeCustos.tsx` |
| Central e Ciclo | `/central`, `/ciclo`, `/ciclo/revisao`, `/aprovacoes`, `/execucao`, `/pedidos`, `/briefings` | `AdminExperience.tsx`, `AdminCiclo.tsx`, `AdminApprovals.tsx`, `AdminExecucao.tsx`, `AdminRequests.tsx`, `AdminBriefings.tsx`, `src/components/central`, `ciclo`, `execucao` |
| Dashboard, Projetos, Kanban, Agenda | `/dashboard`, `/projetos`, `/kanban`, `/calendario`, `/timeline` | `Index.tsx`, `AdminDashboard.tsx`, `Projects.tsx`, `Kanban.tsx`, `EditorialCalendar.tsx`, `TimelinePage.tsx`, `src/components/dashboard`, `editorial` |
| Clientes, CRM, Comercial | `/clientes`, `/comercial`, `/comercial/:aba`, `/contratos`, `/anuncios`, `/metricas`, `/relatorios` | `Clients.tsx`, `AdminComercial.tsx`, `AdminContracts.tsx`, `AdminAds.tsx`, `AdminMetricas.tsx`, `AdminReports.tsx`, `src/components/clients`, `comercial`, `ads`, `reports` |
| Financeiro | `/financeiro`, `/financeiro/projecao` | `AdminFinanceiro.tsx`, `AdminProjection.tsx`, `src/components/finance` (não quebrar `FinanceV2.tsx`) |
| Arquivos e Workspace | `/arquivos`, `/workspace`, `/cofre` | `AdminFiles.tsx`, `ClientVaultPage.tsx`, `src/components/workspace`, `vault` |
| Portal do cliente | `/dashboard` (cliente), `/onde-estamos`, `/documentos`, `/aprovacoes`, `/pedidos`, `/relatorios`, `/perfil`, `/ver-como-cliente` | `ClientDashboard.tsx`, `ClientJourneyUpdates.tsx`, `ClientDocuments.tsx`, `ClientApprovals.tsx`, `ClientRequests.tsx`, `ClientReports.tsx`, `ClientFinanceiro.tsx`, `ProfilePage.tsx`, `src/components/client` |
| Configurações e sistema | `/config`, `/equipe`, `/novidades`, `/api-docs`, `/conectar-mcp` | `SettingsPage.tsx`, `Team.tsx`, `Novidades.tsx`, `ApiDocs.tsx`, `MCPConnect.tsx` |
| Casca do painel | barra do topo, menu do celular, barra de baixo, notificações | `AppLayout.tsx`, `MobileBottomNav.tsx`, `NotificationsPanel.tsx` |
| Públicas | login, primeiro acesso, briefing, contrato, quiz | `Login.tsx`, `FirstAccess.tsx`, `BriefingPublic.tsx`, `ContractPublic.tsx`, `QuizPublicPage.tsx` |

Ordem sugerida por impacto: mesas restantes, Central/Ciclo, portal do cliente, Dashboard/Projetos/Kanban/Agenda,
Clientes/CRM/Comercial, Financeiro, Arquivos/Workspace, Configurações.
