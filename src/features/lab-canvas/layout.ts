import { ETAPAS } from "./catalogo";
import type { EtapaDoMapa, NivelDoMapa, SetaDoMapa } from "./tipos";

/**
 * Posições do canvas. A etapa nasce numa célula da grade (coluna/linha dos
 * modelos) e, depois do primeiro arrasto, passa a ter posição livre (x, y =
 * centro do cartão, em px do mundo), sempre alinhada à grade de GRADE px.
 */
export const TAMANHO = {
  pagina: { w: 224, h: 196 },
  canal: { w: 112, h: 112 },
  bloco: { w: 224, h: 104 },
};
/** Tamanho escolhido no nó (compacto, normal, grande). */
export const FATOR_DO_TAMANHO = { compacto: 0.8, normal: 1, grande: 1.3 } as const;
/** Nota e caixa de texto livre. */
export const TAMANHO_DA_NOTA = { w: 208, h: 136 };
export const PASSO_X = 300;
export const PASSO_Y = 216;
export const MARGEM = 40;
/** Passo do encaixe ao soltar um cartão. */
export const GRADE = 16;

export function tamanhoDa(e: EtapaDoMapa) {
  const forma = e.tipo === "nota" ? "nota" : ETAPAS[e.tipo].forma;
  const base = e.tipo === "nota" ? TAMANHO_DA_NOTA : TAMANHO[ETAPAS[e.tipo].forma];
  const f = FATOR_DO_TAMANHO[e.tamanho || "normal"];
  const padrao = f === 1 ? base : { w: Math.round(base.w * f), h: Math.round(base.h * f) };
  // INF-27: medida da alça de tamanho manda (o círculo do canal continua redondo).
  const w = typeof e.largura === "number" ? e.largura : padrao.w;
  const h = typeof e.altura === "number" ? e.altura : padrao.h;
  if (forma === "canal" && (typeof e.largura === "number" || typeof e.altura === "number")) { const l = Math.max(w, h); return { w: l, h: l }; }
  return { w, h };
}

/** Menor tamanho de cada forma na alça (abaixo disso o nome não cabe). */
export const MINIMO_DA_FORMA = { pagina: { w: 160, h: 140 }, canal: { w: 80, h: 80 }, bloco: { w: 160, h: 72 }, nota: { w: 144, h: 88 } } as const;

/** Medida nova pela alça: encaixa na grade e respeita o mínimo da forma (e o máximo salvo). */
export function medidaDaAlca(e: EtapaDoMapa, w: number, h: number) {
  const forma = e.tipo === "nota" ? "nota" : ETAPAS[e.tipo].forma;
  const min = MINIMO_DA_FORMA[forma];
  const lim = (v: number, m: number) => Math.max(m, Math.min(1600, encaixar(v)));
  if (forma === "canal") { const l = lim(Math.max(w, h), min.w); return { largura: l, altura: l }; }
  return { largura: lim(w, min.w), altura: lim(h, min.h) };
}

export function centroDa(e: EtapaDoMapa) {
  if (typeof e.x === "number" && typeof e.y === "number") return { cx: e.x, cy: e.y };
  return { cx: MARGEM + e.coluna * PASSO_X + PASSO_X / 2, cy: MARGEM + e.linha * PASSO_Y + PASSO_Y / 2 };
}

/** Posição (canto de cima, à esquerda) e centro da etapa. */
export function posicaoDa(e: EtapaDoMapa) {
  const t = tamanhoDa(e);
  const { cx, cy } = centroDa(e);
  return { x: Math.round(cx - t.w / 2), y: Math.round(cy - t.h / 2), w: t.w, h: t.h, cx, cy };
}

