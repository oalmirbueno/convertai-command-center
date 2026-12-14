import type { CanvasDoLab } from "@/lib/laboratorio/nos";
import { ehTipoDeEtapa } from "./catalogo";
import { entradaV4Valida } from "./entrada-v4";
import type { CopyDaEtapa, EtapaDoMapa, GrupoDoMapa, MapaDoLab, NivelDoMapa, SetaDoMapa } from "./tipos";

/**
 * O mapa mora em `lab_projetos.canvas` (o armazenamento que o Lab já usa), sem
 * tabela nova: um nó só, do tipo `funil` (id `mapa_do_funil`), com
 * `dados.formato = "lab-canvas-v1"` e `dados.mapa`. Um nó e nenhuma ligação
 * passam no `canvasValido` da função `laboratorio` como ela está hoje.
 */

export const ID_DO_NO_DO_MAPA = "mapa_do_funil";
export const FORMATO = "lab-canvas-v1" as const;
const MAX_ETAPAS_POR_NIVEL = 60;
const MAX_PROFUNDIDADE = 4;
const MEDIDA_MINIMA = 64;
const MEDIDA_MAXIMA = 1600;

export function canvasDoMapa(mapa: MapaDoLab): CanvasDoLab {
  return {
    nos: [{ id: ID_DO_NO_DO_MAPA, tipo: "funil" as CanvasDoLab["nos"][number]["tipo"], x: 0, y: 0, dados: { formato: FORMATO, texto: mapa.nome, mapa } }],
    ligacoes: [],
    viewport: { x: 0, y: 0, zoom: 1 },
  };
}

export function ehCanvasDeMapa(canvas: CanvasDoLab | null | undefined): boolean {
  if (!canvas || !Array.isArray(canvas.nos)) return false;
  const no = canvas.nos.find((n) => n.id === ID_DO_NO_DO_MAPA);
  return !!no && no.dados && (no.dados as Record<string, unknown>).formato === FORMATO;
}

const texto = (v: unknown, max = 300) => (typeof v === "string" ? v.slice(0, max) : undefined);

function etapaValida(b: unknown): EtapaDoMapa | null {
  if (!b || typeof b !== "object") return null;
  const o = b as Record<string, unknown>;
  if (typeof o.id !== "string" || !o.id || !ehTipoDeEtapa(o.tipo)) return null;
  const metricas = Array.isArray(o.metricas)
    ? (o.metricas as unknown[]).flatMap((m) => {
      if (!m || typeof m !== "object") return [];
      const x = m as Record<string, unknown>;
      const rotulo = texto(x.rotulo, 60);
      if (!rotulo) return [];
      return [{ rotulo, valor: typeof x.valor === "string" ? x.valor.slice(0, 60) : null, fonte: texto(x.fonte, 40) || "sem fonte" }];
    })
    : undefined;
  const escolhas: Record<string, string> = {};
  if (o.escolhas && typeof o.escolhas === "object") for (const [k, v] of Object.entries(o.escolhas as Record<string, unknown>)) if (typeof v === "string") escolhas[k.slice(0, 40)] = v.slice(0, 500);
  return {
    id: o.id.slice(0, 80),
    tipo: o.tipo,
    titulo: texto(o.titulo, 120) || "Etapa",
    legenda: texto(o.legenda, 160),
    preco: typeof o.preco === "string" ? o.preco.slice(0, 40) : null,
    exemplo: o.exemplo === true,
    coluna: Number.isFinite(Number(o.coluna)) ? Math.max(0, Math.min(30, Math.round(Number(o.coluna)))) : 0,
    linha: Number.isFinite(Number(o.linha)) ? Math.max(0, Math.min(30, Math.round(Number(o.linha)))) : 0,
    x: Number.isFinite(Number(o.x)) && o.x !== null && o.x !== undefined ? Math.max(-4000, Math.min(8000, Math.round(Number(o.x)))) : undefined,
    y: Number.isFinite(Number(o.y)) && o.y !== null && o.y !== undefined ? Math.max(-4000, Math.min(8000, Math.round(Number(o.y)))) : undefined,
    url: texto(o.url, 500),
    canal: texto(o.canal, 60),
    ferramenta: texto(o.ferramenta, 60),
    motor: texto(o.motor, 60),
    metricas,
    escolhas,
    imagem: texto(o.imagem, 800) || null,
    estado: texto(o.estado, 40) || null,
    cor: typeof o.cor === "string" && /^#[0-9a-fA-F]{6}$/.test(o.cor) ? o.cor : null,
    icone: texto(o.icone, 40) || null,
    tamanho: o.tamanho === "compacto" || o.tamanho === "grande" ? o.tamanho : undefined,
    largura: medidaValida(o.largura),
    altura: medidaValida(o.altura),
    texto: texto(o.texto, 4000),
    variante: o.variante === "texto" ? "texto" : o.variante === "nota" ? "nota" : undefined,
    copy: copyValida(o.copy),
  };
}

