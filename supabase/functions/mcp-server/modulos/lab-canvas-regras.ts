/**
 * MCP 2.57.0 (08/12/2026, INF-24 v4): regras puras do Laboratório em canvas (mapa do funil).
 *
 * O mapa mora em lab_projetos.canvas como UM nó `funil` (id `mapa_do_funil`) com
 * dados.formato = "lab-canvas-v1" e dados.mapa (mesmo formato da tela, src/features/lab-canvas).
 * Sem tabela nova e sem DDL. Este arquivo não tem Deno nem banco: valida e aplica operações no
 * mapa, para o MCP gravar pela própria função `laboratorio` (projeto_salvar, com versão).
 */

type Objeto = Record<string, unknown>;

export const FORMATO_DO_MAPA = 'lab-canvas-v1';
export const ID_DO_NO_DO_MAPA = 'mapa_do_funil';

/** Os mesmos tipos de ETAPAS (src/features/lab-canvas/catalogo.ts); um teste confere que batem. */
export const TIPOS_DE_ETAPA = [
  'anuncio', 'organico', 'instagram', 'facebook', 'youtube', 'linkedin', 'google', 'tiktok', 'email_canal', 'indicacao',
  'pagina_vendas', 'pagina_captura', 'landing', 'vsl', 'quiz', 'webinar', 'aplicacao', 'home',
  'checkout', 'order_bump', 'upsell', 'downsell', 'comprou', 'obrigado', 'membros',
  'email_pos', 'email_remarketing', 'lista_email', 'whatsapp_recuperacao', 'whatsapp_grupo', 'remarketing', 'pixel', 'call', 'espera',
  'campanha', 'conjunto', 'publico', 'criativo', 'resultado',
  'nota',
] as const;
export type TipoDeEtapa = (typeof TIPOS_DE_ETAPA)[number];
export const ehTipo = (v: unknown): v is TipoDeEtapa => typeof v === 'string' && (TIPOS_DE_ETAPA as readonly string[]).includes(v);

export const TONS = ['neutro', 'verde', 'vermelho', 'tracejado'] as const;
export const PECAS_DE_COPY = ['headline', 'bullets', 'cta', 'anuncio', 'email', 'whatsapp'] as const;

export interface Etapa { id: string; tipo: TipoDeEtapa; titulo: string; coluna: number; linha: number; x?: number; y?: number; [k: string]: unknown }
export interface Seta { id: string; de: string; para: string; rotulo?: string; valor?: string; tom?: string }
export interface Nivel { id: string; titulo: string; etapas: Etapa[]; setas: Seta[]; filhos?: Record<string, Nivel>; grupos?: unknown[]; chips?: unknown[] }
export interface Mapa { formato: string; modelo?: string; nome: string; dono: Objeto; oferta: Objeto; respostas?: Objeto; raiz: Nivel }

const obj = (v: unknown): Objeto => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Objeto) : {});
const lista = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const txt = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : undefined);

export function noDoMapa(canvas: unknown): Objeto | null {
  const no = lista(obj(canvas).nos).map(obj).find((n) => n.id === ID_DO_NO_DO_MAPA);
  return no && obj(no.dados).formato === FORMATO_DO_MAPA ? no : null;
}

export function mapaDoCanvas(canvas: unknown): Mapa | null {
  const no = noDoMapa(canvas);
  if (!no) return null;
  const m = obj(obj(no.dados).mapa);
  if (!m.raiz) return null;
  return m as unknown as Mapa;
}

/** O canvas com o mapa novo (mantém o resto do nó e do canvas). */
export function canvasComMapa(canvas: unknown, mapa: Mapa): Objeto {
  const c = obj(canvas);
  const nos = lista(c.nos).map(obj).map((n) => (n.id === ID_DO_NO_DO_MAPA ? { ...n, dados: { ...obj(n.dados), formato: FORMATO_DO_MAPA, mapa } } : n));
  return { ...c, nos };
}

export function nivelNoCaminho(raiz: Nivel, caminho: string[]): Nivel | null {
  let n: Nivel | null = raiz;
  for (const id of caminho) { n = n && n.filhos ? n.filhos[id] || null : null; if (!n) return null; }
  return n;
}

export function trocarNivel(raiz: Nivel, caminho: string[], novo: Nivel): Nivel {
  if (!caminho.length) return novo;
  const [primeiro, ...resto] = caminho;
  const filho = raiz.filhos && raiz.filhos[primeiro];
  if (!filho) return raiz;
  return { ...raiz, filhos: { ...(raiz.filhos || {}), [primeiro]: trocarNivel(filho, resto, novo) } };
}

// ------------------------------------------------------------------ operações

