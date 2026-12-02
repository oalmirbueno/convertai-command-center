# Paleta Aceleriq 2027 no painel: mapa de tokens (02/12/2026, preview)

Branch `rebrand/cores-2027`. Só cor: layout, componentes, texto, rotas, lógica e banco não mudaram.
Fonte aprovada: `aceleriq-base-2027/rebranding/04-design-system/design-system/tokens.css`.
Regra e razões de contraste: `docs/design/SISTEMA.md`, seção 0.1, "Paleta Aceleriq 2027".

## Primitivas usadas

| Primitiva | HEX | HSL do token | Onde |
|---|---|---|---|
| lima | `#C4FF41` | `78.6 100% 62.7%` | Cor da marca: botão, anel, ativo e gráfico no escuro; texto do botão e cartão `.ds-accent` no claro |
| menta-viva | `#E2F69A` | `73 83.6% 78.4%` | Saiu do `--accent` do claro na correção de 02/12 (faixa lima) |
| menta | `#EAF8B0` | `71 83% 83%` | `--accent-soft` e `--success-soft` do claro |
| suave | `#F3FBE6` | `82.9 72.4% 94.3%` | `--accent` do claro (painel, desde a correção de 02/12) e do portal de membros |
| líquen | `#C4E328` | `69.9 77% 52.4%` | `--accent-solid-deep` (poço do cartão lima) nos dois temas |
| verde-profundo | `#05291C` | `158 78% 9%` | Matiz das superfícies escuras; `--chart-1` do claro; fundo forte do correio e da proposta |
| branco | `#FFFFFF` | `0 0% 100%` | Cartão do claro |
| gelo | `#EBECEE` | `220 8.1% 92.7%` | Fundo do claro; cartão de tinta do escuro |
| ônix | `#111111` | `0 0% 6.7%` | Texto do claro; botão e anel do claro; texto sobre lima sempre |
| lava | `#FF4F2A` | `10.4 100% 58.2%` | Erro/alerta no escuro (no claro, o tom de texto da lava `10.4 80% 40%`) |
| musgo | `#3F8E0B` | — | Só no símbolo da logo. **Não entra na UI.** |

Tons derivados (não são primitivas; criados para passar contraste):

