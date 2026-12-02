/**
 * Ordem da simulação da grade (Mesa > Redes > Instagram > Simulação).
 *
 * As regras de "o que vai ao ar e em que ordem" moravam só na tela
 * (src/components/mesa/instagram/calendario-da-grade.ts). Em 02/12/2026 a
 * leitura do MCP (aceleriq_simulacao_grade) passou a precisar da MESMA ordem,
 * então a parte pura veio para cá e a tela reexporta: uma regra só, lida pela
 * tela, pela função mesa-instagram e pelo Vitest.
 *
 * - travaDoItem: o que não se move (publicado ou já agendado na Meta);
 * - dataEfetiva: a data do rascunho da tela quando há, senão a do post;
 * - ordemPorData: ordem de ir ao ar (por data; sem data no fim, na ordem dada);
 * - proximosDaSimulacao e itemEnxutoDaSimulacao: os próximos N da simulação,
 *   só com o que pode sair do painel (sem caminho de arquivo, sem legenda,
 *   sem a peça do Estúdio).
 *
 * O servidor não enxerga o que fica só no navegador de cada pessoa (rascunho
 * de datas, post tirado da simulação e arte do acervo posta na simulação):
 * a leitura do MCP mostra a simulação como ela abre num navegador limpo.
 *
 * Puro: sem Deno, sem rede e sem banco, sem regex moderna. Sem travessão.
 */

export type ItemDoCalendario = {
  id: string;
  titulo: string;
  formato: string;
  origem: string;
  data: string | null;
  /** O que veio do rascunho privado da equipe (a data dele é só para a simulação). */
  rascunho?: { data: boolean } | null;
  estado?: string | null;
  peca?: { entrega_status?: unknown; id?: unknown } | Record<string, unknown> | null;
  publicacao?: { status?: unknown } | Record<string, unknown> | null;
};

export type Rascunho = Record<string, string>;

export function statusDaPublicacao(i: ItemDoCalendario): string {
  return String((i.publicacao && (i.publicacao as Record<string, unknown>).status) || "");
}

/** Motivo de não poder mover (null = pode mover). */
export function travaDoItem(i: ItemDoCalendario): string | null {
  const pub = statusDaPublicacao(i);
  if (pub === "published") return "Já publicado no Instagram.";
  const entrega = String((i.peca && (i.peca as Record<string, unknown>).entrega_status) || "");
  if (pub === "scheduled" || entrega === "agendado") return "Já agendado na Meta. Para mudar, desfaça em Publicar em.";
  return null;
}

/** A data que vale na simulação: a do rascunho, senão a de hoje do post. */
export function dataEfetiva(i: ItemDoCalendario, r: Rascunho): string | null {
  if (!travaDoItem(i) && r[i.id]) return r[i.id];
  return i.data;
}

/** Ordem de ir ao ar: por data efetiva; sem data no fim, na ordem dada. */
export function ordemPorData<T extends ItemDoCalendario>(itens: T[], r: Rascunho): T[] {
  const indice: Record<string, number> = {};
  itens.forEach((i, k) => (indice[i.id] = k));
  return itens.slice().sort((a, b) => {
    const da = dataEfetiva(a, r);
    const db = dataEfetiva(b, r);
    if (da && db) return Date.parse(da) - Date.parse(db) || indice[a.id] - indice[b.id];
    if (da) return -1;
    if (db) return 1;
    return indice[a.id] - indice[b.id];
  });
}

// ------------------------------------------------------------------ leitura do MCP (02/12/2026)

/** Quantos posts a leitura da simulação devolve: os próximos a ir ao ar. */
export const PROXIMOS_NA_SIMULACAO = 12;

/** Como a ordem é dita a quem lê (a mesma frase na função e no MCP). */
export const ORDEM_DA_SIMULACAO = "Ordem de ir ao ar: por data crescente; post sem data vai para o fim, na ordem da grade planejada. A posição 1 é o próximo a sair; na grade do perfil ele aparece por último, porque o mais novo fica no canto de cima.";

/**
 * Os próximos da simulação, na ordem e com a data que a tela mostra: a mesma
 * conta de usePlanejamento (ordemPorData, depois a data efetiva, depois os
 * tirados da simulação). Sem rascunho e sem `fora`, é a simulação de um
 * navegador limpo.
 */
export function proximosDaSimulacao<T extends ItemDoCalendario>(
  itens: T[],
  limite: number = PROXIMOS_NA_SIMULACAO,
  rascunho: Rascunho = {},
  fora: string[] = [],
): T[] {
  const n = Math.max(0, Math.min(Math.floor(Number(limite)) || 0, PROXIMOS_NA_SIMULACAO));
  return ordemPorData(itens, rascunho)
    .map((i) => ({ ...i, data: dataEfetiva(i, rascunho) }))
    .filter((i) => fora.indexOf(i.id) < 0)
    .slice(0, n);
}

export type ItemEnxutoDaSimulacao = {
  /** 1 = o próximo a ir ao ar. */
  posicao: number;
  id: string;
  titulo: string;
  /** Data e hora (ISO, UTC) em que vai ao ar; null quando ainda não tem. */
  data: string | null;
  data_confirmada: boolean;
  /** carrossel, estatico, foto, reel ou outro. */
  formato: string;
};

/** Só o que a leitura do MCP mostra de cada post: nada de caminho, legenda, lâminas ou peça. */
export function itemEnxutoDaSimulacao(i: ItemDoCalendario & { data_confirmada?: boolean }, posicao: number): ItemEnxutoDaSimulacao {
  return {
    posicao,
    id: String(i.id),
    titulo: String(i.titulo || ""),
    data: i.data || null,
    data_confirmada: i.data_confirmada === true,
    formato: String(i.formato || "outro"),
  };
}