export type Operacao =
  | { op: 'adicionar_etapa'; caminho?: string[]; tipo: string; titulo?: string; legenda?: string; preco?: string; url?: string; ligar_de?: string }
  | { op: 'atualizar_etapa'; caminho?: string[]; id: string; campos: Objeto }
  | { op: 'remover_etapa'; caminho?: string[]; id: string }
  | { op: 'ligar'; caminho?: string[]; de: string; para: string; rotulo?: string; valor?: string; tom?: string }
  | { op: 'atualizar_seta'; caminho?: string[]; id?: string; de?: string; para?: string; rotulo?: string; valor?: string; tom?: string }
  | { op: 'desligar'; caminho?: string[]; id?: string; de?: string; para?: string }
  | { op: 'aplicar_copy'; caminho?: string[]; id: string; copy: Objeto };

const CAMPOS_EDITAVEIS: Record<string, number> = { titulo: 120, legenda: 160, preco: 40, url: 500, canal: 60, ferramenta: 60, motor: 60, texto: 4000, icone: 40 };

export function copyValida(v: unknown): Objeto | undefined {
  const o = obj(v);
  const c: Objeto = {};
  for (const k of ['headline', 'cta']) { const t = txt(o[k], k === 'cta' ? 120 : 300); if (t) c[k] = t; }
  for (const k of ['anuncio', 'email', 'whatsapp']) { const t = txt(o[k], k === 'email' ? 4000 : 2500); if (t) c[k] = t; }
  const b = lista(o.bullets).filter((x): x is string => typeof x === 'string' && !!x.trim()).map((x) => x.slice(0, 300)).slice(0, 8);
  if (b.length) c.bullets = b;
  if (!Object.keys(c).length) return undefined;
  c.em = new Date().toISOString();
  c.origem = txt(o.origem, 80) || 'mcp';
  return c;
}

function novoId(tipo: string, usados: Set<string>): string {
  for (let i = 0; i < 50; i++) {
    const id = `${tipo}_${Date.now().toString(36)}${Math.floor(Math.random() * 1e5).toString(36)}`;
    if (!usados.has(id)) return id;
  }
  return `${tipo}_${usados.size + 1}`;
}

