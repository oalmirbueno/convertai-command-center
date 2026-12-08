import { ETAPAS } from "./catalogo";
import { centroDa, encaixar, posicaoDa, tamanhoDa, TAMANHO_DA_NOTA } from "./layout";
import type { EtapaDoMapa, NivelDoMapa } from "./tipos";

/**
 * Notas e seções do canvas (INF-27, 08/12/2026).
 *
 * - Cada etapa cai numa seção (Status, Canal, Esteira, Dor/Promessa/Copy, ICPs, Landing, Criativos,
 *   KPIs, Travas, Depende do Almir, Próximo passo). A nota vai pela palavra do título; o cartão do
 *   funil vai pelo tipo (tráfego e anúncio = Criativos; páginas de entrada = Landing; o resto = Esteira).
 * - Cor por seção só com a identidade da Aceleriq: verde #00A500, preto, branco e neutros.
 * - Texto da nota só na EXIBIÇÃO: valor técnico vira rótulo ("nao_vendavel" → "Não vendável"), "()"
 *   vazio some, título em negrito e conteúdo em lista. O texto salvo não muda.
 * - "Organizar automaticamente": o funil numa faixa (Criativos → Landing → Esteira) e as notas em
 *   colunas por seção logo abaixo, alinhadas à grade.
 */

export type ChaveDaSecao =
  | "status" | "canal" | "esteira" | "dor" | "icps" | "landing" | "criativos" | "kpis" | "travas" | "almir" | "proximo" | "outras";

export interface SecaoDoCanvas {
  chave: ChaveDaSecao;
  rotulo: string;
  /** Cor de destaque (faixa do topo da nota e ponto da seção). */
  cor: string;
  /** Fundo da nota. */
  fundo: string;
  /** Borda da nota. */
  borda: string;
  /** Cor do texto da nota. */
  tinta: string;
}

const VERDE = "#00A500";
const VERDE_ESCURO = "#007A00";
const PRETO = "#111111";

/** Ordem pedida pelo Almir (INF-27). */
export const SECOES: SecaoDoCanvas[] = [
  { chave: "status", rotulo: "Status", cor: VERDE, fundo: "#F1FBF1", borda: "#CFEFCF", tinta: PRETO },
  { chave: "canal", rotulo: "Canal", cor: PRETO, fundo: "#FFFFFF", borda: "#E4E7EA", tinta: PRETO },
  { chave: "esteira", rotulo: "Esteira", cor: VERDE_ESCURO, fundo: "#FFFFFF", borda: "#CFEFCF", tinta: PRETO },
  { chave: "dor", rotulo: "Dor, promessa e copy", cor: "#3D4247", fundo: "#F4F5F7", borda: "#E4E7EA", tinta: PRETO },
  { chave: "icps", rotulo: "ICPs", cor: "#6B7178", fundo: "#FFFFFF", borda: "#E4E7EA", tinta: PRETO },
  { chave: "landing", rotulo: "Landing", cor: VERDE, fundo: "#FFFFFF", borda: "#CFEFCF", tinta: PRETO },
  { chave: "criativos", rotulo: "Criativos", cor: "#8F969D", fundo: "#FFFFFF", borda: "#E4E7EA", tinta: PRETO },
  { chave: "kpis", rotulo: "KPIs", cor: VERDE_ESCURO, fundo: "#F1FBF1", borda: "#CFEFCF", tinta: PRETO },
  { chave: "travas", rotulo: "Travas", cor: PRETO, fundo: "#1B1D1F", borda: "#1B1D1F", tinta: "#FFFFFF" },
  { chave: "almir", rotulo: "Depende do Almir", cor: VERDE, fundo: "#E6F6E6", borda: VERDE, tinta: PRETO },
  { chave: "proximo", rotulo: "Próximo passo", cor: PRETO, fundo: "#FFFFFF", borda: PRETO, tinta: PRETO },
  { chave: "outras", rotulo: "Notas", cor: "#8F969D", fundo: "#FFFFFF", borda: "#E4E7EA", tinta: PRETO },
];
export const SECAO = Object.fromEntries(SECOES.map((s) => [s.chave, s])) as Record<ChaveDaSecao, SecaoDoCanvas>;

const sem = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();

