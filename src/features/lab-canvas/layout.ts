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

type PontoDaRota = { x: number; y: number };
type CaixaDaRota = { x: number; y: number; w: number; h: number };
// 20 = distância mínima de 12px + raio de 8px dos cantos suavizados.
const FOLGA_DA_ROTA = 20;
/** Margem de colisão: a grade esticada deixa só ~32 px entre colunas; com 20 px de margem nenhum vão sobra. */
const MARGEM_DA_COLISAO = 8;
const MARGEM_DOS_VAOS = 12;

/** Interseção ortogonal com o interior do retângulo inflado. */
export function segmentoColide(a: PontoDaRota, b: PontoDaRota, caixa: CaixaDaRota, margem = 8) {
  const x0 = caixa.x - margem, x1 = caixa.x + caixa.w + margem;
  const y0 = caixa.y - margem, y1 = caixa.y + caixa.h + margem;
  if (a.x === b.x) return a.x > x0 && a.x < x1 && Math.max(a.y, b.y) > y0 && Math.min(a.y, b.y) < y1;
  return a.y > y0 && a.y < y1 && Math.max(a.x, b.x) > x0 && Math.min(a.x, b.x) < x1;
}

/** Centros e limites seguros dos vãos, a partir das caixas reais (inclusive redimensionadas). */
function vaos(intervalos: [number, number][]) {
  const unidos: [number, number][] = [];
  for (const [a, b] of intervalos.sort((a, b) => a[0] - b[0])) {
    const ultimo = unidos[unidos.length - 1];
    if (ultimo && a <= ultimo[1]) ultimo[1] = Math.max(ultimo[1], b);
    else unidos.push([a, b]);
  }
  return unidos.slice(1).flatMap(([a], i) => {
    const b = unidos[i][1];
    return a - b >= MARGEM_DOS_VAOS * 2 ? [(a + b) / 2, b + MARGEM_DOS_VAOS, a - MARGEM_DOS_VAOS] : [];
  });
}

const comprimentoDaRota = (p: PontoDaRota[]) => p.slice(1).reduce((n, b, i) => n + Math.abs(b.x - p[i].x) + Math.abs(b.y - p[i].y), 0);
type Troncos = { saida?: number; entrada?: number };

