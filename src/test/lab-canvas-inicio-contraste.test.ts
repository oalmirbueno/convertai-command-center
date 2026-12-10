import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// WCAG: luminância relativa sRGB, sem arredondar antes de comparar.
function contraste(a: number[], b: number[]) {
  const luminancia = (rgb: number[]) => rgb.map((v) => v / 255).map((v) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
    .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const l = [luminancia(a), luminancia(b)].sort((x, y) => y - x);
  return (l[0] + 0.05) / (l[1] + 0.05);
}
const hex = (s: string) => s.match(/\w\w/g)!.map((v) => parseInt(v, 16));
const hsl = (texto: string) => {
  const [h, s0, l0] = texto.match(/[\d.]+/g)!.map(Number);
  const s = s0 / 100, l = l0 / 100, a = s * Math.min(l, 1 - l);
  return [0, 8, 4].map((n) => {
    const k = (n + h / 30) % 12;
    return 255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
  });
};

describe("lab-canvas: contraste da entrada nos dois temas", () => {
  it.each(["111111", "3D4247"])("texto solto #%s sobre o cinza fixo passa AA", (cor) => {
    expect(contraste(hex(cor), hex("DDE0E3"))).toBeGreaterThanOrEqual(4.5);
  });

  it("saldo e textos auxiliares usam as cores reais de tinta do sistema com AA", () => {
    const css = readFileSync("src/index.css", "utf8");
    const valores = (nome: string) => [...css.matchAll(new RegExp(`--${nome}: ([\\d. %]+);`, "g"))].map((m) => hsl(m[1]));
    const fundos = valores("card-ink");
    expect(fundos).toHaveLength(2);
    for (const papel of ["card-ink-accent", "card-ink-muted", "card-ink-foreground"]) {
      valores(papel).forEach((cor, tema) => expect(contraste(cor, fundos[tema])).toBeGreaterThanOrEqual(4.5));
    }
  });
});
