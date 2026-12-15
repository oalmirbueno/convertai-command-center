/**
 * Prévia (15/12/2026, pedido do Almir): fila única por grupo do Intermediador.
 *
 * Contrato completo em docs/intermediador/FILA-UNICA-POR-GRUPO.md. Resumo:
 * 1) Lembrete automático de peça pendente de aprovação em D+1 e D+7 dias úteis, 09h–18h America/Sao_Paulo,
 *    uma linha curta, marcação nominal real e link oficial da peça; uma peça por vez por grupo; a pendência é
 *    revalidada logo antes de sair; idempotente mesmo com duas rodadas concorrentes (chave única por peça+marco).
 * 2) Pergunta igual ou parecida feita no grupo nos últimos 7 dias, ou já respondida no cérebro/dossiê do cliente,
 *    é barrada antes de entrar na fila.
 * 3) Uma fila por grupo, com entrada autenticada e idempotente para o Nexo (ACQ-11 e ACQ-03). Itens comuns do mesmo
 *    grupo saem juntos em um envio diário; lembretes de aprovação saem separados.
 * 4) Texto curto e natural (uma linha por lembrete; envio diário com no máximo MAXIMO_ITENS_NO_DIARIO itens).
 *
 * Travas: flag INTERMEDIADOR_FILA_UNICA desligada por padrão (sem flag nada roda); qualquer erro de leitura,
 * autorização, Jev ou banco segura o item (falha fechada, nada sai). Isolamento: todo item tem client_id e group_id
 * conferidos contra o grupo do cliente; quem enfileira precisa de acesso ao cliente. Nenhuma regra aqui toca
 * cobrança, preço ou contrato: pergunta com esses temas é recusada por perguntaProibida (intermediador-regras.ts).
 * Este arquivo não fala com rede nem com banco: tudo passa pela PortaDaFila (testes usam uma porta falsa).
 */

import { perguntaProibida } from './intermediador-regras.ts';

// ─── Flag ────────────────────────────────────────────────────────

export const FLAG_DA_FILA = 'INTERMEDIADOR_FILA_UNICA';
/** Só liga com o valor exato "on". Ausente, vazio, erro de leitura ou qualquer outro valor: desligada. */
export function filaLigada(ler: (k: string) => string | undefined = lerAmbiente): boolean {
  try { return ler(FLAG_DA_FILA) === 'on'; } catch { return false; }
}
function lerAmbiente(k: string): string | undefined {
  // deno-lint-ignore no-explicit-any
  const d = (globalThis as any).Deno;
  return d?.env?.get?.(k);
}

// ─── Constantes ─────────────────────────────────────────────────

export const FUSO = 'America/Sao_Paulo';
export const HORA_INICIO = 9;
export const HORA_FIM = 18; // exclusivo: 17:59 ainda sai, 18:00 não
export const MARCOS_UTEIS = [1, 7] as const;
export type Marco = typeof MARCOS_UTEIS[number];
export const JANELA_DE_REPETICAO_MS = 7 * 24 * 3_600_000;
export const CORTE_DE_SEMELHANCA = 0.6;
export const CORTE_DO_JEV_SEMELHANTE = 0.7;
export const MAXIMO_ITENS_NO_DIARIO = 3;
export const MAXIMO_CARACTERES_LEMBRETE = 160;
export const ORIGENS = ['nexo_acq_11', 'nexo_acq_03', 'agente', 'painel'] as const;
export type OrigemDaFila = typeof ORIGENS[number];
export type TipoDaFila = 'comum' | 'lembrete_aprovacao';
export type EstadoDaFila = 'na_fila' | 'reservado' | 'preparado' | 'enviado' | 'barrado' | 'segurado' | 'cancelado';

// ─── Tipos da porta ─────────────────────────────────────────────

export interface ItemDaFila {
  id: string;
  client_id: string;
  group_id: string;
  tipo: TipoDaFila;
  origem: OrigemDaFila;
  idempotency_key: string;
  texto: string;
  estado: EstadoDaFila;
  criado_em: string;
  peca_id?: string | null;
  marco?: Marco | null;
}

