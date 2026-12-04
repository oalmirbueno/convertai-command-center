/**
 * Pedido integral (04/12/2026). Puro: sem Deno, sem banco, sem IA. A tela, a
 * função e os testes leem o mesmo arquivo. Sem travessão. Sem lookbehind,
 * propriedade Unicode ou grupo nomeado em regex (Safari 11).
 *
 * Pedido do dono: o texto que a equipe escreveu (várias linhas, a última
 * restrição no fim) chega inteiro ao diretor e ao gerador. Antes ele era
 * cortado calado em 2.000 ou 3.000 caracteres, achatado numa linha só em
 * alguns caminhos e nunca chegava ao gerador de imagem.
 *
 * Regras:
 * - o pedido é guardado e repassado como veio (só as quebras CRLF viram LF e
 *   os espaços no fim de cada linha saem); nada é cortado. Acima do teto
 *   (alto), a função recusa com erro claro em vez de cortar;
 * - a copy que a equipe escreveu de forma explícita ("Copy:", "Texto da
 *   arte:", "Texto exato:") fica num bloco separado das instruções; pedida
 *   literal ("literal", "palavra por palavra", "exatamente como está"), ela
 *   vira o texto exato da lâmina e não é reescrita nem enxugada;
 * - ao gerador vai só como instrução (nada deste bloco é escrito na arte), com
 *   a última ordem da equipe por último, valendo sobre a anterior.
 */

/** Teto do pedido (e da instrução ao diretor): alto; acima dele a função recusa com erro claro. */
export const MAX_CHARS_DO_PEDIDO_INTEGRAL = 12_000;

/** O pedido como a equipe escreveu: quebras de linha mantidas, sem corte. */
export function pedidoIntegral(v: unknown): string {
  if (v == null) return "";
  return String(v)
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.replace(/[ \t]+$/, ""))
    .join("\n")
    .trim();
}

/** Mensagem de erro quando o pedido passa do teto (null quando cabe). Nunca corta. */
export function erroDoTamanhoDoPedido(texto: string, max = MAX_CHARS_DO_PEDIDO_INTEGRAL, rotulo = "O pedido"): string | null {
  const n = String(texto || "").length;
  if (n <= max) return null;
  return `${rotulo} tem ${n.toLocaleString("pt-BR")} caracteres; o limite é ${max.toLocaleString("pt-BR")}. Nada foi cortado: resuma ou mande o texto longo como arquivo (PDF, Word ou texto).`;
}

// ------------------------------------------------------------------ copy da equipe

export interface CopyDaEquipe {
  /** A copy como a equipe escreveu (quebras de linha mantidas). */
  texto: string;
  /** A equipe pediu literal: o texto exato é este, sem reescrita nem encurtamento. */
  literal: boolean;
}

const ROTULO_DA_COPY = /^[ \t]*(?:[-*•][ \t]*)?(copy(?: (?:exata|literal))?|texto (?:exato|literal)|texto (?:da|na|para a) (?:arte|pe[cç]a|imagem|l[aâ]mina|capa)|texto do post)[ \t]*(?:\(([^)]{0,60})\))?[ \t]*[:：][ \t]*(.*)$/i;
const MARCA_DA_LAMINA = /^[ \t]*(?:[-*•][ \t]*)?(?:(?:l[aâ]mina|card|slide|tela|p[aá]gina)[ \t]*(\d{1,2})|(capa))[ \t]*[:：.)-][ \t]*(.*)$/i;
const ROTULO_DE_INSTRUCAO = /^[ \t]*(?:[-*•][ \t]*)?(obs|observa[cç][aã]o|restri[cç][aã]o|importante|instru[cç][aã]o|instru[cç][oõ]es|pedido|nota|aten[cç][aã]o|regra|visual|estilo|layout|composi[cç][aã]o)[ \t]*[:：]/i;
const DIRECAO_VISUAL_NA_COPY = /^[ \t]*(?:[-*•][ \t]*)?(?:sem|evite|n[aã]o use|n[aã]o coloque|nada de)\s+(?:caixas?|tarjas?|faixas?|pain[eé]is|molduras?|gradientes?|vermelho|azul|copiar a refer[eê]ncia)(?=\s|[.,;:!?]|$)/i;
const PEDE_LITERAL = /(literal|palavra por palavra|ipsis litteris|exatamente como (?:est[aá]|escrevi|escrito|veio)|sem mudar (?:nada|uma v[ií]rgula|o texto|a copy|uma palavra)|n[aã]o (?:mude|altere|reescreva|encurte|resuma|mexa (?:n[ao]))\s+(?:o texto|a copy|nada))/i;

