/**
 * As verificações de contraste dos tokens (WCAG 2.2 AA), numa lista só para o
 * script `npm run design:contraste` e para src/test/contraste-tokens.test.ts.
 * Imports relativos com ".ts" para o Node 24 rodar direto.
 */
import { MINIMO, lerTokensDoCss, razaoDeContraste, type MapaDeTokens } from "./contraste.ts";
import { CORES_DA_EMPRESA, SUPERFICIES_DA_TINTA, tonsDaCor } from "../produto/aparencia.ts";

export type Tema = "escuro" | "claro";

export interface Verificacao {
  grupo: "texto" | "grafico" | "empresa";
  tema: Tema;
  /** "frente / fundo", ex. "foreground / card" ou "azul: texto no botão". */
  par: string;
  razao: number;
  minimo: number;
  passa: boolean;
  /** Reprova o mínimo, mas é exceção decidida pelo dono (EXCECOES_DO_DONO). `passa` fica true. */
  excecao?: boolean;
}

/**
 * Exceções decididas pelo dono: pares que reprovam o mínimo e ainda assim passam (com piso).
 *
 * Histórico: 19/11/2026 o Almir manteve 145 80% 38% como exceção (verde do tema claro em vez do
 * `145 80% 34%` do PR #160; botão e anel em 2,59:1 no fundo e 2,91:1 no cartão). Eram 6 pares:
 * "claro|primary / background", "claro|primary / card", "claro|ring / background",
 * "claro|ring / card", "claro|verde: botão / background" e "claro|verde: botão / card".
 * Em 02/12/2026 a paleta 2027 a substitui no preview (branch rebrand/cores-2027): no claro o botão
 * e o anel são ônix (15,97:1 no fundo, 18,88:1 no cartão) e não sobra exceção nenhuma.
 * Se a paleta 2027 não for aprovada/publicada, esta exceção volta.
 */
export const EXCECOES_DO_DONO: ReadonlySet<string> = new Set<string>([]);
export const PISO_DA_EXCECAO = 2.5;

/** Pares de texto do painel (frente, fundo): 4,5:1. */
export const PARES_DE_TEXTO: Array<[string, string]> = [
  ["foreground", "background"],
  ["foreground", "card"],
  ["muted-foreground", "background"],
  ["muted-foreground", "card"],
  ["muted-foreground", "muted"],
  ["primary-text", "background"],
  ["primary-text", "card"],
  ["primary-text", "accent-soft"],
  ["primary-foreground", "primary"],
  ["accent-foreground", "accent"],
  // Correção de 02/12 (faixa lima): item de menu/lista com hover:bg-accent sem trocar a cor do texto.
  ["popover-foreground", "accent"],
  ["muted-foreground", "accent"],
  ["on-accent", "accent-solid"],
  ["on-accent-muted", "accent-solid"],
  ["on-accent", "accent-solid-deep"],
  ["on-accent-muted", "accent-solid-deep"],
  ["success", "card"],
  ["success", "success-soft"],
  ["warning", "card"],
  ["warning", "warning-soft"],
  ["info", "card"],
  ["info", "info-soft"],
  ["destructive", "card"],
  ["destructive", "danger-soft"],
  ["destructive-foreground", "destructive"],
  ["secondary-foreground", "secondary"],
  ["card-ink-foreground", "card-ink"],
  ["card-ink-muted", "card-ink"],
  ["card-ink-accent", "card-ink"],
  ["card-ink-accent", "card-ink-well"],
  ["sidebar-foreground", "sidebar-background"],
  // Paleta 2027 (02/12/2026): texto em cima do destaque do menu lateral (lima/ônix no escuro, ônix/lima no claro).
  ["sidebar-primary-foreground", "sidebar-primary"],
  // Rodada 2 (02/12/2026, escuro mais verde): texto nas superfícies que subiram de degrau no verde-profundo.
  ["popover-foreground", "popover"],
  ["foreground", "muted"],
  ["muted-foreground", "popover"],
  ["muted-foreground", "secondary"],
  ["primary-text", "muted"],
  ["sidebar-foreground", "sidebar-accent"],
  ["sidebar-accent-foreground", "sidebar-accent"],
];

