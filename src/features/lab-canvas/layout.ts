import { ETAPAS } from "./catalogo";
import type { EtapaDoMapa, NivelDoMapa } from "./tipos";

/**
 * Posições do canvas. A etapa nasce numa célula da grade (coluna/linha dos
 * modelos) e, depois do primeiro arrasto, passa a ter posição livre (x, y =
 * centro do cartão, em px do mundo), sempre alinhada à grade de GRADE px.
 */
export const TAMANHO = {
  pagina: { w: 200, h: 176 },
  canal: { w: 96, h: 96 },
  bloco: { w: 200, h: 96 },
};
export const PASSO_X = 272;
export const PASSO_Y = 224;
export const MARGEM = 40;
/** Passo do encaixe ao soltar um cartão. */
export const GRADE = 16;

export function tamanhoDa(e: EtapaDoMapa) {
  return TAMANHO[ETAPAS[e.tipo].forma];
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
    x0 = Math.min(x0, p.x - 16); y0 = Math.min(y0, p.y - 20);
    x1 = Math.max(x1, p.x + p.w + 16); y1 = Math.max(y1, p.y + p.h + 48);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

export function limitesDo(nivel: NivelDoMapa) {
  const c = caixaDoNivel(nivel);
  return { w: c.w + MARGEM, h: c.h + MARGEM };
}

/** Escala para caber na área (auto-fit), sem passar de 1 (nunca estica) nem ficar ilegível. */
export function escalaParaCaber(area: { w: number; h: number }, mundo: { w: number; h: number }) {
  if (area.w <= 0 || area.h <= 0) return 1;
  const s = Math.min(area.w / mundo.w, area.h / mundo.h, 1);
  return Math.max(0.3, Math.round(s * 1000) / 1000);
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