/** Seção da nota pela palavra do título (ou do começo do texto). */
export function secaoDaNota(e: Pick<EtapaDoMapa, "titulo" | "texto">): ChaveDaSecao {
  const t = sem(`${e.titulo || ""} ${(e.texto || "").split("\n")[0]}`.slice(0, 160));
  if (/DEPENDE DO ALMIR/.test(t)) return "almir";
  if (/PROXIMO PASSO/.test(t)) return "proximo";
  if (/\bSTATUS\b/.test(t)) return "status";
  if (/\bCANA(L|IS)\b/.test(t)) return "canal";
  if (/\bESTEIRA\b/.test(t)) return "esteira";
  if (/\bTRAVA/.test(t)) return "travas";
  if (/\bKPI/.test(t)) return "kpis";
  if (/\bICP/.test(t)) return "icps";
  if (/\b(DOR|PROMESSA|COPY|ANGULO)\b/.test(t)) return "dor";
  if (/\bLANDING\b/.test(t)) return "landing";
  if (/\bCRIATIVO/.test(t)) return "criativos";
  return "outras";
}

export const TIPOS_DE_LANDING = new Set(["landing", "pagina_captura", "home", "vsl", "quiz", "webinar", "aplicacao"]);

export function secaoDa(e: EtapaDoMapa): ChaveDaSecao {
  if (e.tipo === "nota") return secaoDaNota(e);
  const g = ETAPAS[e.tipo].grupo;
  if (g === "Tráfego" || g === "Anúncios") return "criativos";
  if (TIPOS_DE_LANDING.has(e.tipo)) return "landing";
  return "esteira";
}

// ------------------------------------------------------------------ texto legível

/** Valores técnicos que aparecem em funis-completos.json, com a grafia certa. */
const ROTULOS: Record<string, string> = {
  vendavel_agora: "Vendável agora",
  quase_pronto: "Quase pronto",
  nao_vendavel: "Não vendável",
  sem_preco: "Sem preço",
  upsell_de_sistema_web: "Upsell de sistema web",
  direct_instagram_e_whatsapp_morno: "Direct do Instagram e WhatsApp morno",
  direct_com_demo_por_nicho: "Direct com demo por nicho",
  indicacao_e_whatsapp: "Indicação e WhatsApp",
  indicacao_e_clientes_atuais: "Indicação e clientes atuais",
  demo_no_whatsapp: "Demo no WhatsApp",
  raio_x_em_lote: "Raio-X em lote",
  embutido_no_pulso: "Embutido no Pulso",
  demo_em_reel_da_aceleriq: "Demo em reel da Aceleriq",
  produtos_proprios: "Produtos próprios",
  piloto_manual_com_estetica: "Piloto manual com estética",
  cross_sell_do_site: "Cross-sell do site",
  argumento_dentro_do_pulso: "Argumento dentro do Pulso",
  demo_consultiva_para_clinica_piloto: "Demo consultiva para clínica piloto",
  anuncio_local_brusque: "Anúncio local Brusque",
  nenhum_ate_decisao: "Nenhum até decisão",
  a_preencher: "A preencher",
  a_definir: "A definir",
  escolher_por_cliente: "Escolher por cliente",
};
/** Acento das palavras soltas (valor técnico que não está na lista). */
const PALAVRAS: Record<string, string> = {
  nao: "não", vendavel: "vendável", indicacao: "indicação", anuncio: "anúncio", anuncios: "anúncios", ate: "até", decisao: "decisão",
  clinica: "clínica", estetica: "estética", proprios: "próprios", proprio: "próprio", preco: "preço", pagina: "página", proximo: "próximo",
  servico: "serviço", conteudo: "conteúdo", whatsapp: "WhatsApp", instagram: "Instagram", aceleriq: "Aceleriq", almir: "Almir",
};

/** "nao_vendavel" → "Não vendável"; no meio da frase fica em minúscula. */
export function rotuloLegivel(valor: string, inicio = true): string {
  const v = valor.trim();
  if (ROTULOS[v]) return inicio ? ROTULOS[v] : ROTULOS[v].charAt(0).toLowerCase() + ROTULOS[v].slice(1);
  const t = v.split("_").filter(Boolean).map((p) => PALAVRAS[p] || p).join(" ");
  return inicio ? t.charAt(0).toUpperCase() + t.slice(1) : t;
}

// Sem lookbehind nem classes de propriedade Unicode (navegador antigo): o caractere de antes vai no grupo 1 e volta igual.
const TECNICO = /(^|[^A-Za-z\u00C0-\u00FF0-9@./-])([a-z][a-z0-9]*(?:_[a-z0-9]+)+)(?![A-Za-z\u00C0-\u00FF0-9/])/g;