export interface PecaPendente {
  peca_id: string;
  client_id: string;
  group_id: string;
  titulo: string;
  /** Link oficial da peça no painel (nunca link de arquivo cru). */
  link_oficial: string;
  /** Quando a peça foi enviada para aprovação do cliente. */
  enviada_em: string;
  /** Pessoas reais do grupo a marcar (nome visível; número fica no servidor). */
  marcar: { nome: string; numero: string }[];
}

export interface PortaDaFila {
  agora(): number;
  /** O group_id oficial do cliente (null se o cliente não tem grupo). */
  grupoDoCliente(clientId: string): Promise<string | null>;
  /** Quem chama pode enfileirar para este cliente? Erro ou dúvida: false. */
  podeEnfileirar(ctx: unknown, clientId: string): Promise<boolean>;
  itemPorChave(chave: string): Promise<ItemDaFila | null>;
  /** Insere com chave única; se a chave já existe devolve o existente (sem duplicar). */
  inserirItem(i: Omit<ItemDaFila, 'id' | 'criado_em'>): Promise<{ item: ItemDaFila; novo: boolean }>;
  itensDoGrupo(groupId: string, estados: EstadoDaFila[]): Promise<ItemDaFila[]>;
  /** Troca de estado condicional (compare-and-set). Devolve null se outro processo mudou antes. */
  mudarEstado(id: string, para: EstadoDaFila, de: EstadoDaFila[], motivo?: string): Promise<ItemDaFila | null>;
  /** Perguntas que o assistente mandou no grupo desde `desde`. */
  perguntasRecentesNoGrupo(groupId: string, desde: string, ignorar?: string): Promise<string[]>;
  /** Fatos já sabidos do cliente (cérebro e dossiê), em frases curtas. */
  conhecimentoDoCliente(clientId: string): Promise<string[]>;
  /** Jev opcional: nota 0..1 de que a pergunta já está respondida ou repetida. Lança erro se falhar. */
  jevJaSabido?(pergunta: string, contexto: string[]): Promise<number>;
  pecasPendentes(): Promise<PecaPendente[]>;
  /** Releitura na hora de sair: a peça ainda está pendente de aprovação do cliente? */
  pecaAindaPendente(pecaId: string): Promise<boolean>;
  /** Cria o envio no outbox existente (intermediador_envios) e devolve o id. */
  criarEnvio(e: { client_id: string; group_id: string; tipo: 'lembrete_aprovacao' | 'diario'; texto: string; mencoes: string[]; itens: string[] }): Promise<string>;
  evento(tipo: string, dados: Record<string, unknown>): Promise<void>;
}

// ─── Dias úteis e horário ───────────────────────────────────────

function partesSP(ms: number) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', weekday: 'short', hour12: false,
  }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  const dia = ({ Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 } as Record<string, number>)[p.weekday];
  return { data: `${p.year}-${p.month}-${p.day}`, dia, hora: Number(p.hour) % 24 };
}

export const diaSP = (ms: number) => partesSP(ms).data;

export function diaUtil(data: string): boolean {
  const d = new Date(`${data}T12:00:00Z`).getUTCDay();
  if (!Number.isFinite(d) || d === 0 || d === 6) return false;
  if (['01-01','04-21','05-01','09-07','10-12','11-02','11-15','11-20','12-25'].includes(data.slice(5))) return false;
  // Sexta-feira da Paixão, dois dias antes da Páscoa (computus gregoriano).
  const ano = Number(data.slice(0,4)), a = ano%19, b = Math.floor(ano/100), c = ano%100;
  const h = (19*a+b-Math.floor(b/4)-Math.floor((b-Math.floor((b+8)/25)+1)/3)+15)%30;
  const l = (32+2*(b%4)+2*Math.floor(c/4)-h-c%4)%7;
  const n = h+l-7*Math.floor((a+11*h+22*l)/451)+114;
  return data !== new Date(Date.UTC(ano, Math.floor(n/31)-1, n%31-1)).toISOString().slice(0,10);
}