const semAspas = (t: string) => {
  const s = t.trim();
  const m = /^["“']([\s\S]*)["”']$/.exec(s);
  return m ? m[1].trim() : s;
};

/**
 * Separa a copy explícita das instruções. A copy começa na linha com o
 * rótulo ("Copy:", "Texto da arte:", "Texto exato (literal):") e vai até a
 * primeira linha em branco ou o próximo rótulo de instrução ("Obs:",
 * "Restrição:"...). Sem rótulo: copy null e as instruções são o pedido todo.
 */
export function copyDoPedido(pedido: string): { instrucoes: string; copy: CopyDaEquipe | null } {
  const linhas = pedidoIntegral(pedido).split("\n");
  const fora: string[] = [];
  const copy: string[] = [];
  let rotulo = "";
  let achou = false;
  let dentro = false;
  let aspas = "";
  let linhasEmBranco = 0;
  const acrescentar = (linha: string) => {
    const aparada = linha.trim();
    if (!copy.length) aspas = aparada[0] === "“" ? "”" : aparada[0] === '"' ? '"' : "";
    copy.push(linha);
    if (aspas && aparada.length > 1 && aparada.endsWith(aspas)) {
      dentro = false;
      aspas = "";
    }
  };
  for (const linha of linhas) {
    const m = !achou ? ROTULO_DA_COPY.exec(linha) : null;
    if (m) {
      achou = true;
      dentro = true;
      rotulo = `${m[1]} ${m[2] || ""}`;
      if (m[3] && m[3].trim()) acrescentar(m[3]);
      continue;
    }
    if (dentro) {
      if (aspas) {
        acrescentar(linha);
        continue;
      }
      if (!linha.trim()) {
        if (copy.length) linhasEmBranco++;
        continue;
      }
      if (linhasEmBranco && !MARCA_DA_LAMINA.test(linha)) {
        dentro = false;
        fora.push(linha);
        continue;
      }
      if (linhasEmBranco) {
        copy.push(...Array(linhasEmBranco).fill(""));
        linhasEmBranco = 0;
      }
      // Rótulo de instrução ou a ordem sobre a própria copy ("não mude a copy", "literal") fecham o bloco.
      if (ROTULO_DE_INSTRUCAO.test(linha) || PEDE_LITERAL.test(linha) || DIRECAO_VISUAL_NA_COPY.test(linha)) {
        dentro = false;
        fora.push(linha);
        continue;
      }
      acrescentar(linha);
      continue;
    }
    fora.push(linha);
  }
  const texto = semAspas(copy.join("\n"));
  const instrucoes = fora.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  if (!achou || !texto) return { instrucoes: pedidoIntegral(pedido), copy: null };
  const literal = /exato|literal/i.test(rotulo) || PEDE_LITERAL.test(rotulo) || PEDE_LITERAL.test(instrucoes);
  return { instrucoes, copy: { texto, literal } };
}

/** Copy gravada (direcao.arte_rapida.copy), lida com cuidado. */
export function copyGravada(v: unknown): CopyDaEquipe | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const texto = typeof o.texto === "string" ? pedidoIntegral(o.texto) : "";
  return texto ? { texto, literal: o.literal === true } : null;
}

/**
 * A copy por lâmina. "Lâmina 2:", "Card 2:", "Slide 2:" ou "Capa:" marcam a
 * lâmina; sem marca, uma lâmina só leva tudo e o carrossel divide pelos
 * parágrafos quando o número bate. Null quando não dá para saber.
 */