/** INF-27: largura/altura da alça de tamanho, entre 64 e 1600 px. */
function medidaValida(v: unknown): number | undefined {
  const n = Number(v);
  if (v === null || v === undefined || v === "" || !Number.isFinite(n)) return undefined;
  return Math.max(MEDIDA_MINIMA, Math.min(MEDIDA_MAXIMA, Math.round(n)));
}

function copyValida(v: unknown): CopyDaEtapa | undefined {
  if (!v || typeof v !== "object") return undefined;
  const o = v as Record<string, unknown>;
  const c: CopyDaEtapa = {
    headline: texto(o.headline, 300),
    bullets: Array.isArray(o.bullets) ? (o.bullets as unknown[]).flatMap((b) => (typeof b === "string" && b.trim() ? [b.slice(0, 300)] : [])).slice(0, 8) : undefined,
    cta: texto(o.cta, 120),
    email: texto(o.email, 4000),
    whatsapp: texto(o.whatsapp, 1500),
    anuncio: texto(o.anuncio, 2500),
    em: texto(o.em, 40),
    origem: texto(o.origem, 80),
  };
  return Object.values(c).some((x) => x !== undefined && x !== "") ? c : undefined;
}

export function nivelValido(b: unknown, profundidade = 0): NivelDoMapa | null {
  if (!b || typeof b !== "object" || profundidade > MAX_PROFUNDIDADE) return null;
  const o = b as Record<string, unknown>;
  const etapas = (Array.isArray(o.etapas) ? o.etapas : []).map(etapaValida).filter((e): e is EtapaDoMapa => !!e).slice(0, MAX_ETAPAS_POR_NIVEL);
  const ids = new Set(etapas.map((e) => e.id));
  const pares = new Set<string>();
  const setas: SetaDoMapa[] = (Array.isArray(o.setas) ? o.setas : []).flatMap((s) => {
    if (!s || typeof s !== "object") return [];
    const x = s as Record<string, unknown>;
    const de = String(x.de || ""), para = String(x.para || "");
    // Validação das conexões: as duas pontas existem, nunca liga a etapa nela mesma e não duplica.
    if (!ids.has(de) || !ids.has(para) || de === para || pares.has(`${de}>${para}`)) return [];
    pares.add(`${de}>${para}`);
    const tom = x.tom === "verde" || x.tom === "vermelho" || x.tom === "tracejado" ? x.tom : "neutro";
    return [{ id: texto(x.id, 170) || `${de}__${para}`, de, para, rotulo: texto(x.rotulo, 40), valor: texto(x.valor, 40), tom }];
  });
  const grupos: GrupoDoMapa[] = (Array.isArray(o.grupos) ? o.grupos : []).flatMap((g) => {
    if (!g || typeof g !== "object") return [];
    const x = g as Record<string, unknown>;
    const membros = (Array.isArray(x.ids) ? x.ids : []).filter((i): i is string => typeof i === "string" && ids.has(i));
    if (membros.length < 1 || typeof x.id !== "string") return [];
    return [{ id: x.id.slice(0, 80), titulo: texto(x.titulo, 80) || "Grupo", ids: membros, cor: typeof x.cor === "string" && /^#[0-9a-fA-F]{6}$/.test(x.cor) ? x.cor : undefined }];
  }).slice(0, 40);
  const filhos: Record<string, NivelDoMapa> = {};
  if (o.filhos && typeof o.filhos === "object") {
    for (const [k, v] of Object.entries(o.filhos as Record<string, unknown>)) {
      if (!ids.has(k)) continue;
      const f = nivelValido(v, profundidade + 1);
      if (f) filhos[k] = f;
    }
  }
  const chips = Array.isArray(o.chips)
    ? (o.chips as unknown[]).flatMap((m) => {
      if (!m || typeof m !== "object") return [];
      const x = m as Record<string, unknown>;
      const rotulo = texto(x.rotulo, 60);
      return rotulo ? [{ rotulo, valor: typeof x.valor === "string" ? x.valor.slice(0, 80) : null, fonte: texto(x.fonte, 40) || "sem fonte" }] : [];
    })
    : undefined;
  return { id: texto(o.id, 80) || "raiz", titulo: texto(o.titulo, 120) || "Mapa", etapas, setas, filhos, chips, ...(grupos.length ? { grupos } : {}) };
}

/** Lê o mapa do canvas salvo; null quando o projeto não é do formato novo. */
export function mapaDoCanvas(canvas: CanvasDoLab | null | undefined): MapaDoLab | null {
  if (!ehCanvasDeMapa(canvas)) return null;
  const no = canvas!.nos.find((n) => n.id === ID_DO_NO_DO_MAPA)!;
  const bruto = (no.dados as Record<string, unknown>).mapa as Record<string, unknown> | undefined;
  if (!bruto || typeof bruto !== "object") return null;
  const raiz = nivelValido(bruto.raiz);
  if (!raiz) return null;
  const dono = bruto.dono && typeof bruto.dono === "object" ? (bruto.dono as MapaDoLab["dono"]) : { tipo: "livre" as const };
  const of = (bruto.oferta && typeof bruto.oferta === "object" ? bruto.oferta : {}) as Record<string, unknown>;
  const entradaV4 = entradaV4Valida(bruto.entradaV4);
  return {
    formato: FORMATO,
    ...(bruto.tipo === "projeto" || bruto.tipo === "funil" ? { tipo: bruto.tipo as "projeto" | "funil" } : {}),
    modelo: texto(bruto.modelo, 60) || "livre",
    nome: texto(bruto.nome, 120) || raiz.titulo,
    dono,
    oferta: {
      objetivo: texto(of.objetivo, 400) || null,
      produto: texto(of.produto, 160) || null,
      preco: texto(of.preco, 60) || null,
      entregas: Array.isArray(of.entregas) ? (of.entregas as unknown[]).filter((x): x is string => typeof x === "string").slice(0, 12) : [],
    },
    respostas: bruto.respostas && typeof bruto.respostas === "object" ? (bruto.respostas as Record<string, string>) : undefined,
    ...(entradaV4 ? { entradaV4 } : {}),
    raiz,
  };
}

/** Caminho (ids das etapas) → nível. Caminho vazio = raiz. */
export function nivelNoCaminho(raiz: NivelDoMapa, caminho: string[]): NivelDoMapa | null {
  let atual: NivelDoMapa | null = raiz;
  for (const id of caminho) {
    atual = atual && atual.filhos ? atual.filhos[id] || null : null;
    if (!atual) return null;
  }
  return atual;
}

/** Troca o nível no caminho (imutável). */
export function trocarNivel(raiz: NivelDoMapa, caminho: string[], novo: NivelDoMapa): NivelDoMapa {
  if (!caminho.length) return novo;
  const [primeiro, ...resto] = caminho;
  const filho = raiz.filhos && raiz.filhos[primeiro];
  if (!filho) return raiz;
  return { ...raiz, filhos: { ...raiz.filhos, [primeiro]: trocarNivel(filho, resto, novo) } };
}

/** Leva E: tipo do mapa (sem o campo = funil). */
export const tipoDoMapa = (m: { tipo?: unknown } | null | undefined): "projeto" | "funil" => (m && m.tipo === "projeto" ? "projeto" : "funil");
