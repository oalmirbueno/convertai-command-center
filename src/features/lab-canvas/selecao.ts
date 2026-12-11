import { centroDa, encaixar, LIMITE_DO_CANVAS, posicaoDa } from "./layout";
import type { EtapaDoMapa } from "./tipos";

export type CaixaDeSelecao = { x: number; y: number; w: number; h: number };
export function etapasNaCaixa(etapas: readonly EtapaDoMapa[], caixa: CaixaDeSelecao): string[] {
  const x0 = Math.min(caixa.x, caixa.x + caixa.w), x1 = Math.max(caixa.x, caixa.x + caixa.w);
  const y0 = Math.min(caixa.y, caixa.y + caixa.h), y1 = Math.max(caixa.y, caixa.y + caixa.h);
  return etapas.filter(e => {
    const p = posicaoDa(e);
    return p.x <= x1 && p.x + p.w >= x0 && p.y <= y1 && p.y + p.h >= y0;
  }).map(e => e.id);
}

const inteiro = (v: number) => Number.isFinite(v) ? Math.round(v) : 0;
/** Um único delta (encaixado pela âncora ao soltar; livre na prévia ao vivo) e limitado pelos extremos do grupo. */
export function deslocamentoDoGrupo(etapas: readonly EtapaDoMapa[], ids: readonly string[], ancoraId: string, dx: number, dy: number, encaixe = true): Record<string, { x: number; y: number }> {
  const membros = etapas.filter(e => ids.includes(e.id)).map(e => {
    const c = centroDa(e);
    return { id: e.id, x: inteiro(c.cx), y: inteiro(c.cy) };
  });
  if (!membros.length) return {};
  const ancora = membros.find(e => e.id === ancoraId) || membros[0];
  const eixo = (chave: "x" | "y", delta: number) => {
    const valores = membros.map(e => e[chave]);
    const min = -LIMITE_DO_CANVAS - Math.min(...valores), max = LIMITE_DO_CANVAS - Math.max(...valores);
    return Math.max(min, Math.min(max, (encaixe ? encaixar(ancora[chave] + (Number.isFinite(delta) ? delta : 0)) - ancora[chave] : inteiro(Number.isFinite(delta) ? delta : 0))));
  };
  const x = eixo("x", dx), y = eixo("y", dy);
  // Um grupo inválido mais largo que o canvas não admite translação rígida: saneia só esse caso.
  const limitar = (v: number) => Math.max(-LIMITE_DO_CANVAS, Math.min(LIMITE_DO_CANVAS, inteiro(v)));
  return Object.fromEntries(membros.map(e => [e.id, { x: limitar(e.x + x), y: limitar(e.y + y) }]));
}