export function copyPorLamina(copy: string, ordens: number[]): Record<number, string> | null {
  if (!ordens.length) return null;
  const linhas = pedidoIntegral(copy).split("\n");
  const marca = MARCA_DA_LAMINA;
  const partes: Record<number, string[]> = {};
  let atual: number | null = null;
  let marcadas = 0;
  for (const l of linhas) {
    const m = marca.exec(l);
    if (m) {
      atual = m[2] ? ordens[0] : Number(m[1]);
      marcadas++;
      partes[atual] = partes[atual] || [];
      if (m[3] && m[3].trim()) partes[atual].push(m[3]);
      continue;
    }
    if (atual !== null) partes[atual].push(l);
  }
  const limpar = (ls: string[]) => semAspas(ls.join("\n").replace(/^\n+|\n+$/g, ""));
  if (marcadas) {
    const saida: Record<number, string> = {};
    for (const k of Object.keys(partes)) {
      const o = Number(k);
      const t = limpar(partes[o]);
      if (t && ordens.indexOf(o) >= 0) saida[o] = t;
    }
    return Object.keys(saida).length ? saida : null;
  }
  const inteira = semAspas(pedidoIntegral(copy));
  if (ordens.length === 1) return inteira ? { [ordens[0]]: inteira } : null;
  const paragrafos = inteira.split(/\n[ \t]*\n/).map((p) => p.trim()).filter(Boolean);
  if (paragrafos.length !== ordens.length) return null;
  const saida: Record<number, string> = {};
  ordens.forEach((o, i) => (saida[o] = paragrafos[i]));
  return saida;
}

/**
 * A copy literal no texto exato das lâminas (as outras ficam como o diretor
 * escreveu). `blocos` monta os blocos do texto novo. Devolve as lâminas e as
 * ordens que ficaram literais; sem como distribuir, nenhuma muda e vem o aviso.
 */
export function aplicarCopyLiteral<C extends { ordem: number; funcao: string; texto_exato: string; blocos?: unknown; texto_literal?: boolean }>(
  cards: C[],
  copy: CopyDaEquipe | null,
  blocos: (texto: string, funcao: string) => unknown,
): { cards: C[]; literais: number[]; aviso: string | null } {
  if (!copy || !copy.literal || !cards.length) return { cards, literais: [], aviso: null };
  const porLamina = copyPorLamina(copy.texto, cards.map((c) => c.ordem));
  if (!porLamina) {
    return {
      cards,
      literais: [],
      aviso: `A copy literal tem ${cards.length > 1 ? "um texto para várias lâminas" : "um formato que não deu para ler"}: marque cada parte com "Lâmina 1:", "Lâmina 2:"... para ela entrar palavra por palavra.`,
    };
  }
  const literais: number[] = [];
  const saida = cards.map((c) => {
    const t = porLamina[c.ordem];
    if (!t) return c;
    literais.push(c.ordem);
    return { ...c, texto_exato: t, blocos: blocos(t, c.funcao), texto_literal: true };
  });
  return { cards: saida, literais, aviso: null };
}

/** Ordens das lâminas com copy literal (não entram na revisão, no enxugar nem na escolha da capa). */
export function ordensLiterais(cards: Array<{ ordem: number; texto_literal?: boolean }>): number[] {
  return cards.filter((c) => c.texto_literal === true).map((c) => c.ordem);
}

// ------------------------------------------------------------------ ao gerador

/**
 * O pedido da equipe no prompt da imagem, só como instrução (nada é escrito
 * na arte). `pedido`: o pedido que criou a peça (sem a copy, que está no
 * texto exato); `ultimaOrdem`: o último pedido ao diretor, que vale sobre o
 * anterior. Vazio sem nenhum dos dois (o prompt de sempre, byte a byte).
 */
