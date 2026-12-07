import { ETAPAS } from "./catalogo";
import type { EtapaDoMapa, NivelDoMapa } from "./tipos";

/** Grade em colunas: tamanho dos cartões e o passo entre eles (px do mundo do canvas). */
export const TAMANHO = {
  pagina: { w: 184, h: 184 },
  canal: { w: 140, h: 140 },
  bloco: { w: 176, h: 128 },
};
export const PASSO_X = 240;
export const PASSO_Y = 206;
export const MARGEM = 28;

export function tamanhoDa(e: EtapaDoMapa) {
  return TAMANHO[ETAPAS[e.tipo].forma];
}

/** Posição (canto de cima, à esquerda) da etapa: centrada na célula da grade. */
export function posicaoDa(e: EtapaDoMapa) {
  const t = tamanhoDa(e);
  const cx = MARGEM + e.coluna * PASSO_X + PASSO_X / 2;
  const cy = MARGEM + e.linha * PASSO_Y + PASSO_Y / 2;
  return { x: Math.round(cx - t.w / 2), y: Math.round(cy - t.h / 2), w: t.w, h: t.h, cx, cy };
}

export function limitesDo(nivel: NivelDoMapa) {
  if (!nivel.etapas.length) return { w: PASSO_X * 3, h: PASSO_Y * 2 };
  const cols = Math.max(...nivel.etapas.map((e) => e.coluna)) + 1;
  const lins = Math.max(...nivel.etapas.map((e) => e.linha)) + 1;
  return { w: MARGEM * 2 + cols * PASSO_X, h: MARGEM * 2 + lins * PASSO_Y };
}

/** Escala para caber na área (auto-fit), sem passar de 1 (nunca estica) nem ficar ilegível. */
export function escalaParaCaber(area: { w: number; h: number }, mundo: { w: number; h: number }) {
  if (area.w <= 0 || area.h <= 0) return 1;
  const s = Math.min(area.w / mundo.w, area.h / mundo.h, 1);
  return Math.max(0.35, Math.round(s * 1000) / 1000);
}

/** Próxima célula livre (para etapa nova): a primeira linha vazia da coluna depois da última. */
export function celulaLivre(nivel: NivelDoMapa, coluna?: number): { coluna: number; linha: number } {
  const ocupadas = new Set(nivel.etapas.map((e) => `${e.coluna}:${e.linha}`));
  const col = coluna ?? (nivel.etapas.length ? Math.max(...nivel.etapas.map((e) => e.coluna)) + 1 : 0);
  let linha = 0;
  while (ocupadas.has(`${col}:${linha}`)) linha++;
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