/** Limpa uma linha para a tela: valores técnicos viram rótulo e "()" vazio some. */
export function linhaLegivel(linha: string): string {
  const limpa = linha.replace(/\s*\(\s*\)/g, "").trim();
  // Link, e-mail e @perfil ficam como estão.
  return limpa
    .split(/(\s+)/)
    .map((w, i) => (/:\/\/|@|^www\./i.test(w) ? w : w.replace(TECNICO, (_m, antes: string, tok: string, pos: number) => antes + rotuloLegivel(tok, i === 0 && pos === 0 && !antes))))
    .join("")
    .replace(/\s{2,}/g, " ");
}

const PRESERVAR: Record<string, string> = { ALMIR: "Almir", ACELERIQ: "Aceleriq", ICPS: "ICPs", KPIS: "KPIs", WHATSAPP: "WhatsApp", INSTAGRAM: "Instagram", CRM: "CRM", LP: "LP", PWA: "PWA", IA: "IA" };

/** "DEPENDE DO ALMIR (Decisão do Almir pendente)" → "Depende do Almir (Decisão do Almir pendente)". */
export function tituloLegivel(t: string): string {
  // Só palavra toda em maiúscula ("KPIs" e "ICPs" ficam).
  const r = t.trim().replace(/(^|[^A-Za-z\u00C0-\u00FF])([A-Z\u00C0-\u00DE][A-Z\u00C0-\u00DE0-9]+)(?![A-Za-z\u00C0-\u00FF0-9])/g, (_m, antes: string, w: string) => antes + (PRESERVAR[w] || w.toLowerCase()));
  return r.charAt(0).toUpperCase() + r.slice(1);
}

export interface BlocoDaNota { subtitulo?: string; itens: string[] }
export interface NotaLegivel { titulo: string; blocos: BlocoDaNota[] }

const SUBTITULO = /^([A-Z\u00C0-\u00DE][A-Z\u00C0-\u00DE0-9 ()/-]{2,}?)\s*:\s*(.*)$/;

/** Título e lista da nota, a partir do texto salvo (sem inventar nada). */
export function lerNota(e: Pick<EtapaDoMapa, "titulo" | "texto">): NotaLegivel {
  const bruto = (e.texto || "").replace(/\r/g, "");
  const titulo0 = (e.titulo || "").trim();
  let linhas = bruto.split("\n");
  // Tira o "TÍTULO:" do começo quando ele repete o título da nota.
  if (titulo0 && linhas.length && sem(linhas[0]).startsWith(`${sem(titulo0)}:`)) linhas[0] = linhas[0].slice(linhas[0].indexOf(":", titulo0.length - 1) + 1);
  else if (!titulo0 && linhas.length) {
    const m = linhas[0].match(SUBTITULO);
    if (m) linhas[0] = m[2];
  }
  const titulo = tituloLegivel(titulo0 || (bruto.match(SUBTITULO)?.[1] ?? "Nota"));
  const blocos: BlocoDaNota[] = [];
  let atual: BlocoDaNota = { itens: [] };
  const fechar = () => { if (atual.itens.length || atual.subtitulo) blocos.push(atual); };
  linhas = linhas.map((l) => l.trim());
  for (const l of linhas) {
    if (!l) { fechar(); atual = { itens: [] }; continue; }
    const sub = !l.startsWith("-") ? l.match(SUBTITULO) : null;
    if (sub && sub[1].trim().length <= 40) {
      fechar();
      atual = { subtitulo: tituloLegivel(sub[1]), itens: [] };
      if (sub[2].trim()) atual.itens.push(linhaLegivel(sub[2]));
      continue;
    }
    const item = linhaLegivel(l.replace(/^[-•*]\s*/, ""));
    if (item) atual.itens.push(item);
  }
  fechar();
  // A mesma informação duas vezes seguidas (o valor técnico e o rótulo, como no canal) aparece uma vez só.
  for (const b of blocos) b.itens = b.itens.filter((x, i, a) => a.findIndex((y) => y.toLowerCase() === x.toLowerCase()) === i);
  return { titulo, blocos };
}

// ------------------------------------------------------------------ organizar automaticamente