/** Soma n dias úteis (seg–sex) a uma data YYYY-MM-DD. Exclui feriados nacionais e Sexta-feira da Paixão. */
export function somarDiasUteis(data: string, n: number): string {
  const d = new Date(`${data}T12:00:00Z`);
  let falta = n;
  while (falta > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    if (diaUtil(d.toISOString().slice(0,10))) falta--;
  }
  return d.toISOString().slice(0, 10);
}

export function emJanelaDoLembrete(ms: number): boolean {
  const { hora } = partesSP(ms);
  return diaUtil(diaSP(ms)) && hora >= HORA_INICIO && hora < HORA_FIM;
}

/** O marco devido agora (o mais alto já alcançado), ou null fora da janela ou antes de D+1. */
export function marcoDevido(enviadaEm: string, agora: number): Marco | null {
  if (!emJanelaDoLembrete(agora)) return null;
  if (!Number.isFinite(Date.parse(enviadaEm))) return null;
  const base = diaSP(Date.parse(enviadaEm));
  const hoje = diaSP(agora);
  let devido: Marco | null = null;
  for (const m of MARCOS_UTEIS) if (hoje >= somarDiasUteis(base, m)) devido = m;
  return devido;
}

export const chaveDoLembrete = (pecaId: string, marco: Marco) => `lembrete:${pecaId}:d${marco}`;

// ─── Texto curto ────────────────────────────────────────────────

const limpar = (s: string) => String(s ?? '').replace(/\s*[—–]\s*/g, ', ').replace(/\s+/g, ' ').trim();