export function blocoDoPedidoParaOGerador(e: { pedido?: string | null; revisao?: string | null; ultimaOrdem?: string | null; copyLiteral?: boolean }): string {
  const pedido = pedidoIntegral(e.pedido);
  const revisao = pedidoIntegral(e.revisao);
  const ultima = pedidoIntegral(e.ultimaOrdem);
  if (!pedido && !revisao && !ultima) return "";
  return [
    "PEDIDO DA EQUIPE PARA ESTA PEÇA (instrução para você, gerador: nada deste bloco é escrito na arte; o texto da arte é só o TEXTO EXATO)",
    "- Siga cada linha do pedido, inclusive as restrições do fim. Em conflito, vale o pedido sobre as escolhas de composição deste prompt, nunca sobre o texto exato, a logo oficial e as fotos do cliente.",
    pedido ? `Pedido:\n${pedido}` : "",
    revisao && revisao !== pedido ? `Revisão do pedido (vale sobre o original no que for diferente):\n${revisao}` : "",
    ultima && ultima !== revisao && ultima !== pedido ? `Última ordem da equipe (vale sobre as anteriores no que for diferente):\n${ultima}` : "",
    e.copyLiteral ? "- A copy desta lâmina foi dada pela equipe, literal: escreva o texto exato palavra por palavra, mantendo maiúsculas, minúsculas, acentos e pontuação." : "",
  ].filter(Boolean).join("\n");
}

export type PedidoConfirmado = { texto: string; em: number };

export function lerPedidoConfirmado(v: unknown): PedidoConfirmado | null {
  if (!v || typeof v !== "object") return null;
  const { texto, em } = v as Partial<PedidoConfirmado>;
  return typeof texto === "string" && texto.length > 0 && texto.length <= MAX_CHARS_DO_PEDIDO_INTEGRAL &&
    typeof em === "number" && Number.isFinite(em) && em > 0
    ? { texto, em }
    : null;
}

/** Uma ordem de conjunto mais recente substitui a anterior de uma lâmina, e vice-versa. */
export function pedidoConfirmadoDaLamina(
  daLamina: PedidoConfirmado | undefined,
  doConjunto: PedidoConfirmado | undefined,
): PedidoConfirmado | undefined {
  return daLamina && (!doConjunto || daLamina.em >= doConjunto.em) ? daLamina : doConjunto;
}

/**
 * 04/12/2026 (dono: "respiro na cena, contraste por cor e peso; caixa só quando eu pedir"): o pedido da equipe,
 * a última ordem ou as regras do kit pedem caixa, painel, faixa, tarja, box, cartão ou bloco atrás do texto.
 * Só a forma afirmativa ligada ao texto conta: "sem caixa", "nada de tarja" e as faixas de guia (corte de
 * prévia, faixa de 128 px, faixa de baixo do arranjo) não contam.
 */
export function pedeCaixaNoTexto(...textos: Array<string | null | undefined>): boolean {
  // "caixa alta" e "caixa baixa" são o desenho da letra, não uma caixa atrás do texto.
  const forma = "(?:caixa(?! +(?:alta|baixa))|caixinha|painel|faixa|tarja|box|cart[aã]o|ret[aâ]ngulo|bloco s[oó]lido|bloco de cor|fundo s[oó]lido)";
  const texto = "(?:textos?|t[ií]tulos?|headline|letras?|copy|frases?|chamada)";
  const pede = new RegExp(
    `(?:${forma}[^.;]{0,30}?(?:atr[aá]s|por tr[aá]s|embaixo|debaixo|sob|para|pro|com|no|na|do|da) +(?:d[oa]s? +|o +|a +)?${texto})` +
      `|(?:${texto}[^.;]{0,20}?(?:dentro d[eoa]|em|numa?|sobre|com) +(?:uma? +)?${forma})`,
    "i",
  );
  const nega = new RegExp(`(?:sem|nada de|nenhuma?|n[aã]o (?:use|usar|quero|coloque|ponha|p[oô]r)|evite|proibid[oa]) +(?:[a-zà-ú]+ +){0,2}${forma}`, "i");
  for (const textoPedido of textos) {
    const frases = String(textoPedido || "").split(/[.;!?\n]+/).reverse();
    for (const frase of frases) {
      const ligadaAoTexto = pede.test(frase);
      if (nega.test(frase) && (ligadaAoTexto || !/\blogo(?:marca)?s?\b/i.test(frase))) return false;
      if (ligadaAoTexto) return true;
    }
  }
  return false;
}