/** Altura que a nota pede para mostrar tudo sem rolar (estimativa pela quantidade de texto). */
export function alturaDaNota(e: EtapaDoMapa, largura: number): number {
  const n = lerNota(e);
  const porLinha = Math.max(16, Math.floor((largura - 40) / 7.4));
  let h = 56;
  for (const b of n.blocos) {
    if (b.subtitulo) h += 22;
    for (const i of b.itens) h += Math.ceil(i.length / porLinha) * 20 + 4;
    h += 8;
  }
  return Math.max(TAMANHO_DA_NOTA.h, Math.min(416, encaixar(h)));
}

export const LARGURA_DA_COLUNA_DE_NOTAS = 272;
const VAO = 32;
/** Próxima linha da grade (para o canto de cima à esquerda ficar sempre na grade). */
const naGrade = (v: number) => Math.ceil(v / 16) * 16;
const VAO_DA_SECAO = 64;
/** Vão entre cartões da mesma coluna do funil (cabe a seta com o rótulo). */
const VAO_DO_FUNIL = 80;
const INICIO = { x: 64, y: 96 };

const ORDEM_DO_FUNIL: ChaveDaSecao[] = ["criativos", "landing", "esteira"];
const ORDEM_DAS_NOTAS: ChaveDaSecao[] = ["status", "canal", "dor", "icps", "kpis", "travas", "almir", "proximo", "esteira", "landing", "criativos", "outras"];

/**
 * Arruma o nível: faixa de cima com o funil (Criativos → Landing → Esteira, a esteira mantém a ordem
 * de coluna/linha do modelo) e, embaixo, uma coluna por seção de nota. Tudo encaixado na grade.
 * Nota sem medida própria ganha a largura da coluna e a altura do texto; medida escolhida na alça fica.
 */
export function organizarNivel(nivel: NivelDoMapa): NivelDoMapa {
  const novas = new Map<string, Partial<EtapaDoMapa>>();
  const funil = nivel.etapas.filter((e) => e.tipo !== "nota");
  const notas = nivel.etapas.filter((e) => e.tipo === "nota");
  const ordenar = (a: EtapaDoMapa, b: EtapaDoMapa) => a.coluna - b.coluna || a.linha - b.linha || centroDa(a).cx - centroDa(b).cx || centroDa(a).cy - centroDa(b).cy;

  // Faixa do funil: colunas pela coluna do modelo, centradas na altura da coluna mais alta (as setas
  // que pulam uma coluna passam pelo vão do meio em vez de cortar um cartão).
  type Coluna = { x: number; larg: number; membros: EtapaDoMapa[]; altura: number };
  const colunasDoFunil: Coluna[] = [];
  let x = INICIO.x;
  const alturaDe = (e: EtapaDoMapa) => tamanhoDa(e).h + (ETAPAS[e.tipo].forma === "canal" ? 56 : 0);
  for (const chave of ORDEM_DO_FUNIL) {
    const membros = funil.filter((e) => secaoDa(e) === chave).sort(ordenar);
    if (!membros.length) continue;
    const colunas = [...new Set(membros.map((e) => e.coluna))].sort((a, b) => a - b);
    for (const c of colunas) {
      const daColuna = membros.filter((e) => e.coluna === c).sort(ordenar);
      const larg = Math.max(...daColuna.map((e) => tamanhoDa(e).w));
      const altura = daColuna.reduce((t, e) => t + alturaDe(e), 0) + VAO_DO_FUNIL * (daColuna.length - 1);
      colunasDoFunil.push({ x, larg, membros: daColuna, altura });
      x = naGrade(x + larg + VAO * 2);
    }
    x = naGrade(x + VAO_DA_SECAO - VAO);
  }
  const maisAlta = Math.max(0, ...colunasDoFunil.map((c) => c.altura));
  for (const c of colunasDoFunil) {
    let y = naGrade(INICIO.y + (maisAlta - c.altura) / 2);
    for (const e of c.membros) {
      const t = tamanhoDa(e);
      novas.set(e.id, { x: c.x + c.larg / 2, y: y + t.h / 2 });
      y = naGrade(y + alturaDe(e) + VAO_DO_FUNIL);
    }
  }
  const fundoDoFunil = INICIO.y + maisAlta + 16;

  // Colunas das notas.
  x = INICIO.x;
  const topoDasNotas = funil.length ? naGrade(fundoDoFunil + 96) : INICIO.y;
  for (const chave of ORDEM_DAS_NOTAS) {
    const membros = notas.filter((e) => secaoDaNota(e) === chave).sort(ordenar);
    if (!membros.length) continue;
    const larg = Math.max(LARGURA_DA_COLUNA_DE_NOTAS, ...membros.map((e) => (typeof e.largura === "number" ? e.largura : 0)));
    let y = topoDasNotas;
    for (const e of membros) {
      const w = typeof e.largura === "number" ? e.largura : LARGURA_DA_COLUNA_DE_NOTAS;
      const h = typeof e.altura === "number" ? e.altura : alturaDaNota(e, w);
      novas.set(e.id, { x: x + w / 2, y: y + h / 2, largura: w, altura: h });
      y = naGrade(y + h + VAO);
    }
    x = naGrade(x + larg + VAO_DA_SECAO);
  }
  return { ...nivel, etapas: nivel.etapas.map((e) => (novas.has(e.id) ? { ...e, ...novas.get(e.id) } : e)) };
}