/** Função pura: Z, outros vãos, U interno e, por último, exterior. */
export function rotaDaSeta(de: EtapaDoMapa, para: EtapaDoMapa, etapas: readonly EtapaDoMapa[], troncos: Troncos = {}, forcarVertical = false) {
  const originalA = posicaoDa(de), originalB = posicaoDa(para);
  const vertical = forcarVertical || originalB.x < originalA.x + originalA.w && originalB.x + originalB.w > originalA.x;
  // Transpor os eixos permite usar o mesmo algoritmo de baixo→cima e de cima→baixo.
  const transformar = (p: ReturnType<typeof posicaoDa>) => vertical
    ? { x: p.y, y: p.x, w: p.h, h: p.w, cx: p.cy, cy: p.cx } : p;
  const a = transformar(originalA), b = transformar(originalB);
  const caixas = etapas.filter(e => e.id !== de.id && e.id !== para.id).map(e => transformar(posicaoDa(e)));
  const todas = [a, b, ...caixas];
  const sinal = b.cx >= a.cx ? 1 : -1;
  const bordaA = sinal > 0 ? a.x + a.w : a.x;
  const bordaB = sinal > 0 ? b.x : b.x + b.w;
  const inicio = { x: bordaA + sinal * 6, y: a.cy };
  const fim = { x: bordaB - sinal * 6, y: b.cy };
  const saida = troncos.saida ?? bordaA + sinal * FOLGA_DA_ROTA;
  const entrada = troncos.entrada ?? bordaB - sinal * FOLGA_DA_ROTA;
  const livre = (p: PontoDaRota[]) => p.slice(1).every((q, i) => caixas.every(c => !segmentoColide(p[i], q, c, MARGEM_DA_COLISAO)) && [a, b].every(c => !segmentoColide(p[i], q, c, 0)));
  const melhor = (candidatos: PontoDaRota[][]) => candidatos.filter(livre).sort((a, b) => comprimentoDaRota(a) - comprimentoDaRota(b))[0];
  const z = (x: number): PontoDaRota[] => [inicio, { x, y: a.cy }, { x, y: b.cy }, fim];
  const compativel = (x: number) => (troncos.saida === undefined || x === troncos.saida) && (troncos.entrada === undefined || x === troncos.entrada);
  const meio = (bordaA + bordaB) / 2;
  const xs = vaos(todas.filter(c => c.y <= Math.max(a.cy, b.cy) && c.y + c.h >= Math.min(a.cy, b.cy)).map(c => [c.x, c.x + c.w]));
  const dentro = (x: number) => x >= Math.min(inicio.x, fim.x) && x <= Math.max(inicio.x, fim.x);
  const preferido = troncos.saida ?? troncos.entrada ?? meio;
  let pontos = compativel(preferido) && dentro(preferido) ? melhor([z(preferido)]) : undefined;
  if (!pontos) pontos = melhor(xs.filter(x => dentro(x) && compativel(x)).map(z));
  const u = (x: number, y: number, ex: number): PontoDaRota[] => [inicio, { x, y: a.cy }, { x, y }, { x: ex, y }, { x: ex, y: b.cy }, fim];
  // Só as caixas no intervalo horizontal delimitam os vãos entre linhas deste trajeto.
  const locais = todas.filter(c => c.x <= Math.max(saida, entrada) && c.x + c.w >= Math.min(saida, entrada));
  const ys = vaos(locais.map(c => [c.y, c.y + c.h]));
  const saidas = troncos.saida === undefined ? [saida, ...xs.filter(dentro)] : [saida];
  const entradas = troncos.entrada === undefined ? [entrada, ...xs.filter(dentro)] : [entrada];
  const candidatosU = (linhas: number[]) => linhas.flatMap(y => saidas.flatMap(x => entradas.map(ex => u(x, y, ex))));
  // INF-34 (rodada 4): um card intermediário na mesma linha exige saída própria. Sair pela lateral usaria o
  // mesmo ponto da seta para o card do meio e contornaria esse card por três lados ("quadro").
  // Por isso a ligação sai pela borda de baixo da origem, segue pelo vão livre abaixo da linha e entra
  // pela borda de baixo do destino; se esse vão não estiver livre, tenta o vão acima, saindo pelo topo.
  const desvioProprio = !vertical && Math.abs(a.cy - b.cy) < 1 && caixas.some(c => Math.abs(c.cy - a.cy) < 1 && segmentoColide(inicio, fim, c, 12));
  if (desvioProprio) {
    const x0 = Math.min(a.cx, b.cx), x1 = Math.max(a.cx, b.cx);
    const naFaixa = caixas.filter(c => c.x + c.w >= x0 && c.x <= x1);
    // A linha inclui os cards intermediários (que podem ser mais altos que origem/destino).
    const naLinha = naFaixa.filter(c => c.y < Math.max(a.y + a.h, b.y + b.h) && c.y + c.h > Math.min(a.y, b.y));
    const topoLinha = Math.min(a.y, b.y, ...naLinha.map(c => c.y)), baseLinha = Math.max(a.y + a.h, b.y + b.h, ...naLinha.map(c => c.y + c.h));
    const folga = FOLGA_DA_ROTA + 8;
    const sob = naFaixa.filter(c => c.y >= baseLinha - 1).map(c => c.y);
    const yAbaixo = sob.length ? (baseLinha + Math.min(...sob)) / 2 : baseLinha + folga;
    const sobre = naFaixa.filter(c => c.y + c.h <= topoLinha + 1).map(c => c.y + c.h);
    const yAcima = sobre.length ? (topoLinha + Math.max(...sobre)) / 2 : topoLinha - folga;
    const uVertical = (lado: 1 | -1, y: number): PontoDaRota[] => [
      { x: a.cx, y: lado > 0 ? a.y + a.h + 6 : a.y - 6 }, { x: a.cx, y }, { x: b.cx, y }, { x: b.cx, y: lado > 0 ? b.y + b.h + 6 : b.y - 6 },
    ];
    pontos = [uVertical(1, yAbaixo), uVertical(-1, yAcima)].find(livre) ?? pontos;
  }
  if (!pontos) pontos = melhor(candidatosU(ys));
  let corredor = false;
  if (!pontos) {
    pontos = melhor(candidatosU([Math.min(...todas.map(c => c.y)) - 64, Math.max(...todas.map(c => c.y + c.h)) + 64]));
    corredor = !!pontos;
  }
  // INF-34: nenhuma ligação some da tela. Se nem o corredor externo serve, contorna por baixo (ou por cima)
  // de todas as caixas, saindo pela borda de baixo/cima da origem e entrando pela borda de baixo/cima do destino.
  let externa = false;
  if (!pontos) {
    const folgaExt = FOLGA_DA_ROTA * 2;
    const baixo = Math.max(...todas.map(c => c.y + c.h)) + folgaExt;
    const cima = Math.min(...todas.map(c => c.y)) - folgaExt;
    const candidatos = ([[baixo, 1], [cima, -1]] as const).map(([ye, lado]) => [
      { x: a.cx, y: lado > 0 ? a.y + a.h + 6 : a.y - 6 }, { x: a.cx, y: ye }, { x: b.cx, y: ye }, { x: b.cx, y: lado > 0 ? b.y + b.h + 6 : b.y - 6 },
    ]);
    pontos = candidatos.filter(livre).sort((p, q) => comprimentoDaRota(p) - comprimentoDaRota(q))[0] ?? candidatos[0];
    externa = true;
  }
  const bloqueada = false;
  const mundo = (p: PontoDaRota) => vertical ? { x: p.y, y: p.x } : p;
  const pts = (pontos ?? []).map(mundo);
  const ultimo = pontos?.[pontos.length - 2];
  const fimReal = pontos?.[pontos.length - 1] ?? fim;
  // Desvio próprio: o rótulo (20 px de altura) fica no trecho final, mas recuado do card de destino o bastante
  // para não invadi-lo; se o trecho for curto, vai para o trecho horizontal do vão.
  let rotulo = mundo(ultimo ? { x: (ultimo.x + fim.x) / 2, y: fim.y } : fim);
  if (desvioProprio && ultimo && pontos && pontos.length >= 3) {
    const comp = Math.abs(fimReal.y - ultimo.y) + Math.abs(fimReal.x - ultimo.x);
    const recuo = Math.min(24, comp / 2);
    const dir = { x: Math.sign(ultimo.x - fimReal.x), y: Math.sign(ultimo.y - fimReal.y) };
    rotulo = comp >= 40 ? { x: fimReal.x + dir.x * recuo, y: fimReal.y + dir.y * recuo }
      : { x: (pontos[1].x + pontos[2].x) / 2, y: pontos[1].y };
  }

  return { d: pts.length ? caminhoArredondado(pts) : "", mx: rotulo.x, my: rotulo.y, pontos: pts, corredor, bloqueada, vertical, externa, desvioProprio };
}

