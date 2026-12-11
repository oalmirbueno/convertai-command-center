export type Medida = { w: number; h: number };
const positiva = (v: number) => Number.isFinite(v) && v > 0 ? v : 0;

export function rotuloDaProporcao(w: number, h: number): string {
  if (!positiva(w) || !positiva(h)) return "1:1";
  const razoes = [[9, 16], [4, 5], [1, 1], [16, 9], [4, 3], [3, 4], [1.91, 1]];
  const conhecida = razoes.find(([a, b]) => Math.abs(w / h - a / b) < 0.005);
  return conhecida ? `${conhecida[0]}:${conhecida[1]}` : `${Math.round(w)}x${Math.round(h)}`;
}

/** Contém a imagem inteira; centraliza horizontalmente e, por padrão, alinha ao topo. */
export function caixaContida(natural: Medida, area: Medida, topo = true) {
  const aw = positiva(area.w), ah = positiva(area.h);
  const s = positiva(natural.w) && positiva(natural.h) ? Math.min(aw / natural.w, ah / natural.h) : 0;
  // Limita também o produto: ponto flutuante pode ultrapassar a área por um epsilon.
  const w = Math.min(aw, positiva(natural.w) * s || 0), h = Math.min(ah, positiva(natural.h) * s || 0);
  return { w, h, x: (aw - w) / 2, y: topo ? 0 : (ah - h) / 2 };
}

export function larguraDaMidia(natural: Medida, alturaUtil: number, larguraDoCartao: number) {
  const h = positiva(alturaUtil), max = positiva(larguraDoCartao) * 0.5;
  const desejada = positiva(natural.w) && positiva(natural.h) ? h * natural.w / natural.h : h;
  return Math.min(max, Math.max(h * 0.45, desejada));
}