/** Elementos gráficos (botão, anel, ícone) contra o que fica em volta: 3:1. */
export const PARES_GRAFICOS: Array<[string, string]> = [
  ["primary", "background"],
  ["primary", "card"],
  ["ring", "background"],
  ["ring", "card"],
  // Paleta 2027 (02/12/2026): botão de erro (lava) e o destaque do menu lateral.
  ["destructive", "background"],
  ["destructive", "card"],
  ["sidebar-primary", "sidebar-background"],
  ["sidebar-ring", "sidebar-background"],
  // Rodada 2 (02/12/2026): donut "Conteúdos do ciclo". Cada parte contra o cartão e as duas da legenda entre si.
  // (As três partes entre si não cabem juntas a 3:1 com o cartão: o respiro entre elas mostra o cartão.)
  ["donut-ciclo-1", "card"],
  ["donut-ciclo-2", "card"],
  ["donut-ciclo-3", "card"],
  ["donut-ciclo-1", "donut-ciclo-2"],
];

function linha(grupo: Verificacao["grupo"], tema: Tema, par: string, razao: number, minimo: number): Verificacao {
  if (razao < minimo && razao >= PISO_DA_EXCECAO && EXCECOES_DO_DONO.has(`${tema}|${par}`)) {
    return { grupo, tema, par, razao, minimo, passa: true, excecao: true };
  }
  return { grupo, tema, par, razao, minimo, passa: razao >= minimo };
}

function tokensDoPainel(tema: Tema, tokens: MapaDeTokens): Verificacao[] {
  const valor = (n: string) => {
    const v = tokens[`--${n}`];
    if (!v) throw new Error(`Token --${n} não existe no tema ${tema}`);
    return v;
  };
  return [
    ...PARES_DE_TEXTO.map(([a, b]) => linha("texto", tema, `${a} / ${b}`, razaoDeContraste(valor(a), valor(b)), MINIMO.texto)),
    ...PARES_GRAFICOS.map(([a, b]) => linha("grafico", tema, `${a} / ${b}`, razaoDeContraste(valor(a), valor(b)), MINIMO.grafico)),
  ];
}

function coresDaEmpresa(tema: Tema, tokens: MapaDeTokens): Verificacao[] {
  const fundo = tokens["--background"];
  const cartao = tokens["--card"];
  const saida: Verificacao[] = [];
  for (const c of CORES_DA_EMPRESA) {
    const t = tonsDaCor(c.id, tema === "claro" ? "light" : "dark");
    const tinta = SUPERFICIES_DA_TINTA[tema === "claro" ? "light" : "dark"];
    const n = c.id;
    saida.push(
      linha("empresa", tema, `${n}: texto no botão`, razaoDeContraste(t.textoNoBotao, t.tom), MINIMO.texto),
      linha("empresa", tema, `${n}: botão / background`, razaoDeContraste(t.tom, fundo), MINIMO.grafico),
      linha("empresa", tema, `${n}: botão / card`, razaoDeContraste(t.tom, cartao), MINIMO.grafico),
      linha("empresa", tema, `${n}: texto / background`, razaoDeContraste(t.tomDoTexto, fundo), MINIMO.texto),
      linha("empresa", tema, `${n}: texto / card`, razaoDeContraste(t.tomDoTexto, cartao), MINIMO.texto),
    );
    // Verde não troca variável nenhuma (fica o tema do painel, conferido acima); as outras trocam também estes.
    if (n === "verde") continue;
    saida.push(
      linha("empresa", tema, `${n}: texto / accent-soft`, razaoDeContraste(t.tomDoTexto, t.suave), MINIMO.texto),
      linha("empresa", tema, `${n}: on-accent / accent-solid-deep`, razaoDeContraste(t.textoNoBotao, t.fundo), MINIMO.texto),
      linha("empresa", tema, `${n}: on-accent-muted / accent-solid`, razaoDeContraste(t.apagado, t.tom), MINIMO.texto),
      linha("empresa", tema, `${n}: on-accent-muted / accent-solid-deep`, razaoDeContraste(t.apagado, t.fundo), MINIMO.texto),
      linha("empresa", tema, `${n}: card-ink-accent / card-ink`, razaoDeContraste(t.tomDaTinta, tinta.cartao), MINIMO.texto),
      linha("empresa", tema, `${n}: card-ink-accent / card-ink-well`, razaoDeContraste(t.tomDaTinta, tinta.poco), MINIMO.texto),
      linha("empresa", tema, `${n}: texto no destaque / card-ink-accent`, razaoDeContraste(tinta.textoNoBotao, t.tomDaTinta), MINIMO.texto),
    );
  }
  return saida;
}

/** Todas as verificações a partir do texto do src/index.css. */
export function verificarTokens(css: string): Verificacao[] {
  const { escuro, claro } = lerTokensDoCss(css);
  return [...tokensDoPainel("escuro", escuro), ...tokensDoPainel("claro", claro), ...coresDaEmpresa("escuro", escuro), ...coresDaEmpresa("claro", claro)];
}
