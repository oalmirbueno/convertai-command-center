import { ETAPAS } from "./catalogo";
import { posicaoDa, rotaDaSeta } from "./layout";
import { TIPOS_DE_LANDING } from "./notas";
import type { EtapaDoMapa } from "./tipos";
import type { PapelDoFunil } from "./funil-ao-vivo";

/**
 * Camada AO VIVO do canvas do funil (INF-28, etapa 1). Puro: só calcula ONDE ficam os nós de CRM, o nó do
 * Rafael, os nós do n8n e as setas da trilha. Nada disto é salvo no mapa (lab_projetos): é desenhado por cima
 * a cada leitura, então não há como gravar no banco por aqui.
 */

export type Sistema = "anuncio" | "landing" | "rafael" | "crm" | "fechamento" | "n8n";

/** Cores de identidade Aceleriq (verde, preto, cinzas). Os sistemas se distinguem também pelo traço. */
export const SISTEMAS: Record<Sistema, { rotulo: string; cor: string; traco?: string; largura: number }> = {
  anuncio: { rotulo: "Anúncio → landing", cor: "#8D969F", largura: 2.4 },
  landing: { rotulo: "Landing → Rafael", cor: "#9AAEBF", largura: 2.4 },
  rafael: { rotulo: "Rafael → CRM", cor: "#00A500", traco: "9 6", largura: 2.6 },
  crm: { rotulo: "Dentro do CRM", cor: "#89A3A6", largura: 2.8 },
  fechamento: { rotulo: "Fechamento", cor: "#00A500", largura: 4.2 },
  n8n: { rotulo: "Fluxo n8n", cor: "#8F969D", traco: "2 5", largura: 2.4 },
};

export interface Retangulo { x: number; y: number; w: number; h: number }

export type NoDaCamada =
  | (Retangulo & { id: string; tipo: "crm"; papel: PapelDoFunil })
  | (Retangulo & { id: string; tipo: "rafael" })
  | (Retangulo & { id: string; tipo: "n8n"; fluxoId: string })
  | (Retangulo & { id: string; tipo: "n8n-titulo" })
  | (Retangulo & { id: string; tipo: "aviso" });

export interface LigacaoDaCamada { id: string; de: string; para: string; sistema: Sistema; d: string; mx: number; my: number }
export interface VinculoDaCamada { id: string; d: string; papel: PapelDoFunil; etapaId: string }

export interface EntradaDaCamada {
  /** Etapas do nível (já com o arrasto aplicado). */
  etapas: EtapaDoMapa[];
  /** Caixa do funil inteiro (caixaDoNivel). */
  caixa: Retangulo;
  /** Ids dos fluxos n8n ligados ao produto, na ordem em que aparecem. */
  fluxos: string[];
  /** Sem produto / lendo / sem acesso ao produto: só um aviso no lugar dos nós. */
  aviso: boolean;
}

export interface SaidaDaCamada {
  nos: NoDaCamada[];
  ligacoes: LigacaoDaCamada[];
  vinculos: VinculoDaCamada[];
  /** Caixa que envolve a camada inteira (para "Caber na tela"). */
  caixa: Retangulo | null;
}

export const LARGURA_CRM = 248;
export const ALTURA_CRM = 264;
export const LARGURA_N8N = 248;
export const ALTURA_N8N = 88;
export const ALTURA_TITULO_N8N = 32;
const VAO = 24;
const RESPIRO = 72;

// ------------------------------------------------------------------ o que cada etapa do mapa é

export interface EtapasClassificadas {
  anuncios: EtapaDoMapa[];
  landings: EtapaDoMapa[];
  papeis: Record<PapelDoFunil, EtapaDoMapa[]>;
}

const ehAnuncio = (e: EtapaDoMapa): boolean => {
  if (e.tipo === "nota") return false;
  if (/^anuncio/i.test(e.id)) return true;
  const g = ETAPAS[e.tipo] ? ETAPAS[e.tipo].grupo : "";
  return (g === "Tráfego" || g === "Anúncios") && e.tipo !== "resultado";
};

/** Entrada/principal pelo título ("Entrada: …", "Principal: …") ou pelo id da oferta; upsell/downsell pelo tipo. */
export function papelDaEtapa(e: EtapaDoMapa): PapelDoFunil | null {
  if (e.tipo === "nota") return null;
  if (e.tipo === "upsell" || /^upsell/i.test(e.id)) return "upsell";
  if (e.tipo === "downsell" || /^downsell/i.test(e.id)) return "downsell";
  if (/^\s*entrada\s*:/i.test(e.titulo || "") || e.id === "oferta_1") return "entrada";
  if (/^\s*principal\s*:/i.test(e.titulo || "") || e.id === "oferta_2") return "principal";
  return null;
}

