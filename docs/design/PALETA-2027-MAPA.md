# Paleta Aceleriq 2027 no painel: mapa de tokens (02/12/2026, preview)

Branch `rebrand/cores-2027`. Só cor: layout, componentes, texto, rotas, lógica e banco não mudaram.
Fonte aprovada: `aceleriq-base-2027/rebranding/04-design-system/design-system/tokens.css`.
Regra e razões de contraste: `docs/design/SISTEMA.md`, seção 0.1, "Paleta Aceleriq 2027".

## Primitivas usadas

| Primitiva | HEX | HSL do token | Onde |
|---|---|---|---|
| lima | `#C4FF41` | `78.6 100% 62.7%` | Cor da marca: botão, anel, ativo e gráfico no escuro; texto do botão e cartão `.ds-accent` no claro |
| menta-viva | `#E2F69A` | `73 83.6% 78.4%` | `--accent` do claro (hover de menu/ghost) |
| menta | `#EAF8B0` | `71 83% 83%` | `--accent-soft` e `--success-soft` do claro |
| suave | `#F3FBE6` | `82.9 72.4% 94.3%` | `--accent` do portal de membros (claro) |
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
| `--accent` | escuro | `145 100% 50%` (#00ff6a) | `78.6 100% 62.7%` (#c4ff41, lima) | Hover de menu/ghost, destaque |
| `--accent-foreground` | escuro | `150 30% 4%` (#070d0a) | `0 0% 6.7%` (#111111, ônix) | Texto no accent |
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
| `--accent` | claro | `145 80% 38%` (#13ae54) | `73 83.6% 78.4%` (#e2f69a, menta-viva) | Hover de menu/ghost, destaque |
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
- Cores que são dado do cliente (paleta da marca, gráfico de redes sociais, status editorial).
- Paletas de categoria das finanças (`CashFlow.tsx`, `InvestorCapital.tsx`): revertidas na revisão do Codex (02/12).
- `src/pages/email-landing.css` (página de venda pública do E-mail, identidade própria com o neon).
- `hsl(142, 71%, 45%)` de "Mensagens" nos relatórios (verde de estado/WhatsApp, não o da marca).
- E-mails transacionais em `supabase/functions/_shared/**` (fora do escopo).
