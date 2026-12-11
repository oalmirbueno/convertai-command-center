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
export const LIMITE_DO_CANVAS = 20000;

export function tamanhoDa(e: EtapaDoMapa) {
  const forma = e.tipo === "nota" ? "nota" : ETAPAS[e.tipo].forma;
  const base = e.tipo === "nota" ? TAMANHO_DA_NOTA : TAMANHO[ETAPAS[e.tipo].forma];
  const f = FATOR_DO_TAMANHO[e.tamanho || "normal"];
  const padrao = f === 1 ? base : { w: Math.round(base.w * f), h: Math.round(base.h * f) };
  // INF-27: medida da alça de tamanho manda (o círculo do canal continua redondo).
  const w = typeof e.largura === "number" ? e.largura : padrao.w;
  const h = typeof e.altura === "number" ? e.altura : e.alturaDeExibicao ?? padrao.h;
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
  return { de: bordaVoltada(a, b), para: bordaVoltada(b, a) };
}

function bordaVoltada(p: ReturnType<typeof posicaoDa>, alvo: { cx: number; cy: number }): Ponta {
    const dx = alvo.cx - p.cx, dy = alvo.cy - p.cy;
    if (Math.abs(dx) * p.h >= Math.abs(dy) * p.w) {
      const x = p.cx + Math.sign(dx || 1) * (p.w / 2 + 6);
      return { x, y: p.cy + (dy * (p.w / 2)) / (Math.abs(dx) || 1) * 0.35, lado: "h" as const };
    }
    const y = p.cy + Math.sign(dy || 1) * (p.h / 2 + 6);
    return { x: p.cx + (dx * (p.h / 2)) / (Math.abs(dy) || 1) * 0.35, y, lado: "v" as const };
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
  const px = Math.round(Math.max(PASSO_X_MINIMO, Math.min(PASSO_X_MAXIMO, (area.w / s - BORDA * 2) / cols)));
  const py = Math.round(Math.max(PASSO_Y_MINIMO, Math.min(PASSO_Y_MAXIMO, (area.h / s - BORDA * 2) / rows)));
  const etapas = nivel.etapas.map((e) => (typeof e.x === "number" && typeof e.y === "number" ? e : { ...e, x: MARGEM + e.coluna * px + px / 2, y: MARGEM + e.linha * py + py / 2 }));
  return { nivel: { ...nivel, etapas }, grade: { px, py }, s };
}

/** Uma seta por par, só para exibição; preserva a ordem do primeiro encontro. */
export function setasVisiveis(setas: readonly SetaDoMapa[]): SetaDoMapa[] {
  const visiveis: SetaDoMapa[] = [];
  const indices = new Map<string, number>();
  for (const seta of setas) {
    const par = JSON.stringify([seta.de, seta.para].sort());
    const indice = indices.get(par);
    if (indice === undefined) {
      indices.set(par, visiveis.length);
      visiveis.push(seta);
    } else if (!visiveis[indice].rotulo?.trim() && seta.rotulo?.trim()) {
      visiveis[indice] = seta;
    }
  }
  return visiveis;
}

type Ponta = { x: number; y: number; lado: "h" | "v" };
/** A mesma cúbica para a seta inteira, seus ramos e o tronco. */
export function curvaDaSeta(de: Ponta, para: Ponta) {
  const k = 0.45;
  const c1 = de.lado === "h" ? { x: de.x + (para.x - de.x) * k, y: de.y } : { x: de.x, y: de.y + (para.y - de.y) * k };
  const c2 = para.lado === "h" ? { x: para.x - (para.x - de.x) * k, y: para.y } : { x: para.x, y: para.y - (para.y - de.y) * k };
  const ponto = (t: number) => ({
    x: (1-t)**3 * de.x + 3*(1-t)**2*t*c1.x + 3*(1-t)*t*t*c2.x + t**3*para.x,
    y: (1-t)**3 * de.y + 3*(1-t)**2*t*c1.y + 3*(1-t)*t*t*c2.y + t**3*para.y,
  });
  const meio = ponto(0.5);
  return { d: `M${de.x},${de.y} C${c1.x},${c1.y} ${c2.x},${c2.y} ${para.x},${para.y}`, mx: meio.x, my: meio.y, ponto };
}

type CaixaDoRotulo = { x: number; y: number; w: number; h: number };