export function classificarEtapas(etapas: EtapaDoMapa[]): EtapasClassificadas {
  const papeis: Record<PapelDoFunil, EtapaDoMapa[]> = { entrada: [], principal: [], resultado: [], upsell: [], downsell: [] };
  const anuncios: EtapaDoMapa[] = [];
  const landings: EtapaDoMapa[] = [];
  for (const e of etapas) {
    const p = papelDaEtapa(e);
    if (p) papeis[p].push(e);
    else if (TIPOS_DE_LANDING.has(e.tipo)) landings.push(e);
    else if (ehAnuncio(e)) anuncios.push(e);
  }
  // Modelos prontos (sem "Entrada:"/"Principal:"): a primeira página de vendas é a oferta de entrada.
  if (!papeis.entrada.length && !papeis.principal.length) {
    const vendas = etapas.filter((e) => e.tipo === "pagina_vendas").sort((a, b) => a.coluna - b.coluna || a.linha - b.linha);
    const comLegenda = vendas.find((e) => /entrada/i.test(e.legenda || ""));
    const primeira = comLegenda || vendas[0];
    if (primeira) papeis.entrada.push(primeira);
  }
  return { anuncios, landings, papeis };
}

// ------------------------------------------------------------------ geometria das setas

const centro = (r: Retangulo) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });

/** Curva de uma caixa à outra, saindo pelos lados que se olham. */
export function caminhoEntre(a: Retangulo, b: Retangulo): { d: string; mx: number; my: number } {
  const ca = centro(a), cb = centro(b);
  const dx = cb.x - ca.x, dy = cb.y - ca.y;
  const folga = 4;
  if (Math.abs(dx) * a.h >= Math.abs(dy) * a.w) {
    const sai = dx >= 0 ? a.x + a.w + folga : a.x - folga;
    const chega = dx >= 0 ? b.x - folga : b.x + b.w + folga;
    const c = Math.max(32, Math.abs(chega - sai) / 2);
    const s = dx >= 0 ? 1 : -1;
    return { d: `M${sai},${ca.y} C${sai + s * c},${ca.y} ${chega - s * c},${cb.y} ${chega},${cb.y}`, mx: (sai + chega) / 2, my: (ca.y + cb.y) / 2 };
  }
  const sai = dy >= 0 ? a.y + a.h + folga : a.y - folga;
  const chega = dy >= 0 ? b.y - folga : b.y + b.h + folga;
  const c = Math.max(32, Math.abs(chega - sai) / 2);
  const s = dy >= 0 ? 1 : -1;
  return { d: `M${ca.x},${sai} C${ca.x},${sai + s * c} ${cb.x},${chega - s * c} ${cb.x},${chega}`, mx: (ca.x + cb.x) / 2, my: (sai + chega) / 2 };
}

// ------------------------------------------------------------------ montagem

export const idDaEtapa = (id: string) => `etapa:${id}`;
export const SEQUENCIA: PapelDoFunil[] = ["entrada", "principal", "resultado", "upsell", "downsell"];