/** Aplica as operações em ordem. Uma operação inválida não grava nada (erros voltam todos). */
export function aplicarOperacoes(mapa: Mapa, ops: Operacao[]): { mapa: Mapa; feitos: Objeto[]; erros: string[] } {
  let raiz = mapa.raiz;
  const feitos: Objeto[] = [];
  const erros: string[] = [];
  ops.forEach((o, i) => {
    const caminho = Array.isArray(o.caminho) ? o.caminho.map(String) : [];
    const nivel = nivelNoCaminho(raiz, caminho);
    if (!nivel) { erros.push(`#${i + 1}: caminho ${caminho.join('/') || '(raiz)'} não existe.`); return; }
    const ids = new Set(nivel.etapas.map((e) => e.id));
    let novo: Nivel = nivel;
    switch (o.op) {
      case 'adicionar_etapa': {
        if (!ehTipo(o.tipo)) { erros.push(`#${i + 1}: tipo "${o.tipo}" não existe (use um de TIPOS_DE_ETAPA).`); return; }
        if (nivel.etapas.length >= 60) { erros.push(`#${i + 1}: o nível já tem 60 etapas.`); return; }
        const id = novoId(o.tipo, ids);
        const livres = nivel.etapas.filter((e) => typeof e.x === 'number' && typeof e.y === 'number');
        const coluna = nivel.etapas.length ? Math.max(...nivel.etapas.map((e) => e.coluna)) + 1 : 0;
        const pos = livres.length ? { x: Math.round((Math.max(...livres.map((e) => e.x as number)) + 288) / 16) * 16, y: Math.round(livres.reduce((a, e) => a + (e.y as number), 0) / livres.length / 16) * 16 } : {};
        const etapa: Etapa = { id, tipo: o.tipo, titulo: txt(o.titulo, 120) || o.tipo, coluna: Math.min(30, coluna), linha: 0, ...pos, ...(o.legenda ? { legenda: txt(o.legenda, 160) } : {}), ...(o.preco ? { preco: txt(o.preco, 40) } : {}), ...(o.url ? { url: txt(o.url, 500) } : {}) };
        novo = { ...nivel, etapas: [...nivel.etapas, etapa] };
        if (o.ligar_de) {
          if (!ids.has(o.ligar_de)) { erros.push(`#${i + 1}: ligar_de "${o.ligar_de}" não existe neste nível.`); return; }
          novo = { ...novo, setas: [...novo.setas, { id: `${o.ligar_de}__${id}`, de: o.ligar_de, para: id, tom: 'neutro' }] };
        }
        feitos.push({ op: o.op, id });
        break;
      }
      case 'atualizar_etapa': {
        if (!ids.has(o.id)) { erros.push(`#${i + 1}: etapa "${o.id}" não existe.`); return; }
        const patch: Objeto = {};
        for (const [k, v] of Object.entries(obj(o.campos))) {
          if (k in CAMPOS_EDITAVEIS) patch[k] = v === null ? null : txt(v, CAMPOS_EDITAVEIS[k]);
          else if (k === 'cor') patch.cor = typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : null;
          else if (k === 'tamanho') patch.tamanho = v === 'compacto' || v === 'grande' ? v : undefined;
          else { erros.push(`#${i + 1}: campo "${k}" não é editável.`); return; }
        }
        novo = { ...nivel, etapas: nivel.etapas.map((e) => (e.id === o.id ? { ...e, ...patch, ...(patch.preco !== undefined ? { exemplo: false } : {}) } : e)) };
        feitos.push({ op: o.op, id: o.id, campos: Object.keys(patch) });
        break;
      }
      case 'remover_etapa': {
        if (!ids.has(o.id)) { erros.push(`#${i + 1}: etapa "${o.id}" não existe.`); return; }
        const filhos = { ...(nivel.filhos || {}) };
        delete filhos[o.id];
        novo = { ...nivel, etapas: nivel.etapas.filter((e) => e.id !== o.id), setas: nivel.setas.filter((s) => s.de !== o.id && s.para !== o.id), filhos };
        feitos.push({ op: o.op, id: o.id });
        break;
      }
      case 'ligar': {
        if (!ids.has(o.de) || !ids.has(o.para)) { erros.push(`#${i + 1}: as duas pontas precisam existir neste nível.`); return; }
        if (o.de === o.para) { erros.push(`#${i + 1}: uma etapa não liga nela mesma.`); return; }
        if (nivel.setas.some((s) => s.de === o.de && s.para === o.para)) { erros.push(`#${i + 1}: a conexão ${o.de} → ${o.para} já existe.`); return; }
        const tom = (TONS as readonly string[]).includes(String(o.tom)) ? String(o.tom) : 'neutro';
        novo = { ...nivel, setas: [...nivel.setas, { id: `${o.de}__${o.para}`, de: o.de, para: o.para, tom, ...(o.rotulo ? { rotulo: txt(o.rotulo, 40) } : {}), ...(o.valor ? { valor: txt(o.valor, 40) } : {}) }] };
        feitos.push({ op: o.op, id: `${o.de}__${o.para}` });
        break;
      }
      case 'atualizar_seta':
      case 'desligar': {
        const s = nivel.setas.find((x) => (o.id ? x.id === o.id : x.de === o.de && x.para === o.para));
        if (!s) { erros.push(`#${i + 1}: conexão não encontrada.`); return; }
        if (o.op === 'desligar') novo = { ...nivel, setas: nivel.setas.filter((x) => x.id !== s.id) };
        else {
          const patch: Objeto = {};
          if (o.rotulo !== undefined) patch.rotulo = txt(o.rotulo, 40) || undefined;
          if (o.valor !== undefined) patch.valor = txt(o.valor, 40) || undefined;
          if (o.tom !== undefined) { if (!(TONS as readonly string[]).includes(String(o.tom))) { erros.push(`#${i + 1}: tom "${o.tom}" inválido.`); return; } patch.tom = o.tom; }
          novo = { ...nivel, setas: nivel.setas.map((x) => (x.id === s.id ? { ...x, ...patch } : x)) };
        }
        feitos.push({ op: o.op, id: s.id });
        break;
      }
      case 'aplicar_copy': {
        if (!ids.has(o.id)) { erros.push(`#${i + 1}: etapa "${o.id}" não existe.`); return; }
        const copy = copyValida(o.copy);
        if (!copy) { erros.push(`#${i + 1}: copy vazia.`); return; }
        novo = { ...nivel, etapas: nivel.etapas.map((e) => (e.id === o.id ? { ...e, copy } : e)) };
        feitos.push({ op: o.op, id: o.id, pecas: Object.keys(copy).filter((k) => k !== 'em' && k !== 'origem') });
        break;
      }
      default:
        erros.push(`#${i + 1}: operação desconhecida.`);
        return;
    }
    raiz = trocarNivel(raiz, caminho, novo);
  });
  return { mapa: { ...mapa, raiz }, feitos, erros };
}

// ------------------------------------------------------------------ leitura