/** Procura espaço sobre a curva; caixas ocupadas usam o canto superior esquerdo. */
export function posicaoDoRotulo(
  curva: Pick<ReturnType<typeof curvaDaSeta>, "ponto">,
  caixas: readonly CaixaDoRotulo[], largura: number,
  ocupados: readonly CaixaDoRotulo[], altura = 20,
) {
  const candidato = (t: number) => ({ ...curva.ponto(t), t });
  const livre = ({ x, y }: { x: number; y: number }) => {
    const cruza = (c: CaixaDoRotulo) => x + largura / 2 + 4 > c.x && x - largura / 2 - 4 < c.x + c.w
      && y + altura / 2 + 4 > c.y && y - altura / 2 - 4 < c.y + c.h;
    return !caixas.some(cruza) && !ocupados.some(cruza);
  };
  const meio = candidato(0.5);
  if (livre(meio)) return meio;
  for (let k = 1; k <= 45; k++) {
    for (const t of [(50 + k) / 100, (50 - k) / 100]) {
      const p = candidato(t);
      if (livre(p)) return p;
    }
  }
  // Nenhum trecho da seta está livre (ela passa inteira por trás de um cartão): põe o rótulo fora de todos os
  // cartões, o mais perto possível da ponta, deslocando-o na vertical. Nunca muda a seta nem os cartões.
  const ponta = candidato(1);
  const ts = [...Array.from({ length: 19 }, (_, i) => (i + 1) / 20), 0.93, 0.96, 0.98];
  let melhor: { x: number; y: number; t: number } | null = null, custo = Infinity;
  for (const t of ts) {
    const base = candidato(t);
    for (let dy = 0; dy <= 480; dy += 4) {
      for (const sinal of dy === 0 ? [1] : [-1, 1]) {
        const p = { x: base.x, y: base.y + sinal * dy, t };
        const c = dy + 0.35 * Math.hypot(p.x - ponta.x, p.y - ponta.y);
        if (c < custo && livre(p)) { melhor = p; custo = c; }
      }
    }
  }
  return melhor || meio;
}

