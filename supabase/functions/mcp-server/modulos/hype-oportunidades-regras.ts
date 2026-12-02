/**
 * Hype do Mês: oportunidades registradas (MCP 2.51.0, 02/12/2026). Regras puras, sem banco e sem rede.
 *
 * Pedido do Radar: registrar no Hype do Mês uma oportunidade que ele achou, visível na tela
 * (Mês > Radar do nicho > Da semana) e na leitura do MCP (aceleriq_mesa_hype).
 *
 * As oportunidades moram à parte da leitura gerada: mesa_hypes tem uma linha por cliente e semana e o
 * gerador (agente-calendario, buscar_hypes) sobrescreve essa linha inteira. Aqui é só acréscimo, na tabela
 * mesa_hype_oportunidades (docs/mesa/HYPE-OPORTUNIDADES-proposta.sql), e nada do que o gerador grava muda.
 *
 * Semana: sempre a SEGUNDA-FEIRA (segunda a domingo, fuso America/Sao_Paulo), como mesa_hypes.semana.
 * Datas: AAAA-MM-DD, a mesma gramática das outras ferramentas (DATA em painel-inteiro.ts).
 *
 * Este arquivo não importa nada: o MCP (Deno), a tela (Vite) e os testes (deno test e vitest) leem o mesmo.
 * A função do banco repete as mesmas regras e é quem decide; aqui o erro só chega antes e mais claro.
 */

/** Para quem vai a sugestão. Slug em minúsculas, como internal_operators.slug. Só rótulo: nada é enviado. */
export const DESTINOS_DA_OPORTUNIDADE = ['orion', 'vega', 'corte', 'gancho', 'trafe', 'prisma'] as const;
export type DestinoDaOportunidade = (typeof DESTINOS_DA_OPORTUNIDADE)[number];

export const ROTULO_DO_DESTINO: Record<DestinoDaOportunidade, string> = {
  orion: 'Orion',
  vega: 'Vega',
  corte: 'Corte',
  gancho: 'Gancho',
  trafe: 'Trafe',
  prisma: 'Prisma',
};

/** Os mesmos tipos dos itens da leitura gerada: hype (datas, notícias, eventos) ou nicho (o que viraliza no nicho). */
export const TIPOS_DA_OPORTUNIDADE = ['hype', 'nicho'] as const;
export type TipoDaOportunidade = (typeof TIPOS_DA_OPORTUNIDADE)[number];

export const LIMITES_DA_OPORTUNIDADE = {
  titulo: { min: 3, max: 160 },
  gancho: { min: 3, max: 300 },
  fonte: { min: 12, max: 1000 },
  nota: { min: 0, max: 10 },
  /** Até onde a semana pode ir à frente de hoje (um ano e uma semana). */
  diasDaSemanaAFrente: 371,
} as const;

export const DIA_INICIAL_DA_SEMANA = 'segunda-feira (semana de segunda a domingo, fuso America/Sao_Paulo)';

export interface OportunidadeDoHype {
  id: string;
  client_id: string;
  semana: string;
  titulo: string;
  tipo: TipoDaOportunidade;
  nota: number | null;
  fonte: string;
  data_fonte: string;
  validade: string;
  destino: DestinoDaOportunidade;
  gancho: string;
  criado_por?: string | null;
  criado_em: string;
}

// ─── Datas ──────────────────────────────────────────────────────

const FORMATO_DA_DATA = /^\d{4}-\d{2}-\d{2}$/;