/** Caixas das seções (para o fundo de cada coluna): o retângulo que envolve as etapas de cada seção. */
export function caixasDasSecoes(etapas: EtapaDoMapa[]) {
  const por = new Map<ChaveDaSecao, { x0: number; y0: number; x1: number; y1: number; n: number }>();
  for (const e of etapas) {
    const k = secaoDa(e);
    const p = posicaoDa(e);
    const abaixo = e.tipo !== "nota" && ETAPAS[e.tipo].forma === "canal" ? 56 : 0;
    const c = por.get(k) || { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity, n: 0 };
    por.set(k, { x0: Math.min(c.x0, p.x), y0: Math.min(c.y0, p.y), x1: Math.max(c.x1, p.x + p.w), y1: Math.max(c.y1, p.y + p.h + abaixo), n: c.n + 1 });
  }
  return SECOES.flatMap((s) => {
    const c = por.get(s.chave);
    return c ? [{ secao: s, x: c.x0 - 20, y: c.y0 - 52, w: c.x1 - c.x0 + 40, h: c.y1 - c.y0 + 72, total: c.n }] : [];
  });
}

// ------------------------------------------------------------------ alinhar e distribuir

export type ModoDeAlinhar = "esquerda" | "centro" | "direita" | "topo" | "meio" | "base" | "distribuir_h" | "distribuir_v";

/** Novos centros (x, y) das etapas selecionadas, alinhadas ou distribuídas por igual (pela borda). */
export function alinharEtapas(etapas: EtapaDoMapa[], modo: ModoDeAlinhar): Record<string, { x: number; y: number }> {
  const r: Record<string, { x: number; y: number }> = {};
  if (etapas.length < 2) return r;
  const ps = etapas.map((e) => ({ e, p: posicaoDa(e) }));
  const x0 = Math.min(...ps.map((q) => q.p.x)), x1 = Math.max(...ps.map((q) => q.p.x + q.p.w));
  const y0 = Math.min(...ps.map((q) => q.p.y)), y1 = Math.max(...ps.map((q) => q.p.y + q.p.h));
  const meioX = (x0 + x1) / 2, meioY = (y0 + y1) / 2;
  if (modo === "distribuir_h" || modo === "distribuir_v") {
    const h = modo === "distribuir_h";
    const ord = [...ps].sort((a, b) => (h ? a.p.x - b.p.x : a.p.y - b.p.y));
    const total = ord.reduce((s, q) => s + (h ? q.p.w : q.p.h), 0);
    const vao = ((h ? x1 - x0 : y1 - y0) - total) / (ord.length - 1);
    let cursor = h ? x0 : y0;
    for (const q of ord) {
      const tam = h ? q.p.w : q.p.h;
      r[q.e.id] = h ? { x: Math.round(cursor + tam / 2), y: q.p.cy } : { x: q.p.cx, y: Math.round(cursor + tam / 2) };
      cursor += tam + vao;
    }
    return r;
  }
  for (const { e, p } of ps) {
    let cx = p.cx, cy = p.cy;
    if (modo === "esquerda") cx = x0 + p.w / 2;
    else if (modo === "direita") cx = x1 - p.w / 2;
    else if (modo === "centro") cx = meioX;
    else if (modo === "topo") cy = y0 + p.h / 2;
    else if (modo === "base") cy = y1 - p.h / 2;
    else if (modo === "meio") cy = meioY;
    r[e.id] = { x: Math.round(cx), y: Math.round(cy) };
  }
  return r;
}