export function montarCamada(entrada: EntradaDaCamada): SaidaDaCamada {
  const { etapas, caixa, fluxos, aviso } = entrada;
  const topo = caixa.y - RESPIRO;

  if (aviso) {
    const w = 560, h = 96;
    const no: NoDaCamada = { id: "aviso", tipo: "aviso", x: Math.round(caixa.x), y: Math.round(topo - h), w, h };
    return { nos: [no], ligacoes: [], vinculos: [], caixa: { x: no.x, y: no.y, w, h } };
  }

  const cls = classificarEtapas(etapas);
  const ret = (e: EtapaDoMapa): Retangulo => { const p = posicaoDa(e); return { x: p.x, y: p.y, w: p.w, h: p.h }; };
  const mediaX = (lista: EtapaDoMapa[]) => (lista.length ? lista.reduce((s, e) => s + posicaoDa(e).cx, 0) / lista.length : null);

  // Linha do CRM: Rafael, entrada, principal, resultado, upsell, downsell (upsell/downsell só se o mapa tem essas etapas).
  const yCrm = Math.round(topo - ALTURA_CRM);
  const ordem: Array<{ id: string; tipo: "rafael" | "crm"; papel?: PapelDoFunil; pref: number | null }> = [
    { id: "rafael", tipo: "rafael", pref: mediaX(cls.landings) },
    { id: "crm-entrada", tipo: "crm", papel: "entrada", pref: mediaX(cls.papeis.entrada) },
    { id: "crm-principal", tipo: "crm", papel: "principal", pref: mediaX(cls.papeis.principal) },
    { id: "crm-resultado", tipo: "crm", papel: "resultado", pref: null },
  ];
  if (cls.papeis.upsell.length) ordem.push({ id: "crm-upsell", tipo: "crm", papel: "upsell", pref: mediaX(cls.papeis.upsell) });
  if (cls.papeis.downsell.length) ordem.push({ id: "crm-downsell", tipo: "crm", papel: "downsell", pref: mediaX(cls.papeis.downsell) });

  const nos: NoDaCamada[] = [];
  let proximoX = caixa.x;
  for (const o of ordem) {
    const quer = o.pref === null ? proximoX : Math.round(o.pref - LARGURA_CRM / 2);
    const x = Math.max(quer, proximoX);
    proximoX = x + LARGURA_CRM + VAO;
    if (o.tipo === "rafael") nos.push({ id: o.id, tipo: "rafael", x, y: yCrm, w: LARGURA_CRM, h: ALTURA_CRM });
    else nos.push({ id: o.id, tipo: "crm", papel: o.papel as PapelDoFunil, x, y: yCrm, w: LARGURA_CRM, h: ALTURA_CRM });
  }
  const larguraDaLinha = proximoX - VAO - caixa.x;

  // Nós do n8n: uma grade acima da linha do CRM, um nó por fluxo ligado ao produto.
  if (fluxos.length) {
    const larguraUtil = Math.max(larguraDaLinha, caixa.w, LARGURA_N8N);
    const colunas = Math.max(1, Math.floor((larguraUtil + VAO) / (LARGURA_N8N + VAO)));
    const linhas = Math.ceil(fluxos.length / colunas);
    const alturaDaGrade = linhas * ALTURA_N8N + (linhas - 1) * VAO;
    const yGrade = Math.round(yCrm - RESPIRO + VAO - alturaDaGrade);
    nos.push({ id: "n8n-titulo", tipo: "n8n-titulo", x: caixa.x, y: yGrade - ALTURA_TITULO_N8N - 8, w: Math.min(larguraUtil, 640), h: ALTURA_TITULO_N8N });
    fluxos.forEach((fluxoId, i) => {
      nos.push({ id: `n8n:${fluxoId}`, tipo: "n8n", fluxoId, x: caixa.x + (i % colunas) * (LARGURA_N8N + VAO), y: yGrade + Math.floor(i / colunas) * (ALTURA_N8N + VAO), w: LARGURA_N8N, h: ALTURA_N8N });
    });
  }

  const caixas: Record<string, Retangulo> = {};
  for (const n of nos) caixas[n.id] = { x: n.x, y: n.y, w: n.w, h: n.h };
  for (const e of etapas) caixas[idDaEtapa(e.id)] = ret(e);

  // Setas da trilha: anúncio → landing → Rafael → CRM (entrada → principal) → fechamento (resultado → upsell/downsell).
  const ligacoes: LigacaoDaCamada[] = [];
  const ligar = (de: string, para: string, sistema: Sistema) => {
    const a = caixas[de], b = caixas[para];
    if (!a || !b) return;
    const c = caminhoEntre(a, b);
    ligacoes.push({ id: `${de}>${para}`, de, para, sistema, ...c });
  };
  const rafaelId = "rafael";
  if (cls.landings.length) {
    for (const a of cls.anuncios) {
      const pa = posicaoDa(a).cx;
      const perto = cls.landings.reduce((m, l) => (Math.abs(posicaoDa(l).cx - pa) < Math.abs(posicaoDa(m).cx - pa) ? l : m));
      ligar(idDaEtapa(a.id), idDaEtapa(perto.id), "anuncio");
    }
    for (const l of cls.landings) ligar(idDaEtapa(l.id), rafaelId, "landing");
  } else {
    for (const a of cls.anuncios) ligar(idDaEtapa(a.id), rafaelId, "anuncio");
  }
  ligar(rafaelId, "crm-entrada", "rafael");
  ligar("crm-entrada", "crm-principal", "crm");
  ligar("crm-principal", "crm-resultado", "fechamento");
  if (cls.papeis.upsell.length) ligar("crm-resultado", "crm-upsell", "fechamento");
  if (cls.papeis.downsell.length) ligar("crm-resultado", "crm-downsell", "fechamento");

  // Vínculo fino de cada nó de CRM com a(s) etapa(s) do funil a que ele corresponde.
  const vinculos: VinculoDaCamada[] = [];
  for (const papel of ["entrada", "principal", "upsell", "downsell"] as PapelDoFunil[]) {
    const no = caixas[`crm-${papel}`];
    if (!no) continue;
    for (const e of cls.papeis[papel]) {
      const origem: EtapaDoMapa = { id: `crm-${papel}`, tipo: "espera", titulo: "", coluna: 0, linha: 0,
        x: no.x + no.w / 2, y: no.y + no.h / 2, largura: no.w, altura: no.h };
      const c = rotaDaSeta(origem, e, [origem, ...etapas], {}, true);
      vinculos.push({ id: `${papel}:${e.id}`, d: c.d, papel, etapaId: e.id });
    }
  }

  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const n of nos) { x0 = Math.min(x0, n.x); y0 = Math.min(y0, n.y); x1 = Math.max(x1, n.x + n.w); y1 = Math.max(y1, n.y + n.h); }
  return { nos, ligacoes, vinculos, caixa: nos.length ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null };
}

/** União de duas caixas (a do funil e a da camada), para "Caber na tela". */
export function unirCaixas(a: Retangulo, b: Retangulo | null): Retangulo {
  if (!b) return a;
  const x0 = Math.min(a.x, b.x), y0 = Math.min(a.y, b.y), x1 = Math.max(a.x + a.w, b.x + b.w), y1 = Math.max(a.y + a.h, b.y + b.h);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