/** AAAA-MM-DD que existe no calendário (2026-02-30 não passa). */
export function ehDataReal(v: unknown): v is string {
  if (typeof v !== 'string' || !FORMATO_DA_DATA.test(v)) return false;
  const d = new Date(`${v}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

export function somarDiasNaData(data: string, dias: number): string {
  const d = new Date(`${data}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

/** Segunda-feira da semana da data (domingo pertence à semana que começou seis dias antes). */
export function segundaDaSemanaDe(data: string): string {
  const dia = new Date(`${data}T12:00:00Z`).getUTCDay();
  return somarDiasNaData(data, dia === 0 ? -6 : 1 - dia);
}

export function ehSegundaFeira(data: string): boolean {
  return ehDataReal(data) && new Date(`${data}T12:00:00Z`).getUTCDay() === 1;
}

/** Hoje em São Paulo (AAAA-MM-DD). */
export function hojeEmSaoPaulo(agora: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(agora);
}

// ─── Texto e fonte ──────────────────────────────────────────────

/** Um espaço só entre palavras e nada sobrando nas pontas (a mesma regra da função do banco). */
export function textoLimpo(v: unknown): string {
  return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '';
}

export type FonteConferida = { ok: true; url: string } | { ok: false; motivo: string };

/**
 * A fonte precisa ser uma URL https pública, sem usuário e senha. Sai normalizada (protocolo e host em
 * minúsculas, sem o #trecho), para a mesma página não virar duas oportunidades.
 */
export function conferirFonte(v: unknown): FonteConferida {
  const bruto = typeof v === 'string' ? v.trim() : '';
  if (!bruto) return { ok: false, motivo: 'fonte: informe a URL da fonte (https).' };
  let url: URL;
  try {
    url = new URL(bruto);
  } catch (_e) {
    return { ok: false, motivo: 'fonte: não é uma URL válida.' };
  }
  if (url.protocol !== 'https:') return { ok: false, motivo: 'fonte: só URL https (http e outros protocolos não entram).' };
  if (url.username || url.password) return { ok: false, motivo: 'fonte: URL com usuário ou senha não entra.' };
  if (!url.hostname || url.hostname.indexOf('.') < 0) return { ok: false, motivo: 'fonte: o endereço precisa ser de um site público (com domínio).' };
  url.hash = '';
  const final = url.href;
  if (final.length < LIMITES_DA_OPORTUNIDADE.fonte.min || final.length > LIMITES_DA_OPORTUNIDADE.fonte.max) {
    return { ok: false, motivo: `fonte: a URL precisa ter até ${LIMITES_DA_OPORTUNIDADE.fonte.max} caracteres.` };
  }
  if (!/^https:\/\/[!-~]+$/.test(final)) return { ok: false, motivo: 'fonte: a URL tem caractere que não pode (espaço ou controle).' };
  return { ok: true, url: final };
}

// ─── Entrada do registro ────────────────────────────────────────

export interface EntradaDaOportunidade {
  semana: string;
  titulo: string;
  tipo: string;
  nota?: number | null;
  fonte: string;
  data_fonte: string;
  validade: string;
  destino: string;
  gancho: string;
}

export interface OportunidadeConferida {
  semana: string;
  titulo: string;
  tipo: TipoDaOportunidade;
  nota: number | null;
  fonte: string;
  data_fonte: string;
  validade: string;
  destino: DestinoDaOportunidade;
  gancho: string;
}

export type ConferenciaDaOportunidade =
  | { ok: true; valor: OportunidadeConferida }
  | { ok: false; problemas: string[] };

/**
 * Confere e normaliza a entrada. Devolve TODOS os problemas de uma vez (o agente conserta numa volta só).
 *
 * "Já venceu" (validade antes de hoje) fica com o banco, de propósito: repetir um registro antigo tem de
 * devolver a oportunidade que já existe, e só o banco sabe se ela existe.
 */
export function conferirOportunidade(entrada: EntradaDaOportunidade, hoje: string = hojeEmSaoPaulo()): ConferenciaDaOportunidade {
  const problemas: string[] = [];
  const L = LIMITES_DA_OPORTUNIDADE;

  const titulo = textoLimpo(entrada.titulo);
  if (titulo.length < L.titulo.min || titulo.length > L.titulo.max) problemas.push(`titulo: de ${L.titulo.min} a ${L.titulo.max} caracteres.`);

  const gancho = textoLimpo(entrada.gancho);
  if (gancho.length < L.gancho.min || gancho.length > L.gancho.max) problemas.push(`gancho: de ${L.gancho.min} a ${L.gancho.max} caracteres.`);

  const tipo = textoLimpo(entrada.tipo).toLowerCase();
  if (!(TIPOS_DA_OPORTUNIDADE as readonly string[]).includes(tipo)) problemas.push('tipo: use hype ou nicho.');

  const destino = textoLimpo(entrada.destino).toLowerCase();
  if (!(DESTINOS_DA_OPORTUNIDADE as readonly string[]).includes(destino)) {
    problemas.push(`destino: use um de ${DESTINOS_DA_OPORTUNIDADE.map((d) => ROTULO_DO_DESTINO[d]).join(', ')}.`);
  }

  let nota: number | null = null;
  if (entrada.nota !== undefined && entrada.nota !== null) {
    const n = Number(entrada.nota);
    if (!Number.isFinite(n) || n < L.nota.min || n > L.nota.max) problemas.push('nota: número de 0 a 10 (quanto serve a este cliente), ou deixe sem.');
    else nota = Math.round(n * 10) / 10;
  }

  const fonte = conferirFonte(entrada.fonte);
  if (fonte.ok === false) problemas.push(fonte.motivo);

  const semanaOk = ehDataReal(entrada.semana);
  if (!semanaOk) problemas.push('semana: data no formato AAAA-MM-DD.');
  else if (!ehSegundaFeira(entrada.semana)) {
    problemas.push(`semana: é a segunda-feira da semana (segunda a domingo em São Paulo). ${entrada.semana} cai na semana de ${segundaDaSemanaDe(entrada.semana)}.`);
  } else if (entrada.semana > somarDiasNaData(hoje, L.diasDaSemanaAFrente)) {
    problemas.push('semana: longe demais (no máximo um ano à frente).');
  }

  const dataFonteOk = ehDataReal(entrada.data_fonte);
  if (!dataFonteOk) problemas.push('data_fonte: data no formato AAAA-MM-DD.');
  // Um dia de folga: a fonte pode ter saído "amanhã" em outro fuso.
  else if (entrada.data_fonte > somarDiasNaData(hoje, 1)) problemas.push('data_fonte: não pode estar no futuro.');

  const validadeOk = ehDataReal(entrada.validade);
  if (!validadeOk) problemas.push('validade: data no formato AAAA-MM-DD (o último dia em que a oportunidade ainda vale).');
  else {
    if (dataFonteOk && entrada.validade < entrada.data_fonte) problemas.push('validade: não pode ser antes da data da fonte.');
    if (semanaOk && entrada.validade < entrada.semana) problemas.push('validade: não pode ser antes da semana.');
  }

  if (problemas.length || fonte.ok === false) return { ok: false, problemas };
  return {
    ok: true,
    valor: {
      semana: entrada.semana,
      titulo,
      tipo: tipo as TipoDaOportunidade,
      nota,
      fonte: fonte.url,
      data_fonte: entrada.data_fonte,
      validade: entrada.validade,
      destino: destino as DestinoDaOportunidade,
      gancho,
    },
  };
}

/** Campos do pedido que diferem da oportunidade que já existia (ela não muda: o agente fica sabendo o que não entrou). */
export function camposDiferentes(pedido: OportunidadeConferida, existente: Partial<OportunidadeDoHype>): string[] {
  const iguais = (a: unknown, b: unknown) => (a === null || a === undefined ? b === null || b === undefined : String(a) === String(b));
  const nota = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  const diferentes: string[] = [];
  for (const campo of ['semana', 'tipo', 'data_fonte', 'validade', 'destino', 'gancho'] as const) {
    if (!iguais(pedido[campo], existente[campo])) diferentes.push(campo);
  }
  if (nota(pedido.nota) !== nota(existente.nota)) diferentes.push('nota');
  return diferentes;
}

// ─── Leitura ────────────────────────────────────────────────────

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** Uma linha do banco vira uma oportunidade tipada; linha sem id, semana ou título é ignorada (null). */
export function lerOportunidade(linha: unknown): OportunidadeDoHype | null {
  const o = obj(linha);
  const id = typeof o.id === 'string' ? o.id : '';
  const semana = typeof o.semana === 'string' ? o.semana.slice(0, 10) : '';
  const titulo = textoLimpo(o.titulo);
  if (!id || !ehDataReal(semana) || !titulo) return null;
  const tipo = o.tipo === 'nicho' ? 'nicho' : 'hype';
  const destino = String(o.destino ?? '').toLowerCase();
  const n = o.nota === null || o.nota === undefined || o.nota === '' ? null : Number(o.nota);
  return {
    id,
    client_id: String(o.client_id ?? ''),
    semana,
    titulo,
    tipo,
    nota: n !== null && Number.isFinite(n) ? n : null,
    fonte: String(o.fonte ?? ''),
    data_fonte: String(o.data_fonte ?? '').slice(0, 10),
    validade: String(o.validade ?? '').slice(0, 10),
    destino: ((DESTINOS_DA_OPORTUNIDADE as readonly string[]).includes(destino) ? destino : 'orion') as DestinoDaOportunidade,
    gancho: textoLimpo(o.gancho),
    criado_por: typeof o.criado_por === 'string' ? o.criado_por : null,
    criado_em: String(o.criado_em ?? ''),
  };
}

/** A validade já passou? (vale até o fim do dia da validade, em São Paulo). */
export function oportunidadeVencida(o: { validade: string }, hoje: string = hojeEmSaoPaulo()): boolean {
  return ehDataReal(o.validade) && o.validade < hoje;
}

/** Agrupa por semana, cada grupo na ordem: a que vale primeiro, depois a nota (maior antes), depois a mais nova. */
export function oportunidadesPorSemana(lista: OportunidadeDoHype[], hoje: string = hojeEmSaoPaulo()): Map<string, OportunidadeDoHype[]> {
  const mapa = new Map<string, OportunidadeDoHype[]>();
  for (const o of lista) {
    const grupo = mapa.get(o.semana);
    if (grupo) grupo.push(o);
    else mapa.set(o.semana, [o]);
  }
  const peso = (o: OportunidadeDoHype) => (oportunidadeVencida(o, hoje) ? 1 : 0);
  const nota = (o: OportunidadeDoHype) => (typeof o.nota === 'number' ? o.nota : -1);
  for (const grupo of mapa.values()) {
    grupo.sort((a, b) => peso(a) - peso(b) || nota(b) - nota(a) || (a.criado_em < b.criado_em ? 1 : a.criado_em > b.criado_em ? -1 : 0));
  }
  return mapa;
}