/** Só apresentação: nunca reescreve setas, coordenadas ou tamanhos salvos. */
export function agruparPorDestino(
  setas: readonly SetaDoMapa[], etapas: readonly EtapaDoMapa[],
  anteriores: readonly { para: string; tronco: ReturnType<typeof curvaDaSeta> }[] = [],
) {
  const porId = new Map(etapas.map(e => [e.id, e]));
  const destinos = new Map<string, SetaDoMapa[]>();
  for (const s of setasVisiveis(setas)) {
    if (!porId.has(s.de) || !porId.has(s.para)) continue;
    const entradas = destinos.get(s.para);
    if (entradas) entradas.push(s);
    else destinos.set(s.para, [s]);
  }
  type Curva = ReturnType<typeof curvaDaSeta>;
  const grupos: { para: string; setas: SetaDoMapa[]; tronco: Curva; trechos: Map<string, Curva> }[] = [];
  const caixas = etapas.map(posicaoDa);
  const cruza = (curva: Curva, de: Ponta, para: Ponta) => {
    // Em curvaDaSeta, os dois controles ficam entre os extremos (k=0.45).
    // Logo esta também é a caixa dos quatro pontos de controle da cúbica.
    const x0 = Math.min(de.x, para.x), x1 = Math.max(de.x, para.x);
    const y0 = Math.min(de.y, para.y), y1 = Math.max(de.y, para.y);
    const proximas = caixas.filter(p => p.x < x1 && p.x+p.w > x0 && p.y < y1 && p.y+p.h > y0);
    if (!proximas.length) return false;
    // 65 pontos, incluindo a junção e os extremos, só contra caixas próximas.
    for (let i = 0; i <= 64; i++) {
      const q = curva.ponto(i / 64);
      if (proximas.some(p => q.x > p.x && q.x < p.x+p.w && q.y > p.y && q.y < p.y+p.h)) return true;
    }
    return false;
  };
  for (const [para, entradas] of destinos) {
    if (new Set(entradas.map(s => s.de)).size < 2) continue;
    const destino = posicaoDa(porId.get(para)!);
    const origens = entradas.map(s => posicaoDa(porId.get(s.de)!));
    const lados = [
      { lado: "h" as const, nx: -1, ny: 0 },
      { lado: "h" as const, nx: 1, ny: 0 },
      { lado: "v" as const, nx: 0, ny: -1 },
      { lado: "v" as const, nx: 0, ny: 1 },
    ];
    // Começa pelo lado dominante; origens de qualquer lado podem participar.
    const dominancia = lados.map(l => origens.filter(p => {
      const ponta = bordaVoltada(destino, p);
      return ponta.lado === l.lado && (l.nx
        ? Math.sign(ponta.x - destino.cx) === l.nx
        : Math.sign(ponta.y - destino.cy) === l.ny);
    }).length);
    const comprimento = (c: Curva) => {
      let total = 0, anterior = c.ponto(0);
      for (let i = 1; i <= 64; i++) {
        const atual = c.ponto(i / 64);
        total += Math.hypot(atual.x - anterior.x, atual.y - anterior.y);
        anterior = atual;
      }
      return total;
    };
    type Candidata = { grupo: typeof grupos[number]; comprimento: number };
    let melhor: Candidata | undefined;
    const anterior = anteriores.find(g => g.para === para)?.tronco;
    const inicioAnterior = anterior?.ponto(0), fimAnterior = anterior?.ponto(1);
    const ordenados = lados.map((l, i) => ({
      ...l, dominante: dominancia[i],
      anterior: !!inicioAnterior && !!fimAnterior
        && Math.sign(inicioAnterior.x-fimAnterior.x) === l.nx
        && Math.sign(inicioAnterior.y-fimAnterior.y) === l.ny,
    })).sort((a, b) => Number(b.anterior)-Number(a.anterior) || b.dominante-a.dominante);
    for (const l of ordenados) {
      let melhorDoLado: Candidata | undefined;
      const chegada: Ponta = {
        x: destino.cx + l.nx * (destino.w / 2 + 6),
        y: destino.cy + l.ny * (destino.h / 2 + 6), lado: l.lado,
      };
      for (const d of [110, 90, 130, 70, 150, 180]) {
        const t: Ponta = { x: chegada.x + d * l.nx, y: chegada.y + d * l.ny, lado: l.lado };
        if (caixas.some(p => {
          return t.x >= p.x - 10 && t.x <= p.x + p.w + 10 && t.y >= p.y - 10 && t.y <= p.y + p.h + 10;
        })) continue;
        const tronco = curvaDaSeta(t, chegada);
        if (cruza(tronco, t, chegada)) continue;
        const trechos = new Map<string, Curva>();
        let soma = 0;
        entradas.forEach((s, i) => {
          const p = origens[i];
          const preferida = bordaVoltada(p, { cx: t.x, cy: t.y });
          const saidas = lados.map(b => {
            const mesmaFace = b.lado === preferida.lado && (b.nx
              ? Math.sign(preferida.x - p.cx) === b.nx
              : Math.sign(preferida.y - p.cy) === b.ny);
            const ponta: Ponta = mesmaFace ? preferida : {
              x: p.cx + b.nx * (p.w / 2 + 6),
              y: p.cy + b.ny * (p.h / 2 + 6), lado: b.lado,
            };
            return { ponta, preferida: mesmaFace, distancia: Math.hypot(t.x-ponta.x, t.y-ponta.y) };
          }).sort((a, b) => Number(b.preferida)-Number(a.preferida) || a.distancia-b.distancia);
          for (const { ponta } of saidas) {
            const trecho = curvaDaSeta(ponta, t);
            if (cruza(trecho, ponta, t)) continue;
            trechos.set(s.id, trecho);
            soma += comprimento(trecho);
            break;
          }
        });
        const participantes = entradas.filter(s => trechos.has(s.id));
        if (new Set(participantes.map(s => s.de)).size < 2) continue;
        const candidata = { grupo: { para, setas: participantes, tronco, trechos }, comprimento: soma };
        if (!melhorDoLado || participantes.length > melhorDoLado.grupo.setas.length
          || (participantes.length === melhorDoLado.grupo.setas.length && soma <= melhorDoLado.comprimento * 0.75)) {
          melhorDoLado = candidata;
        }
        // Nenhuma configuração deste lado pode incluir mais que todas as entradas.
        if (participantes.length === entradas.length) break;
      }
      // Margem de 25% evita trocar de lado por diferenças mínimas de comprimento.
      // A escolha anterior é opcional e vem do componente, nunca de estado global.
      if (melhorDoLado && (!melhor || melhorDoLado.grupo.setas.length > melhor.grupo.setas.length
        || (melhorDoLado.grupo.setas.length === melhor.grupo.setas.length
          && melhorDoLado.comprimento <= melhor.comprimento * 0.75))) melhor = melhorDoLado;
    }
    if (melhor) grupos.push(melhor.grupo);
  }
  return grupos;
}