/** Uma linha curta e natural com marcação nominal real e o link oficial. Null se faltar algo (falha fechada). */
export function textoDoLembrete(p: Pick<PecaPendente, 'titulo' | 'link_oficial' | 'marcar'>, marco: Marco): string | null {
  const nomes = p.marcar.map((m) => limpar(m.nome).split(' ')[0]).filter(Boolean);
  if (!nomes.length || !linkOficial(p.link_oficial)) return null;
  const quem = nomes.length === 1 ? `@${nomes[0]}` : `${nomes.slice(0, -1).map((n) => `@${n}`).join(', ')} e @${nomes.at(-1)}`;
  if (nomes.length !== 1 || !/^[\p{L}\p{M}'-]+$/u.test(nomes[0]) || !/^\d{10,15}$/.test(p.marcar[0].numero)) return null;
  const frase = marco === 1
    ? `${quem}, consegue dar uma olhada nessa peça pra aprovar? ${p.link_oficial}`
    : `${quem}, essa peça ainda espera sua aprovação. Dá pra ver hoje? ${p.link_oficial}`;
  return frase.length <= MAXIMO_CARACTERES_LEMBRETE + p.link_oficial.length ? frase : null;
}

/** Só o domínio oficial do painel e https. */
export function linkOficial(u: string): boolean {
  try {
    const x = new URL(u);
    return x.origin === 'https://aceleriq.online' && !x.username && !x.password && !x.hash && x.pathname === '/aprovacoes' && /^\?peca=[a-zA-Z0-9-]+$/.test(x.search) && u === x.href;
  } catch { return false; }
}

/** Envio diário: junta os itens comuns do grupo em um texto curto. */
export function textoDoDiario(itens: string[]): string {
  const lista = itens.slice(0, MAXIMO_ITENS_NO_DIARIO).map(limpar);
  if (lista.length === 1) return lista[0];
  return `Pessoal, ${lista.length === 2 ? 'duas' : 'três'} coisas rápidas pra hoje\n` + lista.map((t, i) => `${i + 1}. ${t}`).join('\n');
}

// ─── Semelhança (determinística) ────────────────────────────────

const PARADAS = new Set(['a', 'o', 'as', 'os', 'de', 'da', 'do', 'das', 'dos', 'e', 'em', 'no', 'na', 'nos', 'nas', 'um', 'uma', 'pra', 'para', 'por', 'que', 'com', 'se', 'voce', 'voces', 'vc', 'ja', 'ai', 'me', 'te', 'isso', 'esse', 'essa', 'tem', 'qual', 'quais', 'como', 'quando', 'oi', 'ola', 'pessoal', 'bom', 'dia', 'tarde']);

export function palavras(s: string): Set<string> {
  return new Set(String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/).filter((w) => w.length > 1 && !PARADAS.has(w)).map((w) => w.replace(/(oes|aes|s)$/, '')));
}

export function semelhanca(a: string, b: string): number {
  const x = palavras(a), y = palavras(b);
  if (!x.size || !y.size) return 0;
  let comum = 0;
  for (const w of x) if (y.has(w)) comum++;
  return comum / Math.min(x.size, y.size);
}

// ─── 2) Barreira antes de enfileirar ────────────────────────────

export type Barreira = { ok: true } | { ok: false; motivo: 'repetida_7_dias' | 'ja_no_cerebro' | 'proibida' | 'jev_falhou'; detalhe?: string };

export async function barreira(porta: PortaDaFila, clientId: string, groupId: string, pergunta: string, ignorar?: string): Promise<Barreira> {
  const proibida = perguntaProibida(pergunta);
  if (/\b(preço|preco|contrato|cobrança|cobranca)s?\b/iu.test(pergunta)) return { ok: false, motivo: 'proibida' };
  if (proibida) return { ok: false, motivo: 'proibida', detalhe: proibida };
  const desde = new Date(porta.agora() - JANELA_DE_REPETICAO_MS).toISOString();
  const recentes = [
    ...(await porta.perguntasRecentesNoGrupo(groupId, desde, ignorar)),
    ...(await porta.itensDoGrupo(groupId, ['na_fila', 'reservado', 'preparado', 'enviado'])).filter((i) => i.tipo === 'comum' && !i.idempotency_key.startsWith('diario:') && i.criado_em >= desde).map((i) => i.texto),
  ];
  if (recentes.some((r) => semelhanca(r, pergunta) >= CORTE_DE_SEMELHANCA)) return { ok: false, motivo: 'repetida_7_dias' };
  const sabido = await porta.conhecimentoDoCliente(clientId);
  if (sabido.some((f) => semelhanca(f, pergunta) >= CORTE_DE_SEMELHANCA)) return { ok: false, motivo: 'ja_no_cerebro' };
  if (porta.jevJaSabido) {
    try {
      const nota = await porta.jevJaSabido(pergunta, [...recentes.slice(0, 16), ...sabido.slice(0,24)]);
      if (!(nota >= 0 && nota <= 1)) return { ok: false, motivo: 'jev_falhou' };
      if (nota >= CORTE_DO_JEV_SEMELHANTE) return { ok: false, motivo: 'repetida_7_dias', detalhe: `jev ${nota.toFixed(2)}` };
    } catch { return { ok: false, motivo: 'jev_falhou' }; }
  }
  return { ok: true };
}

// ─── 3) Entrada autenticada e idempotente (Nexo ACQ-11 / ACQ-03) ─

export interface PedidoDeEntrada { client_id: string; origem: OrigemDaFila; idempotency_key: string; texto: string }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function validarEntrada(x: unknown): PedidoDeEntrada | null {
  const o = (x ?? {}) as Record<string, unknown>;
  const chaves = Object.keys(o);
  if (chaves.some((k) => !['client_id', 'origem', 'idempotency_key', 'texto'].includes(k))) return null;
  if (typeof o.client_id !== 'string' || !UUID.test(o.client_id)) return null;
  if (typeof o.origem !== 'string' || !(ORIGENS as readonly string[]).includes(o.origem)) return null;
  if (typeof o.idempotency_key !== 'string' || !/^[\w:.-]{8,128}$/.test(o.idempotency_key)) return null;
  if (typeof o.texto !== 'string' || limpar(o.texto).length < 5 || limpar(o.texto).length > 180 || /@|[\u200B-\u200F\u202A-\u202E]/u.test(o.texto)) return null;
  return { client_id: o.client_id, origem: o.origem as OrigemDaFila, idempotency_key: o.idempotency_key, texto: limpar(o.texto) };
}

export type ResultadoDaEntrada =
  | { ok: true; item_id: string; repetido: boolean }
  | { ok: false; motivo: 'flag_desligada' | 'entrada_invalida' | 'sem_acesso' | 'sem_grupo' | 'falhou' | Exclude<Barreira, { ok: true }>['motivo'] };

export async function enfileirar(input: unknown, ctx: unknown, porta: PortaDaFila, ligada = filaLigada()): Promise<ResultadoDaEntrada> {
  if (!ligada) return { ok: false, motivo: 'flag_desligada' };
  const p = validarEntrada(input);
  if (!p) return { ok: false, motivo: 'entrada_invalida' };
  try {
    if (!(await porta.podeEnfileirar(ctx, p.client_id))) return { ok: false, motivo: 'sem_acesso' };
    const chave = `${p.origem}:${p.client_id}:${p.idempotency_key}`;
    const ja = await porta.itemPorChave(chave);
    if (ja) {
      if (ja.client_id !== p.client_id || ja.texto !== p.texto) return { ok: false, motivo: 'sem_acesso' };
      return { ok: true, item_id: ja.id, repetido: true };
    }
    const groupId = await porta.grupoDoCliente(p.client_id);
    if (!groupId) return { ok: false, motivo: 'sem_grupo' };
    const b = await barreira(porta, p.client_id, groupId, p.texto);
    if (!b.ok) {
      await porta.evento('fila_barrada', { client_id: p.client_id, origem: p.origem, motivo: b.motivo });
      return { ok: false, motivo: b.motivo };
    }
    const r = await porta.inserirItem({ client_id: p.client_id, group_id: groupId, tipo: 'comum', origem: p.origem, idempotency_key: chave, texto: p.texto, estado: 'na_fila' });
    return { ok: true, item_id: r.item.id, repetido: !r.novo };
  } catch {
    return { ok: false, motivo: 'falhou' };
  }
}

// ─── 1) e 3) Rodada da fila ─────────────────────────────────────

/** Lembretes de aprovação: um por vez por grupo, revalidando antes de sair. */
export async function rodadaDosLembretes(porta: PortaDaFila): Promise<string[]> {
  const feito: string[] = [];
  const agora = porta.agora();
  if (!emJanelaDoLembrete(agora)) return ['fora_do_horario'];
  const porGrupo = new Map<string, PecaPendente[]>();
  for (const p of await porta.pecasPendentes()) porGrupo.set(p.group_id, [...(porGrupo.get(p.group_id) ?? []), p]);
  for (const [groupId, pecas] of porGrupo) {
    try {
      // Só uma peça pendente de confirmação. O próximo lembrete espera a ponte e ao menos 15 minutos.
      const doGrupo = await porta.itensDoGrupo(groupId, ['reservado', 'preparado', 'enviado']);
      if (doGrupo.some((i) => i.tipo === 'lembrete_aprovacao' && (i.estado === 'preparado' || agora - Date.parse(i.criado_em) < 900_000))) { feito.push('grupo_em_intervalo'); continue; }
      const ordem = [...pecas].sort((a, b) => Date.parse(a.enviada_em) - Date.parse(b.enviada_em));
      for (const p of ordem) {
        const certo = await porta.grupoDoCliente(p.client_id);
        if (certo !== groupId) { feito.push('grupo_nao_confere'); continue; }
        const marco = marcoDevido(p.enviada_em, agora);
        if (!marco) continue;
        const chave = chaveDoLembrete(p.peca_id, marco);
        if (await porta.itemPorChave(chave)) continue; // este marco já saiu (ou está saindo)
        const texto = textoDoLembrete(p, marco);
        if (!texto) { feito.push('lembrete_sem_texto'); continue; }
        // Reserva pela chave única: duas rodadas ao mesmo tempo, só uma ganha.
        const { item, novo } = await porta.inserirItem({ client_id: p.client_id, group_id: groupId, tipo: 'lembrete_aprovacao', origem: 'painel', idempotency_key: chave, texto, estado: 'reservado', peca_id: p.peca_id, marco });
        if (!novo) { feito.push('lembrete_concorrente'); break; }
        // Revalida a pendência logo antes de sair.
        if (!(await porta.pecaAindaPendente(p.peca_id))) {
          await porta.mudarEstado(item.id, 'cancelado', ['reservado'], 'peca_ja_aprovada');
          feito.push('peca_ja_resolvida');
          continue;
        }
        // Apenas uma confirmação da ponte marca enviado. A RPC prepara envio e itens juntos.
        await porta.criarEnvio({ client_id: p.client_id, group_id: groupId, tipo: 'lembrete_aprovacao', texto, mencoes: p.marcar.map((m) => m.numero), itens: [item.id] });
        feito.push(`lembrete_d${marco}`);
        break; // uma peça por vez
      }
    } catch {
      feito.push('lembrete_segurado'); // falha fechada: nada sai deste grupo nesta rodada
    }
  }
  return feito;
}

/** Envio diário: itens comuns de cada grupo saem juntos, uma vez por dia, na janela 9–18. */
export async function rodadaDoDiario(porta: PortaDaFila, grupos: string[]): Promise<string[]> {
  const feito: string[] = [];
  const agora = porta.agora();
  if (!emJanelaDoLembrete(agora)) return ['fora_do_horario'];
  const hoje = diaSP(agora);
  for (const groupId of grupos) {
    try {
      // Um diário por grupo por dia: garantido pela chave única `diario:<grupo>:<dia>` abaixo.
      const fila = (await porta.itensDoGrupo(groupId, ['na_fila'])).filter((i) => i.tipo === 'comum').sort((a, b) => a.criado_em.localeCompare(b.criado_em));
      if (!fila.length) continue;
      const chaveDoDia = `diario:${groupId}:${hoje}`;
      const { item: marca, novo } = await porta.inserirItem({ client_id: fila[0].client_id, group_id: groupId, tipo: 'comum', origem: 'painel', idempotency_key: chaveDoDia, texto: '(envio diário)', estado: 'reservado' });
      if (!novo) { feito.push('diario_ja_saiu'); continue; }
      const escolhidos: ItemDaFila[] = [];
      for (const i of fila.slice(0, MAXIMO_ITENS_NO_DIARIO)) {
        if (i.client_id !== marca.client_id || i.group_id !== groupId) continue; // isolamento
        if (escolhidos.some(x => semelhanca(x.texto, i.texto) >= CORTE_DE_SEMELHANCA)) {
          await porta.mudarEstado(i.id, 'barrado', ['na_fila'], 'repetida_no_diario');
          continue;
        }
        if (escolhidos.length && textoDoDiario([...escolhidos.map(x => x.texto), i.texto]).length > 320) break;
        const r = await porta.mudarEstado(i.id, 'reservado', ['na_fila']);
        if (r) escolhidos.push(r);
      }
      if (!escolhidos.length) { await porta.mudarEstado(marca.id, 'cancelado', ['reservado'], 'nada_a_enviar'); continue; }
      const texto = textoDoDiario(escolhidos.map((i) => i.texto));
      await porta.criarEnvio({ client_id: marca.client_id, group_id: groupId, tipo: 'diario', texto, mencoes: [], itens: escolhidos.map((i) => i.id) });

      feito.push(`diario_${escolhidos.length}`);
    } catch {
      feito.push('diario_segurado');
    }
  }
  return feito;
}

/** Ponto de entrada da rodada real: não faz nada com a flag desligada. */
export async function rodadaDaFila(porta: PortaDaFila | null, grupos: string[], ligada = filaLigada()): Promise<string[]> {
  if (!ligada) return [];
  if (!porta) return ['fila_sem_porta'];
  return [...await rodadaDosLembretes(porta), ...await rodadaDoDiario(porta, grupos)];
}