/** Caixa que envolve todas as etapas (com folga para a etiqueta de preço e o nome embaixo). */
export function caixaDoNivel(nivel: NivelDoMapa, desloc?: (e: EtapaDoMapa) => EtapaDoMapa) {
  if (!nivel.etapas.length) return { x: 0, y: 0, w: PASSO_X * 3, h: PASSO_Y * 2 };
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const e0 of nivel.etapas) {
    const p = posicaoDa(desloc ? desloc(e0) : e0);
    // O canal tem nome e legenda embaixo do círculo (texto acima do centro + ~50); preço e rótulos
    // de seta ficam até ~20 acima do cartão.
    const abaixo = ETAPAS[e0.tipo].forma === "canal" ? 50 : 8;
    x0 = Math.min(x0, p.x - 16); y0 = Math.min(y0, p.y - 16);
    x1 = Math.max(x1, p.x + p.w + 16); y1 = Math.max(y1, p.y + p.h + abaixo);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

export function limitesDo(nivel: NivelDoMapa) {
  const c = caixaDoNivel(nivel);
  return { w: c.w + MARGEM, h: c.h + MARGEM };
}

/** Escala para caber na área (auto-fit), sem passar de 1 (nunca estica) nem ficar ilegível. */
/** Menor zoom inicial: abaixo disso o texto dos cartões fica pequeno demais para ler. */
export const ZOOM_MINIMO_INICIAL = 0.75;

/**
 * Escala inicial: cabe na área (auto-fit), sem passar de 1 (nunca estica). Se caber pediria menos
 * que 75% (t145u: "usar a tela inteira"), fica em 75% e o canvas se move arrastando o fundo.
 */
export function escalaParaCaber(area: { w: number; h: number }, mundo: { w: number; h: number }) {
  if (area.w <= 0 || area.h <= 0) return 1;
  const cabe = Math.min(area.w / mundo.w, area.h / mundo.h, 1);
  return Math.max(zoomMinimoPara(area.w), Math.round(cabe * 1000) / 1000);
}

/** Posição da vista para o conteúdo: centraliza quando cabe; quando passa da área, alinha pelo começo (esquerda/topo). */
export function posicaoDaVista(area: { w: number; h: number }, caixa: { x: number; y: number; w: number; h: number }, s: number, folga = 6) {
  const eixo = (a: number, inicio: number, tamanho: number) => (tamanho * s + folga * 2 <= a ? (a - tamanho * s) / 2 - inicio * s : folga - inicio * s);
  return { x: eixo(area.w, caixa.x, caixa.w), y: eixo(area.h, caixa.y, caixa.h) };
}

export const encaixar = (v: number, passo = GRADE) => Math.round(v / passo) * passo;

/** Próxima posição livre (etapa nova): primeira linha vazia da coluna depois da última, sem cobrir ninguém. */
export function celulaLivre(nivel: NivelDoMapa, coluna?: number): { coluna: number; linha: number } {
  const col = coluna ?? (nivel.etapas.length ? Math.max(...nivel.etapas.map((e) => e.coluna)) + 1 : 0);
  const ocupa = (c: number, l: number) => {
    const cx = MARGEM + c * PASSO_X + PASSO_X / 2, cy = MARGEM + l * PASSO_Y + PASSO_Y / 2;
    return nivel.etapas.some((e) => { const q = centroDa(e); return Math.abs(q.cx - cx) < PASSO_X * 0.7 && Math.abs(q.cy - cy) < PASSO_Y * 0.7; });
  };
  let linha = 0;
  while (ocupa(col, linha)) linha++;
  return { coluna: col, linha };
}

/** Ponto de saída/entrada da seta na borda do cartão, na direção do outro. */
export function pontaDaSeta(de: EtapaDoMapa, para: EtapaDoMapa) {
  const a = posicaoDa(de), b = posicaoDa(para);
  const borda = (p: typeof a, alvo: { cx: number; cy: number }) => {
    const dx = alvo.cx - p.cx, dy = alvo.cy - p.cy;
    if (Math.abs(dx) * p.h >= Math.abs(dy) * p.w) {
      const x = p.cx + Math.sign(dx || 1) * (p.w / 2 + 6);
      return { x, y: p.cy + (dy * (p.w / 2)) / (Math.abs(dx) || 1) * 0.35, lado: "h" as const };
    }
    const y = p.cy + Math.sign(dy || 1) * (p.h / 2 + 6);
    return { x: p.cx + (dx * (p.h / 2)) / (Math.abs(dy) || 1) * 0.35, y, lado: "v" as const };
  };
  return { de: borda(a, b), para: borda(b, a) };
}


// ------------------------------------------------------------------ distribuição na tela (t145u)

/** Menor passo entre colunas/linhas: abaixo disso os valores nas setas encostam nos cartões. */
export const PASSO_X_MINIMO = 248;
export const PASSO_Y_MINIMO = 216;
const PASSO_X_MAXIMO = 380;
const PASSO_Y_MAXIMO = 330;
const BORDA = 40;
/** Em telas abaixo de 1400 px de largura (ex.: 1280x800) o piso cai para 70% para o funil inteiro caber. */
export const zoomMinimoPara = (largura: number) => (largura > 0 && largura < 1400 ? 0.7 : ZOOM_MINIMO_INICIAL);

export type Grade = { px: number; py: number };

/**
 * Distribui o funil na área disponível: as etapas que ainda estão na grade (sem x/y) ganham um
 * passo que estica até preencher a largura E a altura da tela, e a escala fica entre 75% e 100%.
 * Etapas com posição livre (já arrastadas) ficam onde estão. Devolve o nível com x/y em todas.
 */
export function distribuir(nivel: NivelDoMapa, area: { w: number; h: number }): { nivel: NivelDoMapa; grade: Grade; s: number } {
  const naGrade = nivel.etapas.filter((e) => typeof e.x !== "number" || typeof e.y !== "number");
  if (!naGrade.length || area.w <= 0 || area.h <= 0) return { nivel, grade: { px: PASSO_X, py: PASSO_Y }, s: 1 };
  const cols = Math.max(...naGrade.map((e) => e.coluna)) + 1;
  const rows = Math.max(...naGrade.map((e) => e.linha)) + 1;
  const largura = (px: number) => cols * px + BORDA * 2;
  const altura = (py: number) => rows * py + BORDA * 2;
  const s = Math.max(zoomMinimoPara(area.w), Math.min(1, area.w / largura(PASSO_X_MINIMO), area.h / altura(PASSO_Y_MINIMO)));
  const px = encaixar(Math.max(PASSO_X_MINIMO, Math.min(PASSO_X_MAXIMO, (area.w / s - BORDA * 2) / cols)));
  const py = encaixar(Math.max(PASSO_Y_MINIMO, Math.min(PASSO_Y_MAXIMO, (area.h / s - BORDA * 2) / rows)));
  const etapas = nivel.etapas.map((e) => (typeof e.x === "number" && typeof e.y === "number" ? e : { ...e, x: MARGEM + e.coluna * px + px / 2, y: MARGEM + e.linha * py + py / 2 }));
  return { nivel: { ...nivel, etapas }, grade: { px, py }, s };
}

/** Só uma conexão por par na apresentação; as referências e a ordem salvas ficam intactas. */
export function setasVisiveis(setas: readonly SetaDoMapa[]): SetaDoMapa[] {
  const pares = new Map<string, SetaDoMapa>();
  for (const seta of setas) {
    const chave = JSON.stringify([seta.de, seta.para].sort());
    const anterior = pares.get(chave);
    if (!anterior || (!anterior.rotulo?.trim() && seta.rotulo?.trim())) pares.set(chave, seta);
  }
  return [...pares.values()];
}

/** Polilinha ortogonal com cantos suaves, sem alterar os pontos de conexão. */
function caminhoArredondado(pontos: { x: number; y: number }[]) {
  const pts = pontos.filter((p, i) => !i || p.x !== pontos[i - 1].x || p.y !== pontos[i - 1].y);
  let d = `M${pts[0].x},${pts[0].y}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1], b = pts[i], c = pts[i + 1];
    const ab = Math.hypot(b.x - a.x, b.y - a.y), bc = Math.hypot(c.x - b.x, c.y - b.y);
    const r = Math.min(8, ab / 2, bc / 2);
    d += ` L${b.x - (b.x - a.x) * r / ab},${b.y - (b.y - a.y) * r / ab} Q${b.x},${b.y} ${b.x + (c.x - b.x) * r / bc},${b.y + (c.y - b.y) * r / bc}`;
  }
  const fim = pts[pts.length - 1];
  return `${d} L${fim.x},${fim.y}`;
}

/** Saída e tronco comuns por origem. Saltos longos usam o corredor externo acima do mapa. */
export function rotaDaSeta(de: EtapaDoMapa, para: EtapaDoMapa, etapas: readonly EtapaDoMapa[]) {
  const a = posicaoDa(de), b = posicaoDa(para);
  const caixas = etapas.map(posicaoDa);
  const inicio = { x: a.x + a.w + 6, y: a.cy };
  const mesmaColuna = b.x < a.x + a.w && b.x + b.w > a.x;
  const direita = !mesmaColuna && b.cx > a.cx;
  const fim = { x: direita ? b.x - 6 : b.x + b.w + 6, y: b.cy };
  // Mesmo x para todo o leque, mesmo quando os destinos estão em linhas diferentes.
  const coluna = caixas.filter((p) => p.x < a.x + a.w && p.x + p.w > a.x);
  const tronco = Math.max(...coluna.map((p) => p.x + p.w)) + 24;
  const entrada = direita ? b.x - 24 : b.x + b.w + 24;
  const intermediaria = caixas.some((p) => p.cx > a.cx && p.cx < b.cx && p.x < b.x - 24 && p.x + p.w > tronco);
  const longa = !mesmaColuna && (!direita || intermediaria);
  const corredor = Math.min(...caixas.map((p) => p.y)) - 64;
  const pontos = longa
    ? [inicio, { x: tronco, y: a.cy }, { x: tronco, y: corredor }, { x: entrada, y: corredor }, { x: entrada, y: b.cy }, fim]
    : [inicio, { x: tronco, y: a.cy }, { x: tronco, y: b.cy }, fim];
  return { d: caminhoArredondado(pontos), mx: longa ? (tronco + entrada) / 2 : tronco, my: longa ? corredor : (a.cy + b.cy) / 2 };
}