| Tom | Valor | Por quê |
|---|---|---|
| Ônix esverdeado (fundo escuro) | `158 22% 6.5%` (#0d1412) | Ônix levemente puxado para o verde-profundo |
| Verde-escuro profundo (cartão escuro) | `158 40% 9%` (#0e2019) | Verde-profundo misturado com ônix, um degrau acima do fundo |
| Lima a 12% sobre o cartão | `108 32.6% 17.5%` (#243b1e) | Etiqueta de destaque/sucesso no escuro |
| ~~Oliva escuro (texto apagado no lima)~~ | ~~`78 60% 16%`~~ | Saiu na revisão (02/12): `--on-accent-muted` agora é ônix (15,94:1 na lima, 12,91:1 no líquen) |
| Verde-oliva de texto | `80 90% 20%` | `--success` do claro (7,13:1 no branco) e `--card-ink-accent` do escuro (6,03:1 no gelo) |
| Tom de texto da lava | `10.4 80% 40%` | `--destructive` do claro: 6,02:1 no branco, texto branco em cima 6,02:1 |
| Lava escura | `10 45% 12%` | `--danger-soft` do escuro (lava em cima 5,23:1) |
| Lava bem clara | `10.4 100% 95%` | `--danger-soft` do claro |

## Mapa completo dos tokens (`src/index.css`)

| Token | Tema | Antigo | Novo | Uso |
|---|---|---|---|---|
| `--background` | escuro | `240 4% 4.5%` (#0b0b0c) | `158 22% 6.5%` (#0d1412) | Fundo da página (60%) |
| `--foreground` | escuro | `0 0% 98%` (#fafafa) | igual | Texto principal |
| `--card` | escuro | `240 5% 8.6%` (#151517) | `158 40% 9%` (#0e2019) | Cartão (30%) |
| `--card-foreground` | escuro | `0 0% 98%` (#fafafa) | igual | Texto no cartão |
| `--popover` | escuro | `240 5% 10.5%` (#19191c) | `158 34% 11%` (#13261f) | Menu suspenso, janela |
| `--popover-foreground` | escuro | `0 0% 98%` (#fafafa) | igual | Texto no popover |
| `--primary` | escuro | `145 100% 50%` (#00ff6a) | `78.6 100% 62.7%` (#c4ff41, lima) | Botão/CTA, estado ativo (10%) |
| `--primary-foreground` | escuro | `150 30% 4%` (#070d0a) | `0 0% 6.7%` (#111111, ônix) | Texto no botão primário |
| `--primary-text` | escuro | `145 100% 50%` (#00ff6a) | `78.6 100% 62.7%` (#c4ff41, lima) | Destaque como texto (text-primary) |
| `--secondary` | escuro | `240 5% 11.6%` (#1c1c1f) | `158 30% 12%` (#152821) | Superfície secundária |
| `--secondary-foreground` | escuro | `240 5% 84%` (#d4d4d8) | `158 6% 84%` (#d4d9d7) | Texto na superfície secundária |
| `--muted` | escuro | `240 5% 11.6%` (#1c1c1f) | `158 30% 12%` (#152821) | Poço, faixa, esqueleto |
| `--muted-foreground` | escuro | `240 5% 65%` (#a1a1aa) | `158 6% 66%` (#a3aeaa) | Texto apagado |
| `--accent` | escuro | `145 100% 50%` (#00ff6a) | `158 55% 19%` (#164B38; era a lima até a correção de 02/12) | Hover/foco/seleção de item de menu, lista, command e calendário |
| `--accent-foreground` | escuro | `150 30% 4%` (#070d0a) | `0 0% 98%` (#fafafa; era ônix até a correção de 02/12) | Texto no accent |
| `--destructive` | escuro | `0 92% 66%` (#f85959) | `10.4 100% 58.2%` (#ff4f2a, lava) | Erro/alerta (lava) |
| `--destructive-foreground` | escuro | `0 60% 5%` (#140505) | `0 0% 6.7%` (#111111, ônix) | Texto no botão de erro |
| `--success` | escuro | `145 100% 50%` (#00ff6a) | `78.6 100% 62.7%` (#c4ff41, lima) | Estado ok |
| `--warning` | escuro | `43 100% 56%` (#ffbf1f) | igual | Aviso (estado, não marca) |
| `--info` | escuro | `205 100% 62%` (#3daeff) | igual | Informação (estado) |
| `--accent-soft` | escuro | `145 70% 11%` (#083019) | `108 32.6% 17.5%` (#243b1e) | Etiqueta de destaque |
| `--success-soft` | escuro | `145 70% 11%` (#083019) | `108 32.6% 17.5%` (#243b1e) | Etiqueta de sucesso |
| `--warning-soft` | escuro | `43 75% 12%` (#362908) | igual | Fundo de aviso |
| `--danger-soft` | escuro | `0 62% 15%` (#3e0f0f) | `10 45% 12%` (#2c1511) | Fundo de erro |
| `--info-soft` | escuro | `205 65% 14%` (#0c283b) | igual | Fundo de informação |
| `--border` | escuro | `240 4% 14%` (#222225) | `158 22% 16%` (#20322b) | Borda |
| `--input` | escuro | `240 4% 19%` (#2f2f32) | `158 18% 21%` (#2c3f38) | Borda de campo |
| `--ring` | escuro | `145 100% 50%` (#00ff6a) | `78.6 100% 62.7%` (#c4ff41, lima) | Anel de foco |
| `--accent-solid` | escuro | `145 100% 50%` (#00ff6a) | `78.6 100% 62.7%` (#c4ff41, lima) | Cartão sólido .ds-accent |
| `--on-accent` | escuro | `150 30% 4%` (#070d0a) | `0 0% 6.7%` (#111111, ônix) | Texto no .ds-accent |
| `--on-accent-muted` | escuro | `150 45% 14%` (#143424) | `0 0% 6.7%` (#111111, ônix; 1º diff era #334110) | Texto apagado no .ds-accent |
| `--accent-solid-deep` | escuro | `145 100% 41%` (#00d157) | `69.9 77% 52.4%` (#c4e328, líquen) | Poço/borda no .ds-accent |
| `--card-ink` | escuro | `240 6% 94%` (#efeff1) | `220 8.1% 92.7%` (#ebecee, gelo) | Cartão de tinta .ds-ink |
| `--card-ink-foreground` | escuro | `240 6% 7%` (#111113) | `0 0% 6.7%` (#111111, ônix) | Texto no .ds-ink |
| `--card-ink-muted` | escuro | `240 4% 36%` (#58585f) | `220 4% 36%` (#585b5f) | Texto apagado no .ds-ink |
| `--card-ink-well` | escuro | `240 5% 87%` (#dcdce0) | `220 8% 87%` (#dbdde1) | Poço no .ds-ink |
| `--card-ink-border` | escuro | `240 5% 84%` (#d4d4d8) | `220 7% 84%` (#d3d5d9) | Borda no .ds-ink |
| `--card-ink-accent` | escuro | `145 85% 22%` (#086830) | `80 90% 20%` (#426105) | Destaque no .ds-ink |
| `--chart-1` | escuro | `145 100% 50%` (#00ff6a) | `78.6 100% 62.7%` (#c4ff41, lima) | Gráfico: série da marca |
| `--chart-2` | escuro | `255 92% 76%` (#a689fa) | igual | Gráfico: apoio (violeta) |
| `--chart-3` | escuro | `75 95% 62%` (#ccfa42) | `220 8.1% 92.7%` (#ebecee, gelo) | Gráfico: apoio |
| `--chart-4` | escuro | `28 100% 64%` (#ff9d47) | igual | Gráfico: apoio (âmbar) |
| `--chart-5` | escuro | `205 100% 62%` (#3daeff) | igual | Gráfico: apoio (azul) |
| `--sidebar-background` | escuro | `240 4% 4.5%` (#0b0b0c) | `158 22% 6.5%` (#0d1412) | Menu lateral: fundo |
| `--sidebar-foreground` | escuro | `240 5% 65%` (#a1a1aa) | `158 6% 66%` (#a3aeaa) | Menu lateral: texto |
| `--sidebar-primary` | escuro | `145 100% 50%` (#00ff6a) | `78.6 100% 62.7%` (#c4ff41, lima) | Menu lateral: item ativo |
| `--sidebar-primary-foreground` | escuro | `150 30% 4%` (#070d0a) | `0 0% 6.7%` (#111111, ônix) | Menu lateral: texto do item ativo |
| `--sidebar-accent` | escuro | `240 5% 11.6%` (#1c1c1f) | `158 30% 12%` (#152821) | Menu lateral: hover |
| `--sidebar-accent-foreground` | escuro | `0 0% 98%` (#fafafa) | igual | Menu lateral: texto do hover |
| `--sidebar-border` | escuro | `240 4% 14%` (#222225) | `158 22% 16%` (#20322b) | Menu lateral: borda |
| `--sidebar-ring` | escuro | `145 100% 50%` (#00ff6a) | `78.6 100% 62.7%` (#c4ff41, lima) | Menu lateral: foco |
| `--background` | claro | `140 8% 94.5%` (#f0f2f1) | `220 8.1% 92.7%` (#ebecee, gelo) | Fundo da página (60%) |
| `--foreground` | claro | `240 8% 7%` (#101013) | `0 0% 6.7%` (#111111, ônix) | Texto principal |
| `--card` | claro | `0 0% 100%` (#ffffff, branco) | igual | Cartão (30%) |
| `--card-foreground` | claro | `240 8% 7%` (#101013) | `0 0% 6.7%` (#111111, ônix) | Texto no cartão |
| `--popover` | claro | `0 0% 100%` (#ffffff, branco) | igual | Menu suspenso, janela |
| `--popover-foreground` | claro | `240 8% 7%` (#101013) | `0 0% 6.7%` (#111111, ônix) | Texto no popover |
| `--primary` | claro | `145 80% 38%` (#13ae54) | `0 0% 6.7%` (#111111, ônix) | Botão/CTA, estado ativo (10%) |
| `--primary-foreground` | claro | `150 30% 4%` (#070d0a) | `78.6 100% 62.7%` (#c4ff41, lima) | Texto no botão primário |
| `--primary-text` | claro | `145 85% 23%` (#096d32) | `0 0% 6.7%` (#111111, ônix) | Destaque como texto (text-primary) |
| `--secondary` | claro | `140 8% 94.5%` (#f0f2f1) | `220 8.1% 92.7%` (#ebecee, gelo) | Superfície secundária |
| `--secondary-foreground` | claro | `240 5% 24%` (#3a3a40) | `220 5% 24%` (#3a3c40) | Texto na superfície secundária |
| `--muted` | claro | `140 8% 94.5%` (#f0f2f1) | `220 8.1% 92.7%` (#ebecee, gelo) | Poço, faixa, esqueleto |
| `--muted-foreground` | claro | `240 4% 40%` (#62626a) | `0 0% 34.5%` (#585858) | Texto apagado |
| `--accent` | claro | `145 80% 38%` (#13ae54) | `82.9 72.4% 94.3%` (#f3fbe6, suave; era a menta-viva até a correção de 02/12) | Hover/foco/seleção de item de menu, lista, command e calendário |
| `--accent-foreground` | claro | `150 30% 4%` (#070d0a) | `0 0% 6.7%` (#111111, ônix) | Texto no accent |
| `--destructive` | claro | `0 74% 45%` (#c81e1e) | `10.4 80% 40%` (#b83114) | Erro/alerta (lava) |
| `--destructive-foreground` | claro | `0 0% 100%` (#ffffff, branco) | igual | Texto no botão de erro |
| `--success` | claro | `145 85% 23%` (#096d32) | `80 90% 20%` (#426105) | Estado ok |
| `--warning` | claro | `30 95% 31%` (#9a4f04) | igual | Aviso (estado, não marca) |
| `--info` | claro | `212 90% 40%` (#0a60c2) | igual | Informação (estado) |
| `--accent-soft` | claro | `145 65% 92%` (#ddf8e8) | `71 83% 83%` (#eaf8b0, menta) | Etiqueta de destaque |
| `--success-soft` | claro | `145 65% 92%` (#ddf8e8) | `71 83% 83%` (#eaf8b0, menta) | Etiqueta de sucesso |
| `--warning-soft` | claro | `42 95% 90%` (#feefcd) | igual | Fundo de aviso |
| `--danger-soft` | claro | `0 85% 95%` (#fde7e7) | `10.4 100% 95%` (#ffeae5) | Fundo de erro |
| `--info-soft` | claro | `210 90% 95%` (#e7f2fe) | igual | Fundo de informação |
| `--border` | claro | `140 6% 90.5%` (#e5e8e6) | `220 8% 88%` (#dee0e3) | Borda |
| `--input` | claro | `140 6% 86%` (#d9dddb) | `220 7% 83%` (#d1d3d7) | Borda de campo |
| `--ring` | claro | `145 80% 38%` (#13ae54) | `0 0% 6.7%` (#111111, ônix) | Anel de foco |
| `--accent-solid` | claro | `145 78% 46%` (#1ad166) | `78.6 100% 62.7%` (#c4ff41, lima) | Cartão sólido .ds-accent |
| `--on-accent` | claro | `150 30% 4%` (#070d0a) | `0 0% 6.7%` (#111111, ônix) | Texto no .ds-accent |
| `--on-accent-muted` | claro | `150 45% 13%` (#123021) | `0 0% 6.7%` (#111111, ônix; 1º diff era #334110) | Texto apagado no .ds-accent |
| `--accent-solid-deep` | claro | `145 80% 38%` (#13ae54) | `69.9 77% 52.4%` (#c4e328, líquen) | Poço/borda no .ds-accent |
| `--card-ink` | claro | `240 6% 10%` (#18181b) | `0 0% 6.7%` (#111111, ônix) | Cartão de tinta .ds-ink |
| `--card-ink-foreground` | claro | `0 0% 98%` (#fafafa) | `0 0% 100%` (#ffffff, branco) | Texto no .ds-ink |
| `--card-ink-muted` | claro | `240 5% 65%` (#a1a1aa) | `0 0% 65%` (#a6a6a6) | Texto apagado no .ds-ink |
| `--card-ink-well` | claro | `240 5% 16%` (#27272b) | `0 0% 13%` (#212121) | Poço no .ds-ink |
| `--card-ink-border` | claro | `240 4% 19%` (#2f2f32) | `0 0% 18%` (#2e2e2e) | Borda no .ds-ink |
| `--card-ink-accent` | claro | `145 100% 50%` (#00ff6a) | `78.6 100% 62.7%` (#c4ff41, lima) | Destaque no .ds-ink |
| `--chart-1` | claro | `145 80% 38%` (#13ae54) | `158 78% 9%` (#05291c, verde-profundo) | Gráfico: série da marca |
| `--chart-2` | claro | `255 70% 60%` (#7552e0) | igual | Gráfico: apoio (violeta) |
| `--chart-3` | claro | `240 6% 10%` (#18181b) | igual | Gráfico: apoio |
| `--chart-4` | claro | `24 95% 53%` (#f97015) | igual | Gráfico: apoio (âmbar) |
| `--chart-5` | claro | `212 90% 46%` (#0c6edf) | igual | Gráfico: apoio (azul) |
| `--sidebar-background` | claro | `0 0% 100%` (#ffffff, branco) | igual | Menu lateral: fundo |
| `--sidebar-foreground` | claro | `240 4% 36%` (#58585f) | `220 4% 36%` (#585b5f) | Menu lateral: texto |
| `--sidebar-primary` | claro | `145 80% 38%` (#13ae54) | `0 0% 6.7%` (#111111, ônix) | Menu lateral: item ativo |
| `--sidebar-primary-foreground` | claro | `150 30% 4%` (#070d0a) | `78.6 100% 62.7%` (#c4ff41, lima) | Menu lateral: texto do item ativo |
| `--sidebar-accent` | claro | `140 8% 94.5%` (#f0f2f1) | `220 8.1% 92.7%` (#ebecee, gelo) | Menu lateral: hover |
| `--sidebar-accent-foreground` | claro | `240 8% 7%` (#101013) | `0 0% 6.7%` (#111111, ônix) | Menu lateral: texto do hover |
| `--sidebar-border` | claro | `140 6% 90.5%` (#e5e8e6) | `220 8% 88%` (#dee0e3) | Menu lateral: borda |
| `--sidebar-ring` | claro | `145 80% 38%` (#13ae54) | `0 0% 6.7%` (#111111, ônix) | Menu lateral: foco |

Overrides de cartão (também em `src/index.css`):

| Regra | Token | Antigo | Novo |
|---|---|---|---|
| `.light .ds-ink` | `--primary-foreground` | `150 30% 4%` | `0 0% 6.7%` (ônix na lima) |
| `.light .ds-ink` | `--destructive` / `--destructive-foreground` | `0 92% 70%` / `0 60% 5%` | `10.4 100% 58.2%` (lava) / `0 0% 6.7%` |
| `.dark .ds-ink` | `--destructive` | `0 78% 46%` | `10.4 80% 40%` (tom de texto da lava) |
| `@media print` | `.text-primary` / `.bg-primary` | `#00b85a` / `#00b85a` | `#05291C` / `#111111` com texto `#C4FF41` (também em `.bg-primary .text-primary-foreground`) |

## Cor da empresa (`src/lib/produto/aparencia.ts`)

Ids, nomes e ordem iguais (o banco valida os ids). Só o "verde" (padrão do painel, `variaveisDaCor` devolve `{}`) mudou.

| Campo do "verde" | Antigo | Novo |
|---|---|---|
| `escuro` | `145 100% 50%` | `78.6 100% 62.7%` (lima) |
| `claro` | `145 80% 38%` | `0 0% 6.7%` (ônix) |
| `textoNoEscuro` | `0 0% 5%` | `0 0% 6.7%` (ônix) |
| `textoNoClaro` | `150 30% 4%` | `78.6 100% 62.7%` (lima) |
| `tomDoTextoNoClaro` | `145 85% 23%` | `0 0% 6.7%` (ônix) |
| `SUPERFICIES_DO_TEMA` | escuro `240 4% 4.5%` / `240 5% 8.6%`; claro `140 8% 94.5%` / branco | escuro `158 22% 6.5%` / `158 40% 9%`; claro `220 8.1% 92.7%` / branco |
| `SUPERFICIES_DA_TINTA` | escuro `240 6% 94%` / `240 5% 87%`; claro `240 6% 10%` / `240 5% 16%`, texto `150 30% 4%` | escuro gelo / `220 8% 87%`; claro ônix / `0 0% 13%`, texto ônix |

Azul, roxo, laranja, rosa e ciano: sem mudança (continuam passando em tudo com as superfícies novas).

## Cores fixas fora dos tokens

| Arquivo | Antigo | Novo |
|---|---|---|
| `index.html` (tela de carregamento e "Tentar novamente") | `#00FF66`, texto `#0D0D0D`; borda da dica `rgba(0,255,102,0.35)` | `#C4FF41`, texto `#111111`; borda `rgba(196,255,65,0.35)` |
| `src/components/AppErrorBoundary.tsx` (reserva do botão) | `145 100% 50%` / `0 0% 5%` | `78.6 100% 62.7%` / `0 0% 6.7%` |
| `src/components/mesa-proposta/proposta-documento.css` | `--pd-verde: #00a600`, `--pd-verde-vivo: #00ff66` | `#05291c` (verde-profundo, página clara), `#c4ff41` (lima, página escura) |
| `src/components/correio/correio-tema.css` | floresta `160 62% 13%`, neon `145 100% 50%`, menta `145 70% 90%`/`146 58% 78%`, primary/ring/success verdes | floresta = verde-profundo, neon = lima (texto ônix), menta = menta/menta-viva, primary verde-profundo (claro) / lima (escuro), ring ônix/lima, success oliva |
| `src/components/membros/membros-experiencia.css` (portal) | primary/accent/ring/success verdes 120°, botão de destaque `#00a500`/`#38c73c` | claro: ônix + lima, accent suave; escuro: lima + ônix; botão lima/menta-viva com texto ônix; `--primary-text` próprio: ônix no claro, lima no escuro |
| `src/components/workspace/StudioPanel.tsx` (documento impresso) | `#00FF66` (7×) | `#C4FF41` |
| `src/pages/Login.tsx`, `src/pages/FirstAccess.tsx` (senha "Forte") | `#00FF66` | `hsl(var(--success))` (lima no escuro, oliva no claro) |
| ~~`src/components/finance/CashFlow.tsx`, `InvestorCapital.tsx`~~ | ~~`#00FF66`~~ | Revertido na revisão (02/12): paleta de categoria, fica `#00FF66` |
| `src/pages/ReportDetail.tsx`, `ClientReports.tsx`, `components/reports/ReportComparison.tsx`, `SourceDashboard.tsx` | `hsl(145, 100%, 50%)`; `hsl(140, 95%, 50%)` (taxa de engajamento) | `hsl(78.6, 100%, 62.7%)` (lima); `hsl(69.9, 77%, 52.4%)` (líquen). Na revisão (02/12), o destaque institucional (barra "Atual" do comparativo, radar do `ReportDetail`, 1ª cor da `PALETTE` do `SourceDashboard`) passou a `hsl(var(--chart-1))`: lima no escuro, verde-profundo no claro |

## Deixado como está (de propósito)

- Logo (`src/assets/logo*` e componentes de logo), ícones e PNG.
- Canvas escuro da Mesa Foto, paletas de categoria do Laboratório, cores do editor de vídeo
  (`VERDE_DA_CASA`, `VERDE_ACELERIQ`, valor inicial do seletor de cor no Inspector e no painel de texto):
  são conteúdo de peça, e o padrão do servidor (`supabase/functions/mesa-foto/modulos/quadro-animado.ts`,
  fora do escopo) segue `#00ff66`.
  **Rodada 2 (02/12):** editor de vídeo e quadro animado passaram para a lima (ver abaixo); o canvas da Mesa Foto e o Laboratório seguem.
- Cores que são dado do cliente (paleta da marca, gráfico de redes sociais, status editorial).
- Paletas de categoria das finanças (`CashFlow.tsx`, `InvestorCapital.tsx`): revertidas na revisão do Codex (02/12).
- ~~`src/pages/email-landing.css` (página de venda pública do E-mail, identidade própria com o neon).~~ Trocada na rodada 2 (02/12).
- `hsl(142, 71%, 45%)` de "Mensagens" nos relatórios (verde de estado/WhatsApp, não o da marca).
- ~~E-mails transacionais em `supabase/functions/_shared/**` (fora do escopo).~~ Trocados na rodada 2 (02/12).

## Rodada 2 (02/12/2026, aprovada pelo Almir às 16h41)

Três pedidos: escuro com mais verde-escuro, donut "Conteúdos do ciclo" sem roxo, e "troca tudo" na página do
E-mail, nos e-mails e no editor de vídeo. Continua só cor; logo igual. Contraste conferido por
`npm run design:contraste` (228 pares, 0 reprovados, 0 exceções) e, fora dos tokens, pela mesma conta WCAG 2.2.

### 1. Tema escuro: o verde-profundo aparece de verdade

| Token (escuro) | Rodada 1 | Rodada 2 | Par medido (razão) |
|---|---|---|---|
| `--background`, `--sidebar-background` | `158 22% 6.5%` (#0d1412) | `158 78% 5.5%` (#031911, verde-profundo escurecido) | foreground 17,47; muted-foreground 8,61; lima 15,40 |
| `--card` | `158 40% 9%` (#0e2019) | `158 78% 9%` (#05291c, **o verde-profundo**) | foreground 15,01; muted-foreground 7,39; lima 13,22; lava 4,77; info 6,48; warning 9,49 |
| `--popover` | `158 34% 11%` (#13261f) | `158 74% 12%` (#083525) | popover-foreground 13,01; muted-foreground 6,41 |
| `--muted`, `--secondary`, `--sidebar-accent` | `158 30% 12%` (#152821) | `158 68% 13.5%` (#0b3a29) | foreground 12,18; muted-foreground 6,00; lima 10,73; secondary-foreground 8,93 |
| `--border`, `--sidebar-border` | `158 22% 16%` (#20322b) | `158 60% 19.5%` (#14503a) | (superfície) |
| `--input` | `158 18% 21%` (#2c3f38) | `158 54% 23%` (#1b5a43) | (superfície) |
| `--muted-foreground`, `--sidebar-foreground` | `158 6% 66%` (#a3aeaa) | `158 10% 68%` (#a5b6b0) | 6,00 no poço (pior caso) |
| `--secondary-foreground` | `158 6% 84%` | `158 10% 84%` | 8,93 no secondary |
| `--accent-soft`, `--success-soft` | `108 32.6% 17.5%` (#243b1e) | `126.2 41.1% 18.6%` (#1c4320, lima a 12% no cartão novo) | lima em cima 9,46 |
| `--warning-soft`, `--danger-soft`, `--info-soft` | iguais | iguais | warning 8,61; lava 5,23; info 6,29 |

Hierarquia: fundo (#031911) < cartão (#05291c) < popover (#083525) < poço (#0b3a29) < borda (#14503a) < campo (#1b5a43).
Card de tinta (`--card-ink*`, gelo no escuro) e os overrides `.ds-ink` não mudaram: são superfície clara e não dependem do fundo.

Junto com o escuro:

| Onde | Antes | Depois |
|---|---|---|
| `src/lib/produto/aparencia.ts` `SUPERFICIES_DO_TEMA.dark` | `158 22% 6.5%` / `158 40% 9%` | `158 78% 5.5%` / `158 78% 9%` |
| Cor da empresa "roxo", escuro | `262 92% 70%` (4,48:1 no cartão verde, reprovava) | `262 92% 72%` (4,91:1; texto quase preto em cima 6,09:1) |
| `index.html`: `meta theme-color`, tela de carregamento, tela de erro, `<noscript>` | `#0D0D0D` | `#031911` (texto `#F5F5F5` 17,5:1) |
| `public/manifest.webmanifest`, `public/ciclo.webmanifest` (`theme_color`, `background_color`) | `#0D0D0D` | `#031911` |
| `src/components/correio/correio-tema.css` (escuro) | fundo `160 40% 6%`, cartão `160 30% 10%`, poço `160 24% 15%`, borda `160 20% 19%`, campo `160 20% 24%`, menta `152 40% 18%`/`152 35% 28%`, pastas `160 45% 9%`→`160 38% 12%` | as superfícies do painel (`158 78% 5.5%`, `158 78% 9%`, `158 68% 13.5%`, `158 60% 19.5%`, `158 54% 23%`), menta `158 56% 17%`/`158 46% 27%`, pastas `158 78% 9%`→`158 72% 12%`, brilhos no matiz 158 |
| `src/components/correio/TemaDoCorreio.tsx` (theme-color do Correio escuro) | `#0A1A14` | `#031911` |
| `src/components/membros/membros-experiencia.css` (portal, escuro) | fundo `144 12% 6%`, cartão `144 10% 9%`, popover `144 10% 11%`, poço `144 9% 14%`, borda `140 8% 19%`, campo `140 8% 28%`, accent `108 32.6% 17.5%` | fundo, cartão, popover e poço do painel; borda `158 60% 19.5%`; campo `158 50% 27%`; accent `126.2 41.1% 18.6%`; textos `158 10% 68%` / `158 10% 78%` |

Portal escuro medido: lima como texto 13,22 no cartão, 15,40 no fundo, 11,46 no popover, 9,46 no accent;
apagado 6,00 no poço; erro `0 80% 68%` 5,25 no cartão. A impressão (`@media print`) força branco e não depende do fundo.

Pares novos no `design:contraste`: `popover-foreground / popover`, `foreground / muted`, `muted-foreground / popover`,
`muted-foreground / secondary`, `primary-text / muted`, `sidebar-foreground / sidebar-accent`,
`sidebar-accent-foreground / sidebar-accent` (4,5:1) e os quatro do donut (3:1), nos dois temas.

### 2. Donut "Conteúdos do ciclo" (`ClientJourneyDashboard.tsx`)

Saiu o violeta (`--chart-2`) e o cinza de texto (`muted`). Tokens próprios em `src/index.css`
(`--donut-ciclo-1/2/3`), aplicados por `.donut-ciclo` no bloco do donut e da legenda; os outros gráficos não mudam.
A parte "Publicados antes" passou de `tone: "muted"` para `tone: 3` (o `--chart-3` do bloco). Textos e tamanhos iguais.

| Parte | Escuro (cartão #05291c) | Claro (cartão branco) |
|---|---|---|
| Publicados no mês | lima `#C4FF41`: 13,22 | ônix `#111111`: 18,88 |
| Programados | verde médio `158 45% 40%` (#389472): 4,22 | verde médio `158 44% 30%` (#2b6e55): 6,06 |
| Publicados antes | gelo a meia-luz `220 8% 69%` (#aaaeb6): 7,04 | cinza do gelo `220 6% 57%` (#8b8f98): 3,24 |
| No mês × Programados | 3,14 | 3,11 |
| Programados × Antes | 2,01 | 1,87 |
| Antes × No mês | 1,88 | 5,53 |

As três partes não cabem a 3:1 entre si e com o cartão ao mesmo tempo (a conta de luminância não fecha para três
cores numa rosca); o respiro entre as partes mostra o cartão e separa cada par. Lima e menta no branco dão 1,18:1,
por isso no claro ficaram ônix + verde médio + cinza. A bolinha da legenda segue a mesma cor.

O número "Aguardando" em âmbar (`text-warning`) **não é do donut**: é o estado real de arquivos aguardando aprovação
(`pendingFiles`), sem bolinha. Ficou como está.

### 3a. Página de venda do E-mail (`src/pages/email-landing.css`, `EmailLanding.tsx`)

| Antes | Depois | Papel |
|---|---|---|
| `#00ff6a`, `#2bff84`, `#00c853`, `rgba(0,255,106,·)` | lima `#c4ff41` / `rgba(196,255,65,·)` | marca, botão, número, trilho, brilho |
| `#00e25c`; `#9dffbf`, `#86f9ab`, `#8cf9af`, `#7dffa8`, `#a8ffc6`; `#dcffe7`, `#d6ffe3`, `#eafff1`, `#f0fbf4`; `#e3f6ea` | líquen `#c4e328`; menta-viva `#e2f69a`; suave `#f3fbe6`; menta `#eaf8b0` | degradês do botão e dos selos, realces claros |
| `#03130a`, `#06301a`, `#0a2415`, `#0a120d`, `#18211b`, `#0e1711` | ônix `#111111` | texto sobre lima/menta/branco |
| `#040906`, `#020403`, `rgba(4,9,6,·)`, `rgba(10,18,13,·)` | ônix `#111111` / `rgba(17,17,17,·)` | fundo da página, barra, véus |
| `#0f1913`, `#0d1510`, `#0c130f`, `#0b1a11`, `#173a25`, `#0b2a17`, `#0c2f1a`, `#0e2f1c` → `#08100b`, `#070d09`, `#050a07`, `#050d08`, `#0a1f13` | verde-profundo `#05291c` → `#031911` | blocos escuros (moldura, passos, dúvidas, final, total) |
| `#2c5e3d`, `#1d6b3a`, `#1f7a43`, `#1a5c36`, `#1f4a2f`, `#17502e`, `#123a22` | degraus do verde-profundo `#14503a`, `#0b3a29`, `#083525` | vidro, retrato, objeção acesa, oferta |
| `#00933f`, `#00823a`, `#00742f`, `#0a5c2c`, `#00b84c` | verde-profundo `#05291c` | verde como texto/filete no claro (lima não lê no branco) |
| `#f1f8f3`, `rgba(241,248,243,·)`; `#eef1ee`, `#fafbfa`, `#f3f5f3`, `#e9ede9`, `#e6eae6`, `#e3e8e3`, `#e1e6e1`, `#d3d8d3` | `#f5f6f7`; gelo e degraus (`#ebecee`, `#fafafb`, `#f3f4f5`, `#e6e7ea`, `#e3e4e7`, `#e0e1e4`, `#dee0e3`, `#d1d3d7`) | texto no escuro; telas claras dos aparelhos |
| `#8a948d`, `#6b766e`, `#56615a`, `#3c4740`, `#5d6860` | `#6e7278`, `#5f6369`, `#53575d`, `#3a3c40`, `#5a5e64` | cinzas de texto no claro |
| `#b3261e`, `#8c1d18`, `#fde7e5`, `#ffb4ad`, `rgba(255,90/120,…)` | lava: `#b83114`, `#9a2a11`, `#ffeae5`, `#ff9a82`, `rgba(255,79,42,·)` | erro |
| `--el-fraco` `rgba(…,0.42)` | `rgba(245,246,247,0.6)` | dica, rodapé, nota (3,9:1 → 6,72:1 no ônix) |
| `EmailLanding.tsx` "Tentar de novo" `#00ff6a` | `#c4ff41` | link sobre a caixa escura do total |

Ficaram: branco, preto e sombras pretas, âmbar `#ffc857` do aviso do campo (estado; 12,28 no ônix) e o bege `#f4f1ef`
do lado "antes" da comparação (contraste proposital com o "depois").

Pares medidos: ônix no botão (menta-viva 16,08 / lima 15,94 / líquen 12,92); lima no ônix 15,94 e no verde-profundo 13,23;
texto `--el-suave` (0,68) 8,39 no ônix e 7,33 no verde-profundo; `--el-fraco` (0,6) 6,72 e 6,03; avatar lima com
texto ônix 15,94; verde-profundo como texto no branco 15,67 e no suave 14,74; nota boa verde-profundo na menta 13,84;
nota ruim `#9a2a11` em `#ffeae5` 6,69; erro `#ff9a82` no fundo do erro 8,50; cinzas no branco 4,84 (`#6e7278`),
6,04, 7,27, 11,05 e 6,52.

### 3b. E-mails transacionais (HEX sólido)

Corpo claro (`_layout.tsx`, `client-welcome.tsx`, `migration-notice.tsx`, `billing-reminder.tsx`, `send-contract-email/index.ts`):
cabeçalho ônix `#111111` com filete lima `#C4FF41`; corpo do layout e do contrato `#F4F4F4` → gelo `#EBECEE`; botão
lima com texto ônix (15,94:1; no layout e no contrato era ônix com texto neon); caixa de credenciais/fatura `#0D0D0D` →
verde-profundo `#05291C` (rótulo `#A5B6B0` 7,40; senha lima 13,23; divisória `#14503A`; nota `#D1D3D7` 10,45);
eyebrow, bolinha e "IQ" do rodapé `#00B84A` → verde-profundo `#05291C` (15,67 no branco, 13,25 no gelo);
títulos e links ônix; cinzas `#3a3a3a` → `#3A3C40` (11,05), `#6b6b6b`/`#8a8a8a`/`#9a9a9a` → `#5F6369`
(6,04 no branco, 5,11 no gelo; o `#9a9a9a` dava 2,8:1); bordas `#ECECEC`/`#E5E5E5` → `#E3E4E7`/`#DEE0E3`.

Cobrança (`billing-reminder.tsx`): cada estado ganhou `texto` (o tom que lê no branco) além do `accent` (que vai no
escuro). Em dia: accent lima, texto `#05291C`. Vence hoje: accent âmbar `#E8A400` (igual), texto `#9A4F04` (6,01; o
âmbar no branco dava 2,16). Atrasado: accent `#E5484D` → lava `#FF4F2A` (4,78 na caixa verde-profunda, ônix em cima
5,76), texto `#B83114` (6,02).

Corpo escuro (`aprovacao-pendente.tsx`, `produto-convite.tsx`, `aviso-do-painel.tsx`): corpo `#0D0D0D` → ônix;
cartão `#161616` → verde-profundo `#05291C`; eyebrow, botão e link `#00B84A` → lima (13,23; botão com texto ônix 15,94);
cinzas `#8A8A8A` → `#A5B6B0` (7,40) e `#6E6E6E` → `#9AABA5` (6,52); `#E6E6E6` 12,55 e `#BDBDBD` 8,34 ficaram; linha `#2A2A2A` → `#14503A`.

`mesa-proposta/index.ts` (e-mail da proposta): botão `#00A600` com texto branco → lima com texto ônix.
Lógica de envio igual em todos.

### 3c. Editor de vídeo e quadro animado

| Onde | Antes | Depois |
|---|---|---|
| `src/lib/editor/estilosDeTexto.ts` `VERDE_DA_CASA` | `#00FF66` | `#C4FF41` (`corSobre` continua dando ônix em cima) |
| `src/components/mesa-edicao/editor/motion/Pecas.tsx` `VERDE_ACELERIQ` | `#00FF66` | `#C4FF41` |
| `Inspector.tsx`, `PaineisDeTextoESom.tsx` (valor inicial do seletor de cor) | `#00ff66` | `#c4ff41` |
| `supabase/functions/mesa-foto/modulos/quadro-animado.ts` (forma, pílula de exemplo, primária sem paleta) | `#00ff66` | `#c4ff41` |
| `src/test/cnv-quadro-animado.test.ts` | espera `#00ff66` | espera `#c4ff41` |

Ficaram: `workers/supervisor/bandeja/bandeja.ps1` (o "verde" é o ponto de estado do semáforo verde/amarelo/vermelho
da bandeja, não a marca), finanças (`CashFlow`, `InvestorCapital`, categoria de dado) e as bases de referência de UX
(`src/lib/uiux/dados`, `supabase/functions/_shared/uiux/dados`).

## Correção de 02/12 (faixa lima)

Bug de produção (INF-13): faixa lima na largura toda, com um bloco ônix dentro, no quadro "Conteúdos" da Agenda
editorial (admin, escuro). Causa: o aviso "aprovados prontos para agendar" (`src/pages/EditorialCalendar.tsx`) era um
`.ds-accent` usado como faixa, com o botão `bg-foreground text-background` (no escuro, texto invisível dentro do
`.ds-accent`). Regra, tabela completa (arquivo, antes → depois, motivo) e contraste: `docs/design/SISTEMA.md`, seção
"Correção de 02/12 (faixa lima)".

| Token / ponto | Tema | Antes (rodada 2) | Depois |
|---|---|---|---|
| `--accent` | escuro | `78.6 100% 62.7%` (lima) | `158 55% 19%` (#164B38) |
| `--accent-foreground` | escuro | `0 0% 6.7%` (ônix) | `0 0% 98%` |
| `--accent` | claro | `73 83.6% 78.4%` (menta-viva) | `82.9 72.4% 94.3%` (suave #F3FBE6) |
| Faixa "aprovados prontos para agendar" | os dois | `.ds-accent` + botão `bg-foreground` | `bg-card` com borda + `botao.primario` |
| Dia Prioritário fora do dia | os dois | `bg-accent-soft` | `bg-card` com borda |
| `.el-nota-boa` (E-mail) | claro (mockup) | `#eaf8b0` | `#f3fbe6` |
| Ponto "standby" (Clientes) | os dois | `bg-accent` | `bg-accent-solid` |
| Selo "review" (Timeline) | os dois | `bg-accent/10 text-accent` | `bg-accent-soft text-primary` |

Pares novos: `popover-foreground / accent`, `muted-foreground / accent`. Resultado: 232 pares, 0 reprovados, 0 exceções.