/** Planeja o leque e a convergência usando apenas as conexões apresentadas. */
export function rotasDasSetas(etapas: readonly EtapaDoMapa[], setas: readonly SetaDoMapa[]) {
  const porId = new Map(etapas.map(e => [e.id, e]));
  const pares = setasVisiveis(setas).flatMap(s => {
    const a = porId.get(s.de), b = porId.get(s.para);
    return a && b ? [{ s, a, b, troncos: {} as Troncos, rota: rotaDaSeta(a, b, etapas) }] : [];
  });
  for (const lado of ["saida", "entrada"] as const) {
    const grupos = new Map<string, typeof pares>();
    for (const p of pares) {
      if (p.rota.vertical || p.rota.bloqueada || p.rota.externa || p.rota.desvioProprio) continue;
      const chave = `${lado === "saida" ? p.a.id : p.b.id}:${Math.sign(centroDa(p.b).cx - centroDa(p.a).cx)}`;
      grupos.set(chave, [...(grupos.get(chave) ?? []), p]);
    }
    for (const grupo of grupos.values()) {
      if (grupo.length < 2) continue;
      const candidatos = [...new Set(grupo.map(p => p.rota.pontos[lado === "saida" ? 1 : p.rota.pontos.length - 2].x))].sort((a, b) => a - b);
      const caixas = etapas.map(posicaoDa);
      const outrosVaos = vaos(caixas.map(c => [c.x, c.x + c.w])).sort((a, b) => a - b);
      for (const x of [...new Set([...candidatos, ...outrosVaos])]) {
        const rotas = grupo.map(p => rotaDaSeta(p.a, p.b, etapas, { ...p.troncos, [lado]: x }));
        if (rotas.some((r, i) => r.bloqueada || r.externa || r.desvioProprio || (r.corredor && !grupo[i].rota.corredor))) continue;
        grupo.forEach((p, i) => { p.troncos[lado] = x; p.rota = rotas[i]; });
        break;
      }
    }
  }
  return new Map(pares.map(p => [p.s.id, p.rota]));
}