export function resumoDoNivel(n: Nivel, completo: boolean, profundidade = 0): Objeto {
  return {
    id: n.id,
    titulo: n.titulo,
    etapas: n.etapas.map((e) => ({
      id: e.id, tipo: e.tipo, titulo: e.titulo,
      ...(e.legenda ? { legenda: e.legenda } : {}), ...(e.preco ? { preco: e.preco, exemplo: e.exemplo === true } : {}), ...(e.url ? { url: e.url } : {}),
      ...(e.copy ? { copy: completo ? e.copy : Object.keys(obj(e.copy)).filter((k) => k !== 'em' && k !== 'origem') } : {}),
      ...(completo ? { escolhas: e.escolhas, cor: e.cor, icone: e.icone, tamanho: e.tamanho, texto: e.texto } : {}),
      ...(n.filhos && n.filhos[e.id] ? { tem_canvas_interno: true } : {}),
    })),
    setas: n.setas.map((s) => ({ id: s.id, de: s.de, para: s.para, ...(s.rotulo ? { rotulo: s.rotulo } : {}), ...(s.valor ? { valor: s.valor } : {}), tom: s.tom || 'neutro' })),
    ...(n.grupos && n.grupos.length ? { grupos: n.grupos } : {}),
    ...(completo && profundidade < 3 && n.filhos ? { filhos: Object.fromEntries(Object.entries(n.filhos).map(([k, f]) => [k, resumoDoNivel(f, completo, profundidade + 1)])) } : {}),
  };
}

/** Contexto do funil para a copy (mesmo texto que a tela manda ao preencher-ia). */
export function contextoDoFunil(mapa: Mapa, e: Etapa, vizinhos: string[]): string {
  const o = obj(mapa.oferta);
  const dono = obj(mapa.dono);
  const linhas = [
    `Funil: ${mapa.nome}`,
    o.produto ? `Produto: ${o.produto}` : '',
    o.preco ? `Preço: ${o.preco}` : '',
    o.objetivo ? `Objetivo do funil: ${o.objetivo}` : '',
    lista(o.entregas).length ? `Entregas: ${lista(o.entregas).slice(0, 8).join('; ')}` : '',
    dono.tipo === 'cliente' ? `Dono do produto: ${dono.nome}` : dono.tipo === 'aceleriq' ? 'Dono do produto: Aceleriq' : '',
    `Etapa: ${e.tipo} — ${e.titulo}${e.legenda ? ` (${e.legenda})` : ''}`,
    e.preco ? `Preço nesta etapa: ${e.preco}` : '',
    vizinhos.length ? `Vai para: ${vizinhos.join(', ')}` : '',
  ];
  return linhas.filter(Boolean).join('\n').slice(0, 3500);
}

export const ROTULO_DA_PECA: Record<string, { rotulo: string; tipo: string; dica: string; maximo?: number }> = {
  headline: { rotulo: 'Headline', tipo: 'texto', dica: 'Uma frase forte para o topo da página ou do anúncio.', maximo: 110 },
  bullets: { rotulo: 'Bullets', tipo: 'lista', dica: '3 a 5 benefícios curtos e concretos (sem inventar números).', maximo: 5 },
  cta: { rotulo: 'CTA', tipo: 'texto', dica: 'Texto curto do botão.', maximo: 40 },
  anuncio: { rotulo: 'Texto do anúncio', tipo: 'texto_longo', dica: 'Texto principal do anúncio de Meta: gancho, promessa e chamada.', maximo: 600 },
  email: { rotulo: 'E-mail', tipo: 'texto_longo', dica: 'Assunto na primeira linha, depois o corpo curto.', maximo: 1500 },
  whatsapp: { rotulo: 'Mensagem de WhatsApp', tipo: 'texto_longo', dica: 'Mensagem curta, tom de conversa, com o próximo passo.', maximo: 500 },
};

/** Soma os eventos de venda (sem dado de comprador). */
export function somarVendas(eventos: Objeto[]): Objeto {
  let compras = 0, receita = 0, temValor = false, carrinhos = 0, pix = 0, boletos = 0, reembolsos = 0;
  for (const e of eventos) {
    const t = String(e.tipo);
    if (t === 'compra_aprovada' || t === 'assinatura_renovada') { compras++; if (e.valor !== null && e.valor !== undefined) { receita += Number(e.valor) || 0; temValor = true; } }
    else if (t === 'carrinho_abandonado') carrinhos++;
    else if (t === 'pix_gerado') pix++;
    else if (t === 'boleto_gerado') boletos++;
    else if (t === 'reembolso' || t === 'chargeback') reembolsos++;
  }
  return { compras, receita: temValor ? Math.round(receita * 100) / 100 : null, carrinhos, pix, boletos, reembolsos };
}
