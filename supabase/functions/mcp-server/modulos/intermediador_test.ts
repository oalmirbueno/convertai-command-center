import { assert, assertEquals, assertRejects } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { PARTE } from './intermediador-escrita.ts';
import { fotoPermitida } from './intermediador-completo.ts';
import type { AuthContext } from '../../_shared/mcp-auth.ts';
import type { ResultadoJev } from '../../_shared/jev.ts';
import {
  type Assunto,
  type Envio,
  type Ouvida,
  intermediadorCancelar,
  intermediadorEnvioFeito,
  intermediadorEscritaFeita,
  intermediadorEstado,
  intermediadorPedir,
  intermediadorResponder,
  intermediadorRodada,
  conversaDoAssunto,
  type Mencao,
  type MsgGrupo,
  type MsgMencao,
  type PortaDoIntermediador,
} from './intermediador.ts';

const CLIENTE = '11111111-1111-4111-8111-111111111111';
const SEM_GRUPO = '22222222-2222-4222-8222-222222222222';
const GRUPO = '120363000000000001@g.us';
const MARCADA = '554799990000';
const OUTRA = '554788880000';
// Quarta 25/11/2026, 10h em São Paulo.
const QUARTA_10H = Date.parse('2026-11-25T13:00:00Z');

const ctx = (scopes = ['aceleriq:read', 'aceleriq:write']) => ({ keyId: 'k1', keyName: 'chave', scopes, origin: null, dataScope: { unrestricted: true, clientIds: [], principalUserId: 'p1', source: 'api_key' }, resultRefHolder: {} } as unknown as AuthContext);

type Jev = (state: unknown) => Partial<{ relacao: string; itens: number[]; humano: number; quem_e: number; encerra: number; alcada: number }>;

function memoria(opcoes: { slug?: string; grau?: string; jev?: Jev } = {}) {
  let agora = QUARTA_10H;
  let seq = 0;
  const id = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`;
  const assuntos: Assunto[] = [];
  const envios: Envio[] = [];
  const eventos: { assunto_id: string | null; tipo: string; dados: Record<string, unknown>; em: string }[] = [];
  const escritas: string[] = [];
  const preChecagens: unknown[] = [];
  let preJev: Jev = () => ({});
  const reserva: { id: string; sistema: string; usuario: string; texto: string | null }[] = [];
  let reservaLigada = false;
  const mencoesNaFila: MsgMencao[] = [];
  const mencoes: (Mencao & Record<string, unknown>)[] = [];
  const cerebro: Record<string, unknown>[] = [];
  const salas: { sala: string; texto: string }[] = [];
  const jevMencao: unknown[] = [];
  let intencaoDaVez: { intencao: string; humano?: number; alcada?: number } = { intencao: 'nada' };
  let notaDosFatos = 0.9;
  const textosConferidos: unknown[] = [];
  let memoriaDoCliente: string[] = [];
  let mesmoAssunto: (state: unknown) => { choice: string; confidence: number } = () => ({ choice: 'nenhum', confidence: 0.9 });
  let ehResultado = 0.1;
  let pecaDaAgencia = 0.05;
  let notaDoResultado = 0.9;
  const jevSemana: unknown[] = [];
  const fotos: { id: string; nome: string; descricao: string | null; criada_em: string }[] = [];
  const pesquisas: string[] = [];
  let achado: { texto: string; fontes: { url: string }[] } | null = null;
  let pedidoDaVez = { pedido: 'conversa', confianca: 0.9, para_ele: 0.95 };
  let fotoDaVez = { choice: 'nenhuma', confidence: 0.9 };
  let notasDaPesquisa = { responde: 0.95, promete: 0.05, natural: 0.8 };
  let escritor: (usuario: string) => string | null = (u) => (u.includes('Tarefa: Escreva as mensagens que abrem') ? 'Oi @{pessoa}, tudo certo? Vocês vão atender dia 24?\n///\nE até que horas?'
    : u.includes('Feche agradecendo') ? 'Perfeito, valeu! Anotado aqui.' : u.includes('pergunte só o ponto que faltou') ? '@{pessoa} show, e até que horas fica?'
    : u.includes('lembrete') ? '@{pessoa} conseguiu ver aquela do horário?' : 'Boa, o Almir te responde por aqui.');
  let conferencia: (q: Record<string, unknown>) => Record<string, number> = () => ({});
  const devolvidas: { para: string; texto: string; estado: string }[] = [];
  const consultas: { assunto_id: string; para: string; texto: string }[] = [];
  const mensagens: MsgGrupo[] = [];
  const jevChamadas: unknown[] = [];
  let jev: Jev = opcoes.jev ?? (() => ({ relacao: 'responde', itens: [0.9, 0.9], humano: 0.05, quem_e: 0.02 }));
  const abertos = ['perguntando', 'esperando', 'lembrado'];

  const porta: PortaDoIntermediador = {
    agora: () => agora,
    quemChama: async () => ({ slug: opcoes.slug ?? 'fred', grau: opcoes.grau ?? 'coordenador' }),
    operadorExiste: async (s) => ['fred', 'jori', 'dono', 'default'].includes(s),
    grupoDoCliente: async (c) => (c === CLIENTE ? { group_id: GRUPO, rotulo: 'Verzelo - MKT - Aceleriq' } : null),
    pessoasDoGrupo: async (c) => (c === CLIENTE ? [{ numero: MARCADA, nome: 'Carla Souza', mensagens: 30 }, { numero: OUTRA, nome: 'Rui', mensagens: 4 }] : []),
    mensagens: async (g, desde) => mensagens.filter((m) => g === GRUPO && m.received_at > desde).sort((a, b) => a.received_at.localeCompare(b.received_at)),
    assunto: async (i) => structuredClone(assuntos.find((a) => a.id === i) ?? null),
    assuntoPorChave: async (k) => structuredClone(assuntos.find((a) => a.idempotency_key === k) ?? null),
    assuntos: async (f) => structuredClone(assuntos.filter((a) => (!f.estados || f.estados.includes(a.estado)) && (!f.client_id || a.client_id === f.client_id) && (!f.de || a.pedido_por === f.de || a.responder_para === f.de) && (!f.desde || a.criado_em >= f.desde))),
    memoriaDoCliente: async () => [...memoriaDoCliente],
    criarAssunto: async (n) => {
      const a: Assunto = { ...n, id: id(), estado: 'na_fila', pergunta_msg_id: null, perguntado_em: null, vence_em: null, lido_ate: null, envios_ao_cliente: 0, perguntou_de_volta: false, itens: {}, ouvidas: [], resposta: null, motivo: null, devolvido_em: null, fechado_em: null, criado_em: new Date(agora).toISOString() };
      assuntos.push(a);
      return structuredClone(a);
    },
    atualizarAssunto: async (i, patch, se) => {
      const a = assuntos.find((x) => x.id === i);
      if (!a || (se && !se.includes(a.estado))) return null;
      const novo = { ...a, ...patch };
      if (abertos.includes(novo.estado) && assuntos.some((x) => x.id !== i && x.group_id === novo.group_id && abertos.includes(x.estado))) return null;
      Object.assign(a, patch);
      return structuredClone(a);
    },
    envios: async (f) => structuredClone(envios.filter((e) => (!f.assunto_id || e.assunto_id === f.assunto_id) && (!f.estado || e.estado === f.estado))),
    envio: async (i) => structuredClone(envios.find((e) => e.id === i) ?? null),
    criarEnvio: async (e) => {
      // Como o índice do banco (2.55.0): um envio de cada tipo por assunto, menos a continuação.
      if (e.tipo !== 'continuacao' && envios.some((x) => x.assunto_id === e.assunto_id && x.tipo === e.tipo)) return null;
      const n: Envio = { ...e, id: id(), estado: 'pendente', message_id: null, criado_em: new Date(agora).toISOString(), feito_em: null };
      envios.push(n);
      return structuredClone(n);
    },
    atualizarEnvio: async (i, patch, se) => {
      const e = envios.find((x) => x.id === i);
      if (!e || (se && e.estado !== se)) return null;
      Object.assign(e, patch);
      return structuredClone(e);
    },
    ultimoEnvioNoGrupo: async (g) => {
      const ids = new Set(assuntos.filter((a) => a.group_id === g).map((a) => a.id));
      const l = envios.filter((e) => ids.has(e.assunto_id ?? "") && e.destino === 'grupo' && e.estado !== 'cancelado' && e.estado !== 'previa').map((e) => e.criado_em).sort();
      return l.length ? l[l.length - 1] : null;
    },
    evento: async (a, tipo, dados = {}) => { eventos.push({ assunto_id: a, tipo, dados, em: new Date(agora).toISOString() }); },
    devolver: async (a, texto) => { devolvidas.push({ para: a.responder_para, texto, estado: a.estado }); return id(); },
    consultarAgente: async (a, para, texto) => { consultas.push({ assunto_id: a.id, para, texto }); return id(); },
    mencoesNovas: async () => mencoesNaFila.filter((x) => !mencoes.some((y) => y.provider_message_id === x.id && y.estado !== 'nova')),
    ultimoEventoGeral: async (tipo) => eventos.filter((e) => e.tipo === tipo).map((e) => e.em).sort().pop() ?? null,
    escritorFalhouDesde: async (desde) => eventos.some((e) => e.tipo === 'texto_segurado' && e.em >= desde && String(e.dados.motivo).includes('escritor')),
    registrarMencao: async (r) => {
      const ja = mencoes.find((y) => y.provider_message_id === r.provider_message_id);
      if (ja) return ja.estado === 'nova' ? structuredClone(ja) : null;
      const n = { ...r, id: id() } as Mencao & Record<string, unknown>;
      mencoes.push(n);
      return structuredClone(n);
    },
    chamadasTratadas: async (ids) => new Set(mencoes.filter((x) => ids.includes(x.provider_message_id) && x.estado !== 'antiga').map((x) => x.provider_message_id)),
    fotosDoCliente: async () => fotos,
    linkDaFoto: async (id) => (fotos.some((f) => f.id === id) ? { url: 'https://x.supabase.co/f', mime: 'image/jpeg', bytes: 1000 } : null),
    pesquisar: async (_c, u) => { pesquisas.push(u); return achado; },
    atualizarMencao: async (i, patch) => { Object.assign(mencoes.find((x) => x.id === i)!, patch); },
    registrarNoCerebro: async (f) => { cerebro.push(f); return { id: id(), acao: 'gravado' }; },
    avisarSala: async (sala, texto) => { salas.push({ sala, texto }); return id(); },
    contextoDoCliente: async () => ({ nome: 'Verzelo Jardins', dossie: 'Verzelo presta serviço de jardinagem e poda em Curitiba.' }),
    escrever: async (p) => {
      escritas.push(p.usuario);
      const pronta = reserva.find((x) => x.usuario === p.usuario);
      if (pronta?.texto) return pronta.texto;
      const t = escritor(p.usuario);
      if (t !== null || !reservaLigada) return t;
      if (!pronta) reserva.push({ id: id(), sistema: p.sistema, usuario: p.usuario, texto: null });
      return { pendente: true as const };
    },
    escritasPendentes: async () => reserva.filter((x) => !x.texto).map(({ id, sistema, usuario }) => ({ id, sistema, usuario })),
    concluirEscrita: async (i, r) => { const x = reserva.find((y) => y.id === i); if (!x || x.texto) return false; x.texto = r.texto ?? null; return true; },
    ultimoEvento: async (a, tipo) => eventos.filter((e) => e.assunto_id === a && e.tipo === tipo).map((e) => e.em).sort().pop() ?? null,
    jev: async (state, questions): Promise<ResultadoJev> => {
      if ('pedido' in questions) return { answers: { pedido: { choice: pedidoDaVez.pedido, confidence: pedidoDaVez.confianca }, para_ele: { noul: pedidoDaVez.para_ele } }, usage: null, modelo: 'jev-teste' };
      if ('foto' in questions) return { answers: { foto: fotoDaVez }, usage: null, modelo: 'jev-teste' };
      if ('responde' in questions) return { answers: Object.fromEntries(Object.entries(notasDaPesquisa).map(([k, v]) => [k, { noul: v }])), usage: null, modelo: 'jev-teste' };
      if ('mesmo' in questions) {
        jevSemana.push(state);
        return { answers: { mesmo: mesmoAssunto(state) }, usage: null, modelo: 'jev-teste' };
      }
      if ('peca_da_agencia' in questions) return { answers: { peca_da_agencia: { noul: pecaDaAgencia } }, usage: null, modelo: 'jev-teste' };
      if ('e_resultado' in questions) return { answers: { e_resultado: { noul: ehResultado } }, usage: null, modelo: 'jev-teste' };
      if ('resumo' in questions) {
        const answers: ResultadoJev['answers'] = {};
        for (const k of Object.keys(questions)) answers[k] = { noul: notaDoResultado };
        return { answers, usage: null, modelo: 'jev-teste' };
      }
      if ('intencao' in questions) {
        jevMencao.push(state);
        return { answers: { intencao: { choice: intencaoDaVez.intencao, confidence: 0.9 }, humano: { noul: intencaoDaVez.humano ?? 0.05 }, alcada: { noul: intencaoDaVez.alcada ?? 0.9 } }, usage: null, modelo: 'jev-teste' };
      }
      if ('fato_0' in questions) {
        const answers: ResultadoJev['answers'] = {};
        for (const k of Object.keys(questions)) answers[k] = { noul: notaDosFatos };
        return { answers, usage: null, modelo: 'jev-teste' };
      }
      if ('promete' in questions) {
        textosConferidos.push(state);
        const n = conferencia(questions);
        const answers: ResultadoJev['answers'] = {};
        for (const k of Object.keys(questions)) answers[k] = { noul: n[k] ?? (k === 'promete' ? 0.05 : 0.9) };
        return { answers, usage: null, modelo: 'jev-teste' };
      }
      // Conferência antes de perguntar (sem mensagens do cliente no assunto): por padrão nada respondido ainda.
      if (Array.isArray((state as { mensagens_do_cliente?: unknown[] }).mensagens_do_cliente) && (state as { mensagens_do_cliente: unknown[] }).mensagens_do_cliente.length === 0) {
        preChecagens.push(state);
        const r0 = { relacao: 'outro_assunto', itens: [], humano: 0, quem_e: 0, ...preJev(state) };
        const answers0: ResultadoJev['answers'] = { relacao: { choice: r0.relacao }, humano: { noul: r0.humano }, quem_e: { noul: r0.quem_e } };
        (r0.itens as number[]).forEach((x, i) => { answers0[`item_${i}`] = { noul: x }; });
        for (const k of Object.keys(questions)) if (k.startsWith('item_') && !answers0[k]) answers0[k] = { noul: 0.1 };
        return { answers: answers0, usage: null, modelo: 'jev-teste' };
      }
      jevChamadas.push(state);
      const r = { relacao: 'responde', itens: [], humano: 0, quem_e: 0, encerra: 0, alcada: 0.95, ...jev(state) };
      const answers: ResultadoJev['answers'] = { relacao: { choice: r.relacao }, humano: { noul: r.humano }, quem_e: { noul: r.quem_e }, encerra: { noul: r.encerra }, alcada: { noul: r.alcada } };
      r.itens.forEach((x, i) => { answers[`item_${i}`] = { noul: x }; });
      return { answers, usage: null, modelo: 'jev-teste' };
    },
  };
  return {
    porta, assuntos, envios, eventos, devolvidas, consultas, mensagens, jevChamadas, escritas, textosConferidos, mencoes, cerebro, salas, jevMencao, mencoesNaFila,
    setIntencao: (x: { intencao: string; humano?: number; alcada?: number }) => { intencaoDaVez = x; },
    setMemoria: (x: string[]) => { memoriaDoCliente = x; },
    setMesmoAssunto: (f: (state: unknown) => { choice: string; confidence: number }) => { mesmoAssunto = f; },
    setEhResultado: (x: number) => { ehResultado = x; },
    setPecaDaAgencia: (x: number) => { pecaDaAgencia = x; },
    setNotaDoResultado: (x: number) => { notaDoResultado = x; },
    jevSemana, fotos, pesquisas,
    setPedido: (x: Partial<typeof pedidoDaVez>) => { pedidoDaVez = { ...pedidoDaVez, ...x }; },
    setFoto: (choice: string, confidence = 0.95) => { fotoDaVez = { choice, confidence }; },
    setAchado: (x: typeof achado, notas = notasDaPesquisa) => { achado = x; notasDaPesquisa = notas; },
    reserva,
    ligarReserva: () => { reservaLigada = true; },
    preChecagens,
    setPreJev: (f: Jev) => { preJev = f; },
    setNotaDosFatos: (x: number) => { notaDosFatos = x; },
    marcar: (texto: string, extra: Partial<MsgMencao> = {}) => {
      const em = new Date(agora - 120_000).toISOString();
      const msg = { id: `MEN${mencoesNaFila.length + 1}`, client_id: CLIENTE, group_id: GRUPO, rotulo: 'Verzelo - MKT - Aceleriq', remetente: '554198848435', remetente_nome: 'Almir B. Bueno', papel: 'agencia', tipo: 'texto', texto, transcricao: null, transcricao_status: 'nao_aplicavel', descricao_midia: null, resposta_a: null, occurred_at: em, received_at: new Date(agora).toISOString(), ...extra };
      mencoesNaFila.push(msg);
      mensagens.push(msg);
    },
    setEscritor: (f: (usuario: string) => string | null) => { escritor = f; },
    setConferencia: (f: (q: Record<string, unknown>) => Record<string, number>) => { conferencia = f; },
    avancar: (min: number) => { agora += min * 60_000; },
    setJev: (f: Jev) => { jev = f; },
    cliente: (de: string, texto: string, extra: Partial<MsgGrupo> = {}) => {
      const em = new Date(agora - 120_000).toISOString();
      mensagens.push({ id: `MSG${mensagens.length + 1}`, remetente: de, remetente_nome: de === MARCADA ? 'Carla Souza' : 'Rui', papel: 'cliente_equipe', tipo: 'texto', texto, transcricao: null, transcricao_status: 'nao_aplicavel', descricao_midia: null, resposta_a: null, occurred_at: em, received_at: new Date(agora).toISOString(), ...extra });
    },
  };
}

const PEDIDO = {
  client_id: CLIENTE, tema: 'horário de fim de ano', pergunta: 'Vocês abrem dia 24? Até que horas?',
  o_que_conta: ['abre ou não dia 24', 'horário'], responder_para: 'fred', idempotency_key: 'fred:verzelo:horario:20261125',
};

async function perguntar(m: ReturnType<typeof memoria>) {
  await intermediadorPedir(PEDIDO, ctx(), m.porta);
  const r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  const p = r.envios.find((e) => e.tipo === 'pergunta')!;
  await intermediadorEnvioFeito({ envio_id: p.envio_id, resultado: 'enviado', message_id: '3EB0PERGUNTA' }, ctx(), m.porta);
  return p;
}

Deno.test('pedir: abre na fila, escolhe quem mais fala e nunca devolve o número', async () => {
  const m = memoria();
  const r = await intermediadorPedir(PEDIDO, ctx(), m.porta);
  assertEquals(r.estado, 'na_fila');
  assertEquals(r.marcado, 'Carla');
  assert(!JSON.stringify(r).includes(MARCADA));
  const de_novo = await intermediadorPedir(PEDIDO, ctx(), m.porta);
  assertEquals((de_novo as { repetido?: boolean }).repetido, true);
  assertEquals(m.assuntos.length, 1);
});

Deno.test('pedir: recusa termo interno, cobrança, sem grupo e pessoa desconhecida', async () => {
  const m = memoria();
  await assertRejects(() => intermediadorPedir({ ...PEDIDO, pergunta: 'O Hermes quer saber o horário' }, ctx(), m.porta), Error, 'termo_interno');
  await assertRejects(() => intermediadorPedir({ ...PEDIDO, pergunta: 'Já pagou o boleto deste mês?' }, ctx(), m.porta), Error, 'assunto_do_almir');
  await assertRejects(() => intermediadorPedir({ ...PEDIDO, client_id: SEM_GRUPO }, ctx(), m.porta), Error, 'grupo');
  await assertRejects(() => intermediadorPedir({ ...PEDIDO, marcar: 'Fulano' }, ctx(), m.porta), Error, 'Fulano');
  assertEquals(m.assuntos.length, 0);
});

Deno.test('rodada: só o processo roda; fila abre um assunto por grupo e menciona a pessoa', async () => {
  const fora = memoria({ slug: 'fred' });
  await assertRejects(() => intermediadorRodada({ modo: 'grupos' }, ctx(), fora.porta), Error, 'processo');

  const m = memoria({ slug: 'intermediador' });
  await intermediadorPedir(PEDIDO, ctx(), m.porta);
  await intermediadorPedir({ ...PEDIDO, tema: 'fotos da fachada', pergunta: 'Podem mandar duas fotos da fachada?', idempotency_key: 'fred:verzelo:fotos:20261125' }, ctx(), m.porta);
  const r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  assertEquals(r.envios.length, 1);
  assertEquals(r.envios[0].chat_id, GRUPO);
  assertEquals(r.envios[0].mencoes, [`${MARCADA}@s.whatsapp.net`]);
  assert(r.envios[0].texto.startsWith(`Oi @${MARCADA}, tudo certo?`));
  assert(r.envios[0].texto_previa.startsWith('Oi @Carla, tudo certo?'));
  // O escritor recebeu o contexto do cliente e a conversa; o Jev conferiu o texto antes de sair.
  assert(m.escritas[0].includes('jardinagem e poda'));
  assertEquals(m.textosConferidos.length, 1);
  assertEquals(m.assuntos.map((a) => a.estado), ['perguntando', 'na_fila']);
  // Rodada de novo não duplica a pergunta.
  assertEquals((await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta)).envios.length, 1);
});

Deno.test('rodada: fora do horário nada sai', async () => {
  const m = memoria({ slug: 'intermediador' });
  m.avancar(10 * 60); // 20h
  await intermediadorPedir(PEDIDO, ctx(), m.porta);
  assertEquals((await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta)).envios.length, 0);
});

Deno.test('caminho inteiro: outra pessoa falando de outro assunto não entra; fecha quando tudo foi respondido e devolve ao Fred', async () => {
  const m = memoria({ slug: 'intermediador', jev: (st) => JSON.stringify(st).includes('A arte de ontem') && !JSON.stringify(st).includes('meio dia')
    ? { relacao: 'outro_assunto', itens: [0.1, 0.1] } : { relacao: 'responde', itens: [0.9, 0.9] } });
  await perguntar(m);
  assertEquals(m.assuntos[0].estado, 'esperando');

  m.avancar(5);
  m.cliente(OUTRA, 'Bom dia! A arte de ontem ficou ótima');
  let r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  assertEquals(m.jevChamadas.length, 1); // ouviu (é do cliente), mas o Jev viu que é outro assunto
  assertEquals(r.envios.length, 0);

  m.avancar(30);
  m.cliente(MARCADA, '', { tipo: 'audio', texto: null, transcricao: 'dia 24 a gente abre até meio dia', transcricao_status: 'ok' });
  r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  assertEquals(m.jevChamadas.length, 2);
  const estado = m.jevChamadas[1] as { mensagens_do_cliente: { texto: string }[] };
  assertEquals(estado.mensagens_do_cliente.length, 1);
  assert(estado.mensagens_do_cliente[0].texto.includes('[áudio] dia 24'));
  assertEquals(r.envios.map((e) => e.tipo), ['fechamento']);
  assertEquals(m.assuntos[0].estado, 'respondido');
  assertEquals(m.devolvidas.length, 1);
  assertEquals(m.devolvidas[0].para, 'fred');
  assert(m.devolvidas[0].texto.includes('dia 24 a gente abre até meio dia'));
  assert(!m.devolvidas[0].texto.includes(MARCADA));
  const resp = m.assuntos[0].resposta as { itens: { coberto: boolean }[] };
  assert(resp.itens.every((i) => i.coberto));
});

Deno.test('quem cita a pergunta é ouvido mesmo sem ser a pessoa marcada', async () => {
  const m = memoria({ slug: 'intermediador' });
  await perguntar(m);
  m.avancar(5);
  m.cliente(OUTRA, 'Abre sim, até 12h', { resposta_a: '3EB0PERGUNTA' });
  await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  assertEquals(m.assuntos[0].estado, 'respondido');
  assertEquals(m.assuntos[0].ouvidas[0].como, 'citou');
});

Deno.test('faltou um ponto: pergunta de volta só ele, uma vez; depois fecha', async () => {
  const m = memoria({ slug: 'intermediador', jev: () => ({ relacao: 'responde_parte', itens: [0.9, 0.2] }) });
  await perguntar(m);
  m.avancar(5);
  m.cliente(MARCADA, 'Abre sim');
  let r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  const volta = r.envios.find((e) => e.tipo === 'de_volta')!;
  assertEquals(volta.mencoes, []);
  assert(!volta.texto.includes('@'));
  assert(m.escritas.some((u) => u.includes('Ponto que faltou: horário')));
  await intermediadorEnvioFeito({ envio_id: volta.envio_id, resultado: 'enviado', message_id: '3EB0VOLTA' }, ctx(), m.porta);
  m.setJev(() => ({ relacao: 'responde', itens: [0.9, 0.85] }));
  m.avancar(5);
  m.cliente(MARCADA, 'Até 12h');
  r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  assertEquals(m.assuntos[0].estado, 'respondido');
  assertEquals(m.assuntos[0].envios_ao_cliente, 3);
});

Deno.test('pede preço ou reclama sobre o assunto: avisa o Almir e devolve como precisa_do_almir', async () => {
  const m = memoria({ slug: 'intermediador', jev: () => ({ relacao: 'responde_parte', itens: [0.1, 0.1], humano: 0.85 }) });
  await perguntar(m);
  m.avancar(5);
  m.cliente(MARCADA, 'Antes disso, quanto fica pra vocês fazerem o post de fim de ano?');
  const r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  assertEquals(r.envios.map((e) => `${e.tipo}:${e.destino}`).sort(), ['aviso_dono:dono', 'humano:grupo']);
  assertEquals(m.assuntos[0].estado, 'precisa_do_almir');
  assertEquals(m.devolvidas[0].para, 'fred');
});

Deno.test('2.49: preço de outro assunto no meio da conversa: nada no grupo, só o Almir é avisado e o assunto segue aberto', async () => {
  const m = memoria({ slug: 'intermediador', jev: () => ({ relacao: 'outro_assunto', itens: [0.1, 0.1], humano: 0.85 }) });
  await perguntar(m);
  m.avancar(5);
  m.cliente(MARCADA, 'Antes disso, quanto fica pra fazer mais 4 posts?');
  const r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  assertEquals(r.envios.map((e) => `${e.tipo}:${e.destino}`), ['aviso_dono:dono']);
  assertEquals(m.assuntos[0].estado, 'esperando');
  assertEquals(m.devolvidas.length, 0);
});

Deno.test('"vou ver" e outro assunto: espera sem responder', async () => {
  const m = memoria({ slug: 'intermediador', jev: () => ({ relacao: 'vai_ver', itens: [0.1, 0.1] }) });
  await perguntar(m);
  m.avancar(5);
  m.cliente(MARCADA, 'Vou ver com o sócio e te falo');
  const r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  assertEquals(r.envios.length, 0);
  assertEquals(m.assuntos[0].estado, 'esperando');
});

Deno.test('sem resposta: um lembrete na metade do prazo, depois vence e avisa o Almir', async () => {
  const m = memoria({ slug: 'intermediador' });
  await perguntar(m);
  m.avancar(6 * 60); // 16h, metade de 24 h ainda não
  assertEquals((await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta)).envios.length, 0);
  m.avancar(18 * 60); // quinta 10h: passou da metade, ainda não venceu
  m.avancar(-1);
  let r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  assertEquals(r.envios.map((e) => e.tipo), ['lembrete']);
  assertEquals(m.assuntos[0].estado, 'lembrado');
  m.avancar(2);
  r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  assertEquals(m.assuntos[0].estado, 'vencido');
  assert(r.envios.some((e) => e.tipo === 'aviso_dono'));
  assertEquals(m.devolvidas[0].estado, 'vencido');
});

Deno.test('prévia: a pergunta vai só ao Almir e o assunto fecha como previa', async () => {
  const m = memoria({ slug: 'intermediador' });
  await intermediadorPedir(PEDIDO, ctx(), m.porta);
  const r = await intermediadorRodada({ modo: 'previa' }, ctx(), m.porta);
  await intermediadorEnvioFeito({ envio_id: r.envios[0].envio_id, resultado: 'previa' }, ctx(), m.porta);
  assertEquals(m.assuntos[0].estado, 'previa');
  assert(m.devolvidas[0].texto.startsWith('Verzelo - MKT - Aceleriq: em prévia, a pergunta sobre "horário de fim de ano" foi só ao WhatsApp do Almir'));
  const marcado = await intermediadorEnvioFeito({ envio_id: r.envios[0].envio_id, resultado: 'previa' }, ctx(), m.porta);
  assertEquals(marcado.repetido, true);
});

Deno.test('Jev fora do ar: não decide e não avança a leitura (próxima rodada tenta de novo)', async () => {
  const m = memoria({ slug: 'intermediador' });
  await perguntar(m);
  m.porta.jev = () => Promise.reject(new Error('typesafe_529'));
  m.avancar(5);
  m.cliente(MARCADA, 'Abre até 12h');
  await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  assertEquals(m.assuntos[0].estado, 'esperando');
  assert(m.eventos.some((e) => e.tipo === 'jev_falhou'));
});

Deno.test('envio incerto da pergunta: não repete, avisa o Almir', async () => {
  const m = memoria({ slug: 'intermediador' });
  await intermediadorPedir(PEDIDO, ctx(), m.porta);
  const r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  await intermediadorEnvioFeito({ envio_id: r.envios[0].envio_id, resultado: 'incerto' }, ctx(), m.porta);
  assertEquals(m.assuntos[0].estado, 'precisa_do_almir');
  const depois = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  assertEquals(depois.envios.map((e) => e.tipo), ['aviso_dono']);
});

Deno.test('próximo assunto do mesmo grupo só abre 2 h depois da última mensagem (2.49: sem metralhadora)', async () => {
  const m = memoria({ slug: 'intermediador' });
  await perguntar(m);
  await intermediadorPedir({ ...PEDIDO, tema: 'fotos da fachada', pergunta: 'Podem mandar duas fotos da fachada?', o_que_conta: ['fotos'], idempotency_key: 'fred:verzelo:fotos:20261125' }, ctx(), m.porta);
  m.avancar(5);
  m.cliente(MARCADA, 'Abre até 12h');
  let r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  assertEquals(r.envios.map((e) => e.tipo), ['fechamento']);
  m.avancar(10);
  r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  assertEquals(r.envios.filter((e) => e.tipo === 'pergunta').length, 0);
  m.avancar(25);
  r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  assertEquals(r.envios.filter((e) => e.tipo === 'pergunta').length, 0);
  m.avancar(90);
  r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  assertEquals(r.envios.filter((e) => e.tipo === 'pergunta').length, 1);
});

Deno.test('estado e cancelar: só quem pediu vê e cancela', async () => {
  const m = memoria();
  const r = await intermediadorPedir(PEDIDO, ctx(), m.porta);
  const outro = memoria({ slug: 'trafe', grau: 'executor' });
  Object.assign(outro.porta, { assunto: m.porta.assunto, assuntos: m.porta.assuntos });
  await assertRejects(() => intermediadorEstado({ assunto_id: r.assunto_id }, ctx(), outro.porta), Error, 'não encontrado');
  assertEquals(((await intermediadorEstado({ assunto_id: r.assunto_id }, ctx(), m.porta)) as { estado: string }).estado, 'na_fila');
  const c = await intermediadorCancelar({ assunto_id: r.assunto_id, motivo: 'a peça mudou' }, ctx(), m.porta);
  assertEquals(c.estado, 'cancelado');
  assertEquals((c as { aviso?: string }).aviso, 'Nada tinha saído no grupo.');
});

Deno.test('texto que o Jev recusa duas vezes não sai: a pergunta volta para a fila e espera 15 min', async () => {
  const m = memoria({ slug: 'intermediador' });
  m.setConferencia(() => ({ natural: 0.1 }));
  await intermediadorPedir(PEDIDO, ctx(), m.porta);
  let r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  assertEquals(r.envios.length, 0);
  assertEquals(r.feito.pergunta_segurada, 1);
  assertEquals(m.assuntos[0].estado, 'na_fila');
  assertEquals(m.escritas.length, 2);
  assert(m.escritas[1].includes('cara de texto pronto'));
  m.setConferencia(() => ({}));
  m.avancar(5);
  r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  assertEquals(r.envios.length, 0); // ainda dentro dos 15 min
  m.avancar(11);
  r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  assertEquals(r.envios.map((e) => e.tipo), ['pergunta']);
});

Deno.test('escritor fora do ar: nada sai no grupo, o pedido segue na fila e só o Almir é avisado', async () => {
  const m = memoria({ slug: 'intermediador' });
  m.setEscritor(() => null);
  await intermediadorPedir(PEDIDO, ctx(), m.porta);
  const r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  assertEquals(r.envios.map((e) => `${e.tipo}:${e.destino}`), ['aviso_dono:dono']);
  assertEquals(m.assuntos[0].estado, 'na_fila');
  assert(m.eventos.some((e) => e.tipo === 'texto_segurado' && String(e.dados.motivo).includes('escritor')));
});

Deno.test('sem nome no pedido e duas pessoas falando parecido: marca as duas e ouve qualquer uma', async () => {
  const m = memoria({ slug: 'intermediador' });
  m.porta.pessoasDoGrupo = async () => [{ numero: MARCADA, nome: 'Carla Souza', mensagens: 12 }, { numero: OUTRA, nome: 'Rui', mensagens: 10 }];
  await intermediadorPedir({ ...PEDIDO }, ctx(), m.porta);
  assertEquals(m.assuntos[0].marcar_numeros, [MARCADA, OUTRA]);
  const r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  assertEquals(r.envios[0].mencoes, [`${MARCADA}@s.whatsapp.net`, `${OUTRA}@s.whatsapp.net`]);
  assert(r.envios[0].texto.startsWith(`Oi @${MARCADA} @${OUTRA}, tudo certo?`));
  assert(r.envios[0].texto_previa.startsWith('Oi @Carla @Rui, tudo certo?'));
  await intermediadorEnvioFeito({ envio_id: r.envios[0].envio_id, resultado: 'enviado', message_id: '3EB0P' }, ctx(), m.porta);
  m.avancar(5);
  m.cliente(OUTRA, 'Atendemos dia 24 até 12h');
  await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  assertEquals(m.assuntos[0].estado, 'respondido');
  assertEquals(m.assuntos[0].ouvidas[0].como, 'marcada');
});

Deno.test('nunca no vácuo: outra pessoa do cliente responde, é ouvida e passa a ser marcada (caso Casa dos Assados, 25/11)', async () => {
  const m = memoria({ slug: 'intermediador', jev: () => ({ relacao: 'responde_parte', itens: [0.9, 0.2] }) });
  await perguntar(m);
  m.avancar(3);
  m.cliente(OUTRA, 'Boa tarde');
  m.cliente(OUTRA, '10:30');
  const r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  const volta = r.envios.find((e) => e.tipo === 'de_volta')!;
  assert(volta, 'respondeu quem respondeu');
  assertEquals(m.assuntos[0].marcar_numeros, [MARCADA, OUTRA]);
  assertEquals(volta.mencoes, []); // no meio da conversa ninguém é marcado de novo
  assertEquals(m.assuntos[0].ouvidas.map((o) => o.como), ['outra_pessoa', 'outra_pessoa']);
});

Deno.test('um "sim" citando a pergunta de volta é lido junto com ela (caso Casa dos Assados, 25/11)', () => {
  const envios = [
    { id: 'e1', assunto_id: 'a', tipo: 'pergunta', destino: 'grupo', texto: 'x', texto_previa: '@Marialex vocês abrem às 9h ou às 10h30 e fecham às 14h?', mencoes: [], estado: 'enviado', message_id: 'M1', criado_em: '2026-11-25T17:35:00Z', feito_em: '2026-11-25T17:35:33Z' },
    { id: 'e2', assunto_id: 'a', tipo: 'de_volta', destino: 'grupo', texto: 'x', texto_previa: '@Marialex @Sheilymar valeu! E às 14h vocês fecham também aos sábados, domingos e feriados?', mencoes: [], estado: 'enviado', message_id: 'M2', criado_em: '2026-11-25T17:53:00Z', feito_em: '2026-11-25T17:53:00Z' },
  ] as Envio[];
  const ouvidas = [
    { id: 'C1', quem: 'Sheilymar', como: 'outra_pessoa', tipo: 'texto', texto: '10:30', em: '2026-11-25T17:38:15Z' },
    { id: 'C2', quem: 'Sheilymar', como: 'citou', tipo: 'texto', texto: 'Sim', em: '2026-11-25T18:08:00Z', cita: 'M2' },
  ] as Ouvida[];
  const c = conversaDoAssunto(envios, ouvidas, 1);
  assertEquals(c.map((x) => x.quem), ['assistente da agência', 'outra pessoa do cliente', 'assistente da agência', 'cliente']);
  assertEquals((c[3] as { respondendo_a?: string }).respondendo_a, 'pergunta de volta');
  assertEquals((c[3] as { nova?: boolean }).nova, true);
  assert(!JSON.stringify(c).includes('M2'));
});

Deno.test('espera o cliente terminar de escrever antes de responder (90 s sem mensagem nova dele)', async () => {
  const m = memoria({ slug: 'intermediador' });
  await perguntar(m);
  m.avancar(5);
  m.cliente(MARCADA, 'Atendemos dia 24', { occurred_at: new Date(Date.parse('2026-11-25T13:05:00Z') - 10_000).toISOString() });
  let r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  assertEquals(r.feito.esperando_cliente_terminar, 1);
  assertEquals(m.jevChamadas.length, 0);
  m.avancar(2);
  r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  assertEquals(m.jevChamadas.length, 1);
  assertEquals(m.assuntos[0].estado, 'respondido');
});

// ─── 2.43: marcação do assistente ───────────────────────────────

const PLANO = (p: Record<string, unknown>) => JSON.stringify({ fatos: [], resposta: null, recado_ao_time: null, pergunta: null, ...p });

Deno.test('marcação "já atualiza na base": anota no cérebro e responde curto no grupo, sem marcar ninguém (caso Casa dos Assados)', async () => {
  const m = memoria({ slug: 'intermediador' });
  m.setIntencao({ intencao: 'anotar' });
  m.setEscritor(() => PLANO({ fatos: [{ texto: 'Telefone e WhatsApp da Casa: (48) 99166-8819', area: 'geral', categoria: 'aprendizado' }], resposta: 'Anotado! ✅' }));
  m.marcar('48991668819\n\n@251990663757916 esse é o número ok já atualiza na base');
  const r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  assertEquals(r.feito.mencao_anotar, 1);
  assertEquals(m.cerebro.length, 1);
  assertEquals((m.cerebro[0] as { texto: string }).texto, 'Telefone e WhatsApp da Casa: (48) 99166-8819');
  const env = r.envios.find((e) => e.tipo === 'mencao')!;
  assertEquals(env.texto, 'Anotado! ✅');
  assertEquals(env.chat_id, GRUPO);
  assertEquals(env.mencoes, []);
  assertEquals(m.mencoes[0].estado, 'feita');
  // O assistente aparece para o Jev como @assistente, nunca pelo número.
  assert(JSON.stringify(m.jevMencao[0]).includes('@assistente') && !JSON.stringify(m.jevMencao[0]).includes('251990663757916'));
  // Não trata duas vezes.
  assertEquals((await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta)).feito.mencao_anotar, undefined);
});

Deno.test('marcação "já alinhe isso": registra o pedido, avisa o time na sala Clientes e confirma ao cliente', async () => {
  const m = memoria({ slug: 'intermediador' });
  m.setIntencao({ intencao: 'alinhar' });
  m.setEscritor(() => PLANO({
    fatos: [{ texto: 'Na Black, pôr os valores no post, igual à promo anterior', area: 'arte', categoria: 'preferencia' }],
    recado_ao_time: 'Pôr os valores no post da Black e usar imagens nítidas.',
    resposta: 'Combinado!\n///\nJá passei pro time ajustar o post da Black com os valores.',
  }));
  m.cliente(OUTRA, 'No black gostaria que colocassem os valores');
  m.marcar('Ótimo deixa com a gente \n@251990663757916 já alinhe isso');
  const r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  assertEquals(r.feito.mencao_alinhar, 1);
  assertEquals(m.cerebro.length, 1);
  assertEquals(m.salas[0].sala, 'clientes');
  assert(m.salas[0].texto.includes('No black gostaria'));
  assertEquals(r.envios.find((e) => e.tipo === 'mencao')!.texto.split(PARTE), ['Combinado!', 'Já passei pro time ajustar o post da Black com os valores.']);
});

Deno.test('marcação antiga (mais de 2 h): anota, mas não responde no grupo', async () => {
  const m = memoria({ slug: 'intermediador' });
  m.setIntencao({ intencao: 'anotar' });
  m.setEscritor(() => PLANO({ fatos: [{ texto: 'Telefone: (48) 99166-8819', area: 'geral', categoria: 'aprendizado' }], resposta: 'Anotado!' }));
  m.marcar('esse é o número @251990663757916 atualiza', { occurred_at: new Date(QUARTA_10H - 5 * 3_600_000).toISOString() });
  const r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  assertEquals(m.cerebro.length, 1);
  assertEquals(r.envios.filter((e) => e.tipo === 'mencao').length, 0);
  assert(m.escritas[0].includes('marcação é antiga'));
});

Deno.test('marcação de 10 s atrás: espera quem marcou terminar de escrever', async () => {
  const m = memoria({ slug: 'intermediador' });
  m.setIntencao({ intencao: 'anotar' });
  m.marcar('@251990663757916 anota', { occurred_at: new Date(QUARTA_10H - 10_000).toISOString() });
  const r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  assertEquals(r.feito.mencao_esperando, 1);
  assertEquals(m.mencoes.length, 0);
});

Deno.test('planejador sem plano: não faz nada no grupo e avisa o Almir', async () => {
  const m = memoria({ slug: 'intermediador' });
  m.setIntencao({ intencao: 'responder' });
  m.setEscritor(() => 'não sei');
  m.marcar('@251990663757916 responde ela');
  const r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  assertEquals(m.mencoes[0].estado, 'segurada');
  assertEquals(r.envios.map((e) => `${e.tipo}:${e.destino}`), ['aviso_dono:dono']);
});

Deno.test('fato que a conversa não diz não entra na base', async () => {
  const m = memoria({ slug: 'intermediador' });
  m.setIntencao({ intencao: 'anotar' });
  m.setNotaDosFatos(0.3);
  m.setEscritor(() => PLANO({ fatos: [{ texto: 'O cliente prefere fundo preto', area: 'arte', categoria: 'preferencia' }], resposta: 'Anotado!' }));
  m.marcar('@251990663757916 anota aí');
  await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  assertEquals(m.cerebro.length, 0);
  assertEquals((m.mencoes[0].feito as { fatos: { gravado: boolean }[] }).fatos[0].gravado, false);
});

Deno.test('cliente marca pedindo preço: responde que o Almir responde e avisa o Almir', async () => {
  const m = memoria({ slug: 'intermediador' });
  m.setIntencao({ intencao: 'responder', humano: 0.9 });
  m.setEscritor(() => PLANO({ resposta: 'Boa! O Almir já te responde por aqui.' }));
  m.marcar('@251990663757916 quanto fica pra fazer mais 4 posts?', { papel: 'cliente_equipe', remetente: OUTRA, remetente_nome: 'Rui' });
  const r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  assertEquals(r.envios.map((e) => `${e.tipo}:${e.destino}`).sort(), ['aviso_dono:dono', 'mencao:grupo']);
});

Deno.test('Almir manda perguntar: abre um assunto normal, que responde ao dono', async () => {
  const m = memoria({ slug: 'intermediador' });
  m.setIntencao({ intencao: 'perguntar' });
  m.setEscritor((u) => u.includes('Responda SÓ com um JSON') || u.includes('O que fazer:')
    ? PLANO({ pergunta: { tema: 'horário do sábado', pergunta: 'Vocês abrem sábado?', para_que: 'para o post', o_que_conta: ['abre sábado'], marcar: 'Carla' } })
    : 'Oi @{pessoa}, tudo certo? Vocês abrem sábado?');
  m.marcar('@251990663757916 pergunta pra Carla se eles abrem sábado');
  await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  const a = m.assuntos.find((x) => x.idempotency_key.startsWith('mencao:'))!;
  assert(a, 'abriu assunto');
  assertEquals(a.pedido_por, 'dono');
  assertEquals(a.marcar_numeros, [MARCADA]);
});

Deno.test('IA do painel sem crédito: marcação espera nova tentativa, lembrete não tenta a cada minuto e o Almir é avisado uma vez', async () => {
  const m = memoria({ slug: 'intermediador' });
  m.setIntencao({ intencao: 'anotar' });
  m.setEscritor(() => null);
  m.marcar('@251990663757916 anota esse número 48991668819');
  let r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  assertEquals(r.feito.mencao_sem_escritor, 1);
  assertEquals(m.mencoes[0].estado, 'nova');
  assertEquals(r.envios.map((e) => `${e.tipo}:${e.destino}`), ['aviso_dono:dono']);
  assert(r.envios[0].texto.includes('IA do painel'));
  // Na rodada seguinte não repete o aviso.
  m.avancar(1);
  r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  assertEquals(r.feito.aviso_escritor_parado, undefined);
  // A IA voltou: a mesma marcação é tratada.
  m.setEscritor(() => JSON.stringify({ fatos: [{ texto: 'Telefone: (48) 99166-8819', area: 'geral', categoria: 'aprendizado' }], resposta: 'Anotado!', recado_ao_time: null, pergunta: null }));
  m.avancar(16);
  r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  assertEquals(m.mencoes[0].estado, 'feita');
  assertEquals(m.cerebro.length, 1);
});

Deno.test('OpenRouter fora: a pergunta vai para a reserva (Codex), a rodada devolve o pedido e o texto da reserva sai conferido', async () => {
  const m = memoria({ slug: 'intermediador' });
  m.setEscritor(() => null);
  m.ligarReserva();
  await intermediadorPedir(PEDIDO, ctx(), m.porta);
  let r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  assertEquals(r.envios.length, 0); // sem aviso ao dono: a reserva está cuidando
  assertEquals(r.escritas.length, 1);
  assertEquals(m.assuntos[0].estado, 'na_fila');
  assert(!m.eventos.some((e) => e.tipo === 'texto_segurado'));
  await intermediadorEscritaFeita({ escrita_id: r.escritas[0].id, texto: 'Oi @{pessoa}, tudo certo? Vocês atendem dia 24?\n///\nE até que horas?', quem: 'codex' }, ctx(), m.porta);
  r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  assertEquals(r.envios.map((e) => e.tipo), ['pergunta']);
  assert(r.envios[0].texto.startsWith(`Oi @${MARCADA}, tudo certo?`));
  assertEquals(m.textosConferidos.length, 1); // passou pelo Jev como qualquer texto
});

Deno.test('reserva: texto com cara de segredo é recusado; caminho de arquivo do servidor não sai', async () => {
  const m = memoria({ slug: 'intermediador' });
  m.setEscritor(() => null);
  m.ligarReserva();
  await intermediadorPedir(PEDIDO, ctx(), m.porta);
  const r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  const x = await intermediadorEscritaFeita({ escrita_id: r.escritas[0].id, texto: 'token: sk-proj-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' }, ctx(), m.porta);
  assertEquals((x as { recusado?: boolean }).recusado, true);
});

// ─── 27/11: não perguntar o que já está na conversa (caso Casa dos Assados) ───

Deno.test('antes de perguntar lê a conversa: os preços já vieram nas artes, então nada vai ao cliente e o agente recebe o que estava lá', async () => {
  const m = memoria({ slug: 'intermediador' });
  m.setPreJev(() => ({ itens: [0.92, 0.9] }));
  m.cliente(OUTRA, '', { tipo: 'imagem', texto: null, descricao_midia: 'Arte "Frango + Coca-Cola", preço R$ 69,90' });
  m.cliente(OUTRA, 'Esses são os preços');
  await intermediadorPedir(PEDIDO, ctx(), m.porta);
  const r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  assertEquals(r.feito.ja_estava_na_conversa, 1);
  assertEquals(r.envios.length, 0);
  assertEquals(m.assuntos[0].estado, 'respondido');
  assert(m.devolvidas[0].texto.includes('R$ 69,90'));
  assert(JSON.stringify(m.preChecagens[0]).includes('Frango + Coca-Cola'));
});

Deno.test('antes de perguntar: parte já respondida vai ao escritor como "não pergunte de novo" e o Jev só cobra o resto', async () => {
  const m = memoria({ slug: 'intermediador' });
  m.setPreJev(() => ({ itens: [0.95, 0.1] }));
  m.cliente(OUTRA, 'Dia 24 a gente abre sim');
  await intermediadorPedir(PEDIDO, ctx(), m.porta);
  const r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  assertEquals(r.envios.map((e) => e.tipo), ['pergunta']);
  assert(m.escritas[0].includes('NÃO pergunte de novo') && m.escritas[0].includes('abre ou não dia 24'));
  const conferido = m.textosConferidos[0] as Record<string, unknown>;
  assert(conferido);
});

Deno.test('o que veio antes da pergunta entra no julgamento: "os mesmos da imagem" resolve o preço', async () => {
  const m = memoria({ slug: 'intermediador', jev: (st) => JSON.stringify(st).includes('R$ 69,90') && JSON.stringify(st).includes('Os mesmos da imagem')
    ? { relacao: 'responde', itens: [0.9, 0.9] } : { relacao: 'responde_parte', itens: [0.9, 0.1] } });
  m.cliente(OUTRA, '', { tipo: 'imagem', texto: null, descricao_midia: 'Arte "Frango + Coca-Cola", preço R$ 69,90' });
  m.setPreJev(() => ({ itens: [0.2, 0.2] }));
  await perguntar(m);
  m.avancar(3);
  m.cliente(MARCADA, 'Os mesmos da imagem', { resposta_a: '3EB0PERGUNTA' });
  await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  assertEquals(m.assuntos[0].estado, 'respondido');
});

Deno.test('o Almir responde no lugar do cliente ("Já foi confirmado na imagem 69,90") e o assunto fecha', async () => {
  const m = memoria({ slug: 'intermediador', jev: (st) => JSON.stringify(st).includes('Já foi confirmado') ? { relacao: 'responde', itens: [0.9, 0.9] } : { relacao: 'outro_assunto', itens: [0.1, 0.1] } });
  await perguntar(m);
  m.avancar(3);
  m.mensagens.push({ id: 'ALMIR1', remetente: '554198848435', remetente_nome: 'Almir B. Bueno', papel: 'agencia', tipo: 'texto', texto: 'Já foi confirmado na imagem 69,90', transcricao: null, transcricao_status: 'nao_aplicavel', descricao_midia: null, resposta_a: null, occurred_at: new Date(QUARTA_10H + 60_000).toISOString(), received_at: new Date(QUARTA_10H + 3 * 60_000).toISOString() });
  await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  assertEquals(m.assuntos[0].estado, 'respondido');
  assertEquals(m.assuntos[0].ouvidas[0].como, 'agencia');
  assertEquals(m.assuntos[0].marcar_numeros, [MARCADA]); // o Almir nunca vira "marcado"
});

Deno.test('cliente pergunta algo do assunto: o assistente responde pelo contexto; se não der, vai ao Almir', async () => {
  const m = memoria({ slug: 'intermediador', jev: () => ({ relacao: 'pergunta_ao_assistente', itens: [0.1, 0.1], humano: 0.1 }) });
  m.setEscritor((u) => u.includes('O cliente perguntou algo a você') ? 'É pro post de fim de ano, que sai na semana que vem.' : 'Oi @{pessoa}, tudo certo? Vocês atendem dia 24?\n///\nE até que horas?');
  await perguntar(m);
  m.avancar(3);
  m.cliente(MARCADA, 'É pra qual post isso?');
  let r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  assertEquals(r.envios.map((e) => e.tipo), ['resposta']);
  assertEquals(m.assuntos[0].estado, 'esperando');

  const m2 = memoria({ slug: 'intermediador', jev: () => ({ relacao: 'pergunta_ao_assistente', itens: [0.1, 0.1], humano: 0.1 }) });
  m2.setEscritor((u) => u.includes('O cliente perguntou algo a você') ? '[ALMIR]' : 'Oi @{pessoa}, tudo certo? Vocês atendem dia 24?\n///\nE até que horas?');
  await perguntar(m2);
  m2.avancar(3);
  m2.cliente(MARCADA, 'Vocês vão mudar o logo?');
  r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m2.porta);
  // 2.47: antes do Almir, a dúvida vai ao agente que pediu (Fred).
  assertEquals(m2.assuntos[0].estado, 'esperando');
  assertEquals(m2.consultas[0].para, 'fred');
  m2.avancar(26);
  r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m2.porta);
  assertEquals(m2.assuntos[0].estado, 'precisa_do_almir');
});

// ─── 2.47: dúvida do cliente vai ao agente que pediu antes do Almir ───

const ADMIN = () => ctx(['aceleriq:read', 'aceleriq:write', 'admin']);

async function duvidaQueNaoSei(m: ReturnType<typeof memoria>) {
  m.setEscritor((u) => u.includes('O cliente perguntou algo a você')
    ? (u.includes('Resposta do time à dúvida') ? 'É pro post de fim de ano, sai semana que vem.' : '[ALMIR]')
    : u.includes('vai confirmar') ? 'Vou confirmar aqui e já te falo!' : 'Oi @{pessoa}, tudo certo? Vocês atendem dia 24?\n///\nE até que horas?');
  await perguntar(m);
  m.avancar(3);
  m.cliente(MARCADA, 'É pra qual post isso?');
  const r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  for (const e of r.envios) await intermediadorEnvioFeito({ envio_id: e.envio_id, resultado: 'enviado', message_id: `3EB0${e.envio_id.slice(-6)}` }, ctx(), m.porta);
  return r;
}

Deno.test('dúvida que o assistente não sabe: vai à caixa do Fred e o cliente ouve "vou confirmar"', async () => {
  const m = memoria({ slug: 'intermediador', jev: () => ({ relacao: 'pergunta_ao_assistente', itens: [0.1, 0.1], humano: 0.1 }) });
  const r = await duvidaQueNaoSei(m);
  assertEquals(r.envios.map((e) => e.tipo), ['confirmando']);
  assertEquals(m.assuntos[0].estado, 'esperando');
  assertEquals(m.consultas.length, 1);
  assert(m.consultas[0].texto.includes('É pra qual post isso?') && m.consultas[0].texto.includes(m.assuntos[0].id));
  assertEquals(m.assuntos[0].envios_ao_cliente, 1); // "vou confirmar" não gasta o limite
  assert(!m.envios.some((e) => e.destino === 'dono'));
  // Sem resposta ainda: não faz nada e não consulta de novo.
  m.avancar(5);
  const r2 = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  assertEquals(r2.envios.length, 0);
  assertEquals(m.consultas.length, 1);
});

Deno.test('o Fred responde: o assistente responde o cliente com as palavras dele e o assunto segue aberto', async () => {
  const m = memoria({ slug: 'intermediador', jev: () => ({ relacao: 'pergunta_ao_assistente', itens: [0.1, 0.1], humano: 0.1 }) });
  await duvidaQueNaoSei(m);
  const x = await intermediadorResponder({ assunto_id: m.assuntos[0].id, resposta: 'É o post de fim de ano, sai dia 2.' }, ADMIN(), m.porta);
  assertEquals((x as { ok: boolean }).ok, true);
  m.avancar(1);
  const r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  assertEquals(r.envios.map((e) => e.tipo), ['resposta']);
  assert(m.escritas[m.escritas.length - 1].includes('É o post de fim de ano, sai dia 2.'));
  assertEquals(m.assuntos[0].estado, 'esperando');
  assert(m.assuntos[0].consulta?.usada_em);
  // Responder de novo não muda nada.
  const y = await intermediadorResponder({ assunto_id: m.assuntos[0].id, resposta: 'outra' }, ADMIN(), m.porta);
  assertEquals((y as { repetido?: boolean }).repetido, true);
});

Deno.test('o Fred não sabe: vai ao Almir na hora; quem não é o consultado não responde', async () => {
  const m = memoria({ slug: 'intermediador', jev: () => ({ relacao: 'pergunta_ao_assistente', itens: [0.1, 0.1], humano: 0.1 }) });
  await duvidaQueNaoSei(m);
  await assertRejects(() => intermediadorResponder({ assunto_id: m.assuntos[0].id, nao_sei: true }, ctx(), m.porta));
  await intermediadorResponder({ assunto_id: m.assuntos[0].id, nao_sei: true }, ADMIN(), m.porta);
  const r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  assertEquals(m.assuntos[0].estado, 'precisa_do_almir');
  assert(r.envios.some((e) => e.destino === 'dono' && e.texto.includes('também não sabe')));
});

Deno.test('pedido do próprio Almir (menção) não consulta ninguém: vai direto a ele', async () => {
  const m = memoria({ slug: 'intermediador', jev: () => ({ relacao: 'pergunta_ao_assistente', itens: [0.1, 0.1], humano: 0.1 }) });
  m.setEscritor((u) => u.includes('O cliente perguntou algo a você') ? '[ALMIR]' : 'Oi @{pessoa}, tudo certo? Vocês atendem dia 24?\n///\nE até que horas?');
  await intermediadorPedir({ ...PEDIDO, responder_para: 'dono' }, ctx(), m.porta);
  const r0 = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  await intermediadorEnvioFeito({ envio_id: r0.envios[0].envio_id, resultado: 'enviado', message_id: '3EB0PERGUNTA' }, ctx(), m.porta);
  m.avancar(3);
  m.cliente(MARCADA, 'É pra qual post isso?');
  await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  assertEquals(m.consultas.length, 0);
  assertEquals(m.assuntos[0].estado, 'precisa_do_almir');
});

// ─── 2.49 (30/11): mais humano, sem repetir na semana, memória dos resultados e alçada ────

const RETORNO = {
  client_id: CLIENTE, tema: 'retorno dos contatos da semana passada',
  pergunta: 'Dos contatos que chegaram pelo Instagram e WhatsApp na semana passada, quantos viraram cotação e quantos fecharam?',
  o_que_conta: ['quantos viraram cotação', 'quantos fecharam (e valor aproximado)', 'motivo de não avançar'], responder_para: 'fred', idempotency_key: 'fred:verzelo:retorno:20261125',
};

Deno.test('2.49 semana: mesmo assunto já respondido na semana não vai ao cliente; o agente recebe a resposta guardada', async () => {
  const m = memoria({ slug: 'intermediador', jev: () => ({ relacao: 'responde', itens: [0.9, 0.9, 0.9] }) });
  await intermediadorPedir(RETORNO, ctx(), m.porta);
  const r0 = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  await intermediadorEnvioFeito({ envio_id: r0.envios[0].envio_id, resultado: 'enviado', message_id: '3EB0PERGUNTA' }, ctx(), m.porta);
  m.avancar(5);
  m.cliente(MARCADA, 'Foram 6 contatos, 2 pediram orçamento e fechamos 1 de R$ 900. O resto achou caro.');
  await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  assertEquals(m.assuntos[0].estado, 'respondido');
  // Dois dias depois outro agente pede o mesmo, com outras palavras.
  m.avancar(2 * 24 * 60);
  m.setMesmoAssunto(() => ({ choice: 'a0', confidence: 0.93 }));
  const r = await intermediadorPedir({ ...RETORNO, tema: 'leads da semana', pergunta: 'Quantos leads fecharam semana passada?', idempotency_key: 'jori:verzelo:leads:20261127' }, ctx(), m.porta) as Record<string, unknown>;
  assertEquals(r.ja_respondido_na_semana, true);
  assertEquals(m.assuntos.length, 1);
  assert(JSON.stringify(r.resposta).includes('fechamos 1 de R$ 900'));
  // O Jev leu o pedido novo e os da semana; nunca o número de ninguém.
  assert(JSON.stringify(m.jevSemana[0]).includes('leads da semana') && !JSON.stringify(m.jevSemana[0]).includes(MARCADA));
});

Deno.test('2.49 semana: pedido igual a um que está na fila junta os pontos; assunto diferente abre normal', async () => {
  const m = memoria({ slug: 'intermediador' });
  await intermediadorPedir(RETORNO, ctx(), m.porta);
  m.setMesmoAssunto(() => ({ choice: 'a0', confidence: 0.9 }));
  const j = await intermediadorPedir({ ...RETORNO, o_que_conta: ['quantos viraram cotação', 'de onde vieram os contatos'], contexto: 'O CRM tem 6 leads marcados.', idempotency_key: 'jori:verzelo:retorno2' }, ctx(), m.porta) as Record<string, unknown>;
  assertEquals(j.juntado, true);
  assertEquals(m.assuntos.length, 1);
  assertEquals(m.assuntos[0].o_que_conta, ['quantos viraram cotação', 'quantos fecharam (e valor aproximado)', 'motivo de não avançar', 'de onde vieram os contatos']);
  assert(String(m.assuntos[0].contexto).includes('6 leads'));
  // Na dúvida (confiança baixa) ou "nenhum", abre o pedido novo.
  m.setMesmoAssunto(() => ({ choice: 'a0', confidence: 0.4 }));
  await intermediadorPedir({ ...PEDIDO, idempotency_key: 'fred:verzelo:horario:2' }, ctx(), m.porta);
  m.setMesmoAssunto(() => ({ choice: 'nenhum', confidence: 0.95 }));
  await intermediadorPedir({ ...PEDIDO, tema: 'fotos', pergunta: 'Podem mandar duas fotos da fachada?', o_que_conta: ['fotos'], idempotency_key: 'fred:verzelo:fotos:2' }, ctx(), m.porta);
  assertEquals(m.assuntos.length, 3);
});

Deno.test('2.49 semana: já perguntado e sem resposta (vencido) não é perguntado de novo na mesma semana', async () => {
  const m = memoria({ slug: 'intermediador' });
  await intermediadorPedir(RETORNO, ctx(), m.porta);
  m.assuntos[0].estado = 'vencido';
  m.setMesmoAssunto(() => ({ choice: 'a0', confidence: 0.88 }));
  const r = await intermediadorPedir({ ...RETORNO, idempotency_key: 'fred:verzelo:retorno:de-novo' }, ctx(), m.porta) as Record<string, unknown>;
  assertEquals(r.ja_perguntado_na_semana, true);
  assertEquals(m.assuntos.length, 1);
});

Deno.test('2.49 memória: resultado que fecha vai ao cérebro (semana, números, fonte) e ao agente; o escritor lembra na semana seguinte', async () => {
  const m = memoria({ slug: 'intermediador', jev: () => ({ relacao: 'responde', itens: [0.9, 0.9, 0.9] }) });
  m.setEhResultado(0.95);
  await intermediadorPedir(RETORNO, ctx(), m.porta);
  const r0 = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  await intermediadorEnvioFeito({ envio_id: r0.envios[0].envio_id, resultado: 'enviado', message_id: '3EB0PERGUNTA' }, ctx(), m.porta);
  m.avancar(5);
  m.cliente(MARCADA, 'Foram 6 contatos, 2 pediram orçamento e fechamos 1 de R$ 900. O resto achou caro.');
  m.setEscritor((u) => u.includes('anota o resultado comercial') || u.includes('Conversa (mais antigas primeiro)')
    ? '{"contatos": 6, "cotacoes": 2, "fechamentos": 1, "valor": 900, "motivo": "acharam caro", "resumo": "6 contatos, 2 orçamentos e 1 serviço fechado de R$ 900; o resto achou caro."}'
    : u.includes('Feche agradecendo') ? 'Valeu! Anotado aqui.' : 'Oi @{pessoa}, tudo certo? Vocês atendem dia 24?\n///\nE até que horas?');
  const r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta); // fecha e registra o resultado
  assertEquals(m.assuntos[0].estado, 'respondido');
  assertEquals(r.feito.resultado_da_semana, 1);
  const nota = m.cerebro[0] as { area: string; texto: string; evidencia: string };
  assertEquals(nota.area, 'ads');
  assertEquals(nota.texto, 'Resultado da semana de 16/11 a 22/11 (contatos 6; cotações 2; fechamentos 1; valor R$ 900; motivo: acharam caro): 6 contatos, 2 orçamentos e 1 serviço fechado de R$ 900; o resto achou caro.');
  assert(nota.evidencia.startsWith('Grupo de WhatsApp, 2026-11-25'));
  // O agente vê o resultado de cada semana no _estado.
  const est = await intermediadorEstado({ client_id: CLIENTE }, ctx(), m.porta) as { resultados_das_semanas: Record<string, unknown>[] };
  assertEquals(est.resultados_das_semanas[0].fechamentos, 1);
  assertEquals(est.resultados_das_semanas[0].fonte, 'grupo');
  // Não registra duas vezes.
  assertEquals((await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta)).feito.resultado_da_semana, undefined);
  // Na semana seguinte, a pergunta nova recebe o que o cliente contou (para escrever como gente lembra).
  m.avancar(7 * 24 * 60);
  const novo = await intermediadorPedir({ ...RETORNO, idempotency_key: 'fred:verzelo:retorno:20261202' }, ctx(), m.porta) as Record<string, unknown>;
  assertEquals((novo.ultimo_resultado_do_cliente as Record<string, unknown>).cotacoes, 2);
  await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  const pedidoAoEscritor = m.escritas.filter((u) => u.includes('Tarefa: Escreva as mensagens que abrem')).pop()!;
  assert(pedidoAoEscritor.includes('O que o cliente contou da última vez') && pedidoAoEscritor.includes('semana de 16/11 a 22/11'));
});

Deno.test('2.49 memória: assunto que não é de resultado não vai ao cérebro', async () => {
  const m = memoria({ slug: 'intermediador' });
  m.setEhResultado(0.1);
  await perguntar(m);
  m.avancar(5);
  m.cliente(MARCADA, 'Abre sim, até 12h');
  const r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  assertEquals(r.feito.nao_e_resultado, 1);
  assertEquals(m.cerebro.length, 0);
});

Deno.test('2.49 antes de perguntar: o Jev também lê as respostas da semana e o cérebro do cliente', async () => {
  const m = memoria({ slug: 'intermediador' });
  m.setMemoria(['Resultado da semana de 23/11 a 29/11: nenhuma reserva fechada; só cotações para janeiro.']);
  await intermediadorPedir(RETORNO, ctx(), m.porta);
  m.setPreJev(() => ({ itens: [0.9, 0.9, 0.9] }));
  const r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  // Nenhuma mensagem no grupo, mas o cérebro já tinha a resposta: nada vai ao cliente.
  assertEquals(r.envios.length, 0);
  assertEquals(m.assuntos[0].estado, 'respondido');
  assert(JSON.stringify(m.preChecagens[0]).includes('nenhuma reserva fechada'));
});

Deno.test('2.49 caso Casa dos Assados (30/11): a tabela do cardápio com marcação do assistente não fecha o retorno da semana', async () => {
  // Notas reais: relação outro_assunto, humano 0,83 (o Jev via o Almir como "outra pessoa do cliente").
  const m = memoria({ slug: 'intermediador', jev: () => ({ relacao: 'outro_assunto', itens: [0.03, 0.03, 0.03], humano: 0.83 }) });
  await intermediadorPedir(RETORNO, ctx(), m.porta);
  const r0 = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  await intermediadorEnvioFeito({ envio_id: r0.envios[0].envio_id, resultado: 'enviado', message_id: '3EB0PERGUNTA' }, ctx(), m.porta);
  m.avancar(10);
  const almir = (id: string, texto: string) => m.mensagens.push({ id, remetente: '554198848435', remetente_nome: 'Almir B. Bueno', papel: 'agencia', tipo: 'texto', texto, transcricao: null, transcricao_status: 'nao_aplicavel', descricao_midia: null, resposta_a: null, occurred_at: new Date(QUARTA_10H + 8 * 60_000).toISOString(), received_at: new Date(QUARTA_10H + 10 * 60_000).toISOString() });
  almir('T1', 'Ajustes de valores\n\nFraldinha R$ 129,00\nMaminha R$ 135,00\nFrango c/ recheio 65');
  almir('T2', 'Confere os valores minha querida?');
  almir('T3', '@251990663757916 segue os valores correto pra atualizar o cardápio time');
  const r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  const doAssunto = m.assuntos.find((a) => a.tema === RETORNO.tema)!;
  assertEquals(doAssunto.estado, 'esperando');
  assert(!r.envios.some((e) => e.tipo === 'humano' || (e.tipo === 'aviso_dono' && e.texto.includes(RETORNO.tema))));
  // A marcação não entra no assunto (ela tem o caminho dela); o Jev vê o Almir como agência, não como cliente.
  assert(!doAssunto.ouvidas.some((o) => o.texto.includes('@251990663757916')));
  assert(JSON.stringify(m.jevChamadas[0]).includes('Almir (agência'));
});

Deno.test('2.49 alçada: cliente marca pedindo trabalho: anota, avisa o time e no máximo um ok; nada de responder o pedido', async () => {
  const m = memoria({ slug: 'intermediador' });
  m.setIntencao({ intencao: 'pedir_trabalho', humano: 0.2, alcada: 0.1 });
  m.setEscritor((u) => {
    assert(u.includes('NÃO é da sua alçada'));
    return PLANO({ fatos: [{ texto: 'Preços novos do cardápio: Fraldinha R$ 129,00; Maminha R$ 135,00', area: 'arte', categoria: 'ajuste' }], recado_ao_time: 'Atualizar o cardápio com os preços novos que a cliente mandou.', resposta: 'Anotado, o time já vai ver isso 👍' });
  });
  m.marcar('@251990663757916 segue os valores corretos pra atualizar o cardápio\nFraldinha R$ 129,00\nMaminha R$ 135,00', { papel: 'cliente_equipe', remetente: MARCADA, remetente_nome: 'Carla Souza' });
  const r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  assertEquals(r.feito.mencao_fora_da_alcada, 1);
  assertEquals(m.cerebro.length, 1);
  assertEquals(m.salas.length, 1);
  assertEquals(r.envios.filter((e) => e.tipo === 'mencao').map((e) => e.texto), ['Anotado, o time já vai ver isso 👍']);
  assertEquals(r.envios.filter((e) => e.destino === 'dono').length, 0);
});

Deno.test('2.49 alçada: pergunta do cliente ao assistente só é respondida com nota alta; na dúvida encaminha e só avisa que recebeu', async () => {
  const m = memoria({ slug: 'intermediador' });
  m.setIntencao({ intencao: 'responder', humano: 0.3, alcada: 0.65 });
  m.setEscritor((u) => { assert(u.includes('NÃO é da sua alçada')); return PLANO({ recado_ao_time: 'A cliente perguntou quando sai a campanha nova.', resposta: null }); });
  m.marcar('@251990663757916 quando vocês vão subir a campanha nova?', { papel: 'cliente_equipe', remetente: MARCADA, remetente_nome: 'Carla Souza' });
  const r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  // 2.52: não responde o conteúdo, mas o cliente sabe que chegou ao time.
  assertEquals(r.envios.filter((e) => e.destino === 'grupo').map((e) => e.texto), ['Recebi! Já passei pro time 👍']);
  assertEquals(m.salas.length, 1);
  // Com nota alta de alçada (algo que a conversa responde), responde.
  const m2 = memoria({ slug: 'intermediador' });
  m2.setIntencao({ intencao: 'responder', humano: 0.05, alcada: 0.92 });
  m2.setEscritor((u) => { assert(!u.includes('NÃO é da sua alçada')); return PLANO({ resposta: 'É pro post de fim de ano que sai semana que vem.' }); });
  m2.marcar('@251990663757916 isso é pra qual post?', { papel: 'cliente_equipe', remetente: MARCADA, remetente_nome: 'Carla Souza' });
  const r2 = await intermediadorRodada({ modo: 'grupos' }, ctx(), m2.porta);
  assertEquals(r2.envios.filter((e) => e.tipo === 'mencao').length, 1);
});

Deno.test('2.49 alçada no assunto: pergunta do cliente fora da alçada vai ao agente que pediu, sem resposta de conteúdo no grupo', async () => {
  const m = memoria({ slug: 'intermediador', jev: () => ({ relacao: 'pergunta_ao_assistente', itens: [0.1, 0.1], humano: 0.3, alcada: 0.5 }) });
  await perguntar(m);
  m.avancar(5);
  m.cliente(MARCADA, 'Vocês conseguem mudar a arte de ontem antes?');
  const r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  assertEquals(m.consultas.length, 1);
  assertEquals(r.envios.filter((e) => e.tipo === 'resposta').length, 0);
  assert(!m.escritas.some((u) => u.includes('O cliente perguntou algo a você')));
});

Deno.test('2.49 alçada: pedido de trabalho do cliente no meio de outro assunto: calado no grupo, recado na sala Clientes, assunto segue aberto', async () => {
  const m = memoria({ slug: 'intermediador', jev: () => ({ relacao: 'outro_assunto', itens: [0.02, 0.02], humano: 0.51, alcada: 0.03 }) });
  await perguntar(m);
  m.avancar(5);
  m.cliente(MARCADA, 'Antes disso, vocês conseguem mudar a arte de ontem? Quero com o preço novo da formatação');
  const r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  assertEquals(r.feito.avisou_time, 1);
  assertEquals(r.envios.length, 0);
  assertEquals(m.salas.length, 1);
  assert(m.salas[0].texto.includes('mudar a arte de ontem'));
  assertEquals(m.assuntos[0].estado, 'esperando');
});

Deno.test('2.49.1: não pergunta ao cliente se uma peça nossa é dele (caso Softy, cozinha grafite feita com IA)', async () => {
  const m = memoria({ slug: 'fred' });
  m.setPecaDaAgencia(0.93);
  await assertRejects(() => intermediadorPedir({ ...PEDIDO, tema: 'cozinha grafite do reel de maio de 2024', pergunta: 'A cozinha grafite do reel de maio de 2024 foi um projeto feito pela Softy?', o_que_conta: ['se a cozinha foi feita pela Softy'], idempotency_key: 'fred:softy:grafite' }, ctx(), m.porta), Error, 'peça nossa');
  assertEquals(m.assuntos.length, 0);
  // Pedir material novo continua valendo.
  m.setPecaDaAgencia(0.08);
  await intermediadorPedir({ ...PEDIDO, idempotency_key: 'fred:softy:fotos' }, ctx(), m.porta);
  assertEquals(m.assuntos.length, 1);
});

// ─── 2.52 (03/12): atende quem chama, foto, pesquisa e nunca o vácuo ────
const DO_CLIENTE = { papel: 'cliente_equipe', remetente: MARCADA, remetente_nome: 'Carla Souza' };
const FOTO = { id: '99999999-9999-4999-8999-999999999999', nome: 'poda.jpg', descricao: 'Enviado por Thiélo no grupo de WhatsApp: pessoa de blusa verde no alto da árvore', criada_em: '2026-11-26' };

Deno.test('2.52 caso Verzelo: "consegue me mandar aqui" no meio do assunto manda a foto e o assunto segue aberto', async () => {
  const m = memoria({ slug: 'intermediador', jev: () => ({ relacao: 'pergunta_ao_assistente', itens: [0.1, 0.1], alcada: 0.5 }) });
  m.fotos.push(FOTO); m.setPedido({ pedido: 'foto' }); m.setFoto('f0');
  await perguntar(m); m.avancar(5);
  m.cliente(MARCADA, 'Não tô conseguindo acha aqui, consegue me mandar aqui por favor');
  const r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  const e = r.envios.find((x) => x.tipo === 'mencao') as { foto?: { url: string }; texto: string };
  assert(e.foto?.url); assertEquals(m.assuntos[0].estado, 'esperando');
  // Não manda duas vezes.
  await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  assertEquals(m.envios.filter((x) => x.tipo === 'mencao').length, 1);
});

Deno.test('2.52 foto sem certeza: não manda nenhuma, pede ao time e o cliente fica sabendo', async () => {
  const m = memoria({ slug: 'intermediador' });
  m.fotos.push(FOTO); m.setPedido({ pedido: 'foto' }); m.setFoto('f0', 0.6);
  m.marcar('@251990663757916 me manda aquela foto?', DO_CLIENTE);
  const r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  assertEquals(r.envios.map((x) => [x.tipo, 'foto' in x]), [['mencao', false]]);
  assertEquals(m.salas.length, 1);
});

Deno.test('2.52 pesquisa: responde com a fonte; sem fonte não inventa e passa ao time', async () => {
  const m = memoria({ slug: 'intermediador' });
  m.setPedido({ pedido: 'pesquisa' });
  m.setAchado({ texto: 'O valor previsto no orçamento de 2027 é R$ 1.741.\n///\nAinda pode mudar até o decreto.', fontes: [{ url: 'https://www.camara.leg.br/noticias/1' }] });
  m.marcar('@251990663757916 qual o salário mínimo previsto pra 2027?', DO_CLIENTE);
  const r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  assert(r.envios[0].texto.endsWith('Fonte: camara.leg.br'));
  const m2 = memoria({ slug: 'intermediador' });
  m2.setPedido({ pedido: 'pesquisa' }); m2.setAchado({ texto: 'Acho que é R$ 1.800.', fontes: [] });
  m2.marcar('@251990663757916 qual o salário mínimo previsto pra 2027?', DO_CLIENTE);
  const r2 = await intermediadorRodada({ modo: 'grupos' }, ctx(), m2.porta);
  assert(!r2.envios[0].texto.includes('1.800')); assertEquals(m2.salas.length, 1);
});

Deno.test('2.52 caso Stop: "não gostei, consegue fazer outra arte?" vai ao time e o cliente recebe retorno', async () => {
  const m = memoria({ slug: 'intermediador', jev: () => ({ relacao: 'responde', itens: [0.2, 0.2], humano: 0.9 }) });
  m.setPedido({ pedido: 'trabalho' });
  await perguntar(m); m.avancar(5);
  m.cliente(MARCADA, 'Esse eu não gostei aceriq, consegue fazer outra arte?', { resposta_a: '3EB0PERGUNTA' });
  const r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  assertEquals(r.envios.map((x) => `${x.tipo}:${x.destino}`), ['mencao:grupo']);
  assertEquals(m.salas.length, 1); assertEquals(m.assuntos[0].estado, 'respondido_em_parte');
});

Deno.test('2.52 caso SKC: pergunta do Almir ao cliente não vira "já volto com a resposta"', async () => {
  const m = memoria({ slug: 'intermediador', jev: () => ({ relacao: 'pergunta_ao_assistente', itens: [0.1, 0.1], alcada: 0.3 }) });
  await perguntar(m); m.avancar(5);
  m.cliente('554198848435', 'Qual a ideia quando fala em adaptar?', { papel: 'agencia', remetente_nome: 'Almir B. Bueno' });
  const r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  assertEquals(r.envios.length, 0); assertEquals(m.consultas.length, 0); assertEquals(m.assuntos[0].estado, 'esperando');
});

Deno.test('2.52 nunca no vácuo: texto recusado pela conferência vira retorno mínimo, com o recado já feito', async () => {
  const m = memoria({ slug: 'intermediador' });
  m.setIntencao({ intencao: 'pedir_trabalho', alcada: 0.1 }); m.setPedido({ pedido: 'trabalho' });
  m.setConferencia(() => ({ promete: 0.9 }));
  m.setEscritor(() => PLANO({ recado_ao_time: 'Refazer a arte.', resposta: 'Amanhã cedo te entrego!' }));
  m.marcar('@251990663757916 refaz essa arte?', DO_CLIENTE);
  const r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  assertEquals(r.envios.map((x) => x.texto), ['Recebi! Já passei pro time 👍']);
});

Deno.test('2.52 pontual: "Top" citando o post e nome da agência sem pedido ficam em silêncio', async () => {
  const m = memoria({ slug: 'intermediador' });
  m.setPedido({ pedido: 'nada' }); m.marcar('Top', { ...DO_CLIENTE, gatilho: 'citou', resposta_a: 'POST1' });
  assertEquals((await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta)).envios.length, 0);
  const m2 = memoria({ slug: 'intermediador' });
  m2.setPedido({ pedido: 'trabalho', para_ele: 0.4 }); m2.marcar('o pessoal da Aceleriq vem amanhã', { ...DO_CLIENTE, gatilho: 'nome' });
  assertEquals((await intermediadorRodada({ modo: 'grupos' }, ctx(), m2.porta)).envios.length, 0);
});

Deno.test('2.52 citar a pergunta de um assunto aberto é do assunto (não responde duas vezes)', async () => {
  const m = memoria({ slug: 'intermediador' });
  await perguntar(m); m.avancar(5);
  m.marcar('Abre sim, até 12h', { ...DO_CLIENTE, gatilho: 'citou', resposta_a: '3EB0PERGUNTA' });
  await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  assertEquals(m.assuntos[0].estado, 'respondido'); assertEquals(m.mencoes[0].estado, 'antiga');
  assertEquals(m.envios.filter((x) => x.tipo === 'mencao').length, 0);
});

Deno.test('2.52 foto permitida: só do cliente, já vista ou vinda do grupo', () => {
  const f = { client_id: CLIENTE, mime_type: 'image/jpeg', size_bytes: 1000, visibility: 'approval', sensitivity: 'normal', status: 'ready', approval_status: 'approved', agency_approval_status: 'approved', archived_at: null, description: null };
  assert(fotoPermitida(f, CLIENTE));
  assert(fotoPermitida({ ...f, visibility: 'internal', agency_approval_status: 'not_requested', description: 'Enviado por Thiélo no grupo de WhatsApp em 26/11' }, CLIENTE));
  for (const x of [{ client_id: SEM_GRUPO }, { visibility: 'internal' }, { sensitivity: 'confidential' }, { approval_status: 'rejected' }, { agency_approval_status: 'pending' }, { mime_type: 'application/pdf' }, { size_bytes: 9_000_000 }, { archived_at: '2026-01-01' }]) assert(!fotoPermitida({ ...f, ...x }, CLIENTE), JSON.stringify(x));
});

// ─── 2.55.0: modos opcionais "continuar" e "integral" ───────────

const ROTEIRO = [
  'Djonatan, grava todas as cenas e falas. A edição é com a gente. Limpa a lente, grava na vertical em 1080p, usa luz natural de frente e testa imagem e voz por cinco segundos. Vídeo 1. Rotina. 1. Filma o que te ocupou e conta por que saiu mais tarde. 2. Filma o relógio, vira a câmera pro rosto e fala “Olha a hora que eu consegui sair hoje”. 3. Mostra a chegada: “Deu tempo. Por pouco, mas deu”. Se perdeu o horário, grava o final real.',
  'Vídeo 2. Humor. 1. Apoia o celular e grava sentado no banco com cara de concentração por três segundos. 2. Filma teu rosto de perto com a mesma expressão. Depois afasta o celular e grava o momento de levantar pra treinar. 3. Em lugar tranquilo grava as duas falas no mesmo tom sério: “Respira. Foca na próxima”. Faz uma pausa. “Será que eu tirei a roupa da máquina?”.',
].join('\n\n');

const CONTINUAR = {
  client_id: CLIENTE, tema: 'roteiro completo dos vídeos', pergunta: 'Mandar o roteiro completo dos vídeos, com falas e passo a passo.',
  modo: 'continuar', integral: ROTEIRO, quem_pediu: 'Atlas, via Fred, a pedido do Almir', a_pedido_do_dono: 'Manda os roteiros completos no grupo, sem marcar ninguém.',
  responder_para: 'fred', idempotency_key: 'fred:verzelo:roteiro:20261125',
};

Deno.test('continuar integral: sai sem esperar o cliente, sem marcar, completo e sem repetir o que já saiu', async () => {
  const m = memoria({ slug: 'intermediador' });
  await perguntar(m); // um assunto do fluxo de sempre já está esperando no mesmo grupo
  // O resumo já tinha saído; uma parte do roteiro também (igual, só com pontuação diferente).
  m.mensagens.push({ id: 'BOT1', remetente: '554197483429', remetente_nome: 'Aceleriq', papel: 'bot', tipo: 'texto', texto: 'Vídeo 2 Humor 1 Apoia o celular e grava sentado no banco com cara de concentração por três segundos', transcricao: null, transcricao_status: 'nao_aplicavel', descricao_midia: null, resposta_a: null, occurred_at: new Date(QUARTA_10H).toISOString(), received_at: new Date(QUARTA_10H).toISOString() });
  const r = await intermediadorPedir(CONTINUAR, ctx(), m.porta);
  assertEquals(r.estado, 'na_fila');
  assertEquals((r as { modo?: string }).modo, 'continuar');
  assertEquals((r as { origem?: { quem_pediu: string } }).origem?.quem_pediu, 'Atlas, via Fred, a pedido do Almir');
  const escritasAntes = m.escritas.length;
  const rodada = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  const cont = rodada.envios.filter((e) => e.tipo === 'continuacao');
  assert(cont.length >= 1);
  assertEquals(m.escritas.length, escritasAntes, 'o integral não passa pelo escritor');
  const tudo = cont.map((e) => e.texto).join(PARTE);
  assert(!tudo.includes('@'), 'ninguém marcado');
  assert(cont.every((e) => e.mencoes.length === 0));
  assert(tudo.includes('“Olha a hora que eu consegui sair hoje”'));
  assert(tudo.includes('2. Filma o relógio, vira a câmera pro rosto'));
  assert(tudo.includes('“Será que eu tirei a roupa da máquina?”'));
  assert(cont.every((e) => e.texto.split(PARTE).length <= 3 && e.texto.length <= 1500));
  // O assunto de sempre continua esperando a resposta do cliente.
  assertEquals(m.assuntos.find((a) => a.modo !== 'continuar')!.estado, 'esperando');
  const ids: string[] = [];
  for (const [i, e] of cont.entries()) {
    const partes = e.texto.split(PARTE).map((_, k) => `3EBCONT${i}${k}`);
    ids.push(...partes);
    await intermediadorEnvioFeito({ envio_id: e.envio_id, resultado: 'enviado', message_id: partes[partes.length - 1], ...(partes.length > 1 ? { message_ids: partes } : {}) }, ctx(), m.porta);
  }
  const a = m.assuntos.find((x) => x.modo === 'continuar')!;
  assertEquals(a.estado, 'entregue');
  assertEquals((a.resposta as { message_ids: string[] }).message_ids, ids);
  const dev = m.devolvidas.at(-1)!;
  assert(dev.texto.includes('saiu no grupo') && dev.texto.includes(ids[0]));
  // Rodada seguinte não manda de novo.
  const outra = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  assertEquals(outra.envios.filter((e) => e.tipo === 'continuacao').length, 0);
});

Deno.test('continuar integral: a parte que já saiu igual no grupo não vai de novo', async () => {
  const m = memoria({ slug: 'intermediador' });
  m.cliente(MARCADA, 'blz');
  m.mensagens.push({ id: 'BOT2', remetente: '554197483429', remetente_nome: 'Aceleriq', papel: 'bot', tipo: 'texto', texto: 'Vídeo 2. Humor.\n1. Apoia o celular e grava sentado no banco com cara de concentração por três segundos.\n2. Filma teu rosto de perto com a mesma expressão. Depois afasta o celular e grava o momento de levantar pra treinar.\n3. Em lugar tranquilo grava as duas falas no mesmo tom sério: “Respira. Foca na próxima”. Faz uma pausa. “Será que eu tirei a roupa da máquina?”.', transcricao: null, transcricao_status: 'nao_aplicavel', descricao_midia: null, resposta_a: null, occurred_at: new Date(QUARTA_10H - 60_000).toISOString(), received_at: new Date(QUARTA_10H - 60_000).toISOString() });
  await intermediadorPedir(CONTINUAR, ctx(), m.porta);
  const r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  const tudo = r.envios.filter((e) => e.tipo === 'continuacao').map((e) => e.texto).join(PARTE);
  assert(tudo.includes('Vídeo 1. Rotina.'));
  assert(!tudo.includes('Vídeo 2. Humor.'));
});

Deno.test('continuar sem integral: escritor recebe a tarefa de continuar, sem menção; com marcar, marca', async () => {
  const m = memoria({ slug: 'intermediador' });
  m.cliente(MARCADA, 'Beleza, vou ver isso');
  m.setEscritor((u) => (u.includes('continuar esta conversa agora') ? 'E já deixa separado o vídeo da fachada também.' : null));
  await intermediadorPedir({ ...CONTINUAR, integral: undefined, pergunta: 'Pedir também o vídeo da fachada.' }, ctx(), m.porta);
  const r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  const e = r.envios.find((x) => x.tipo === 'continuacao')!;
  assertEquals(e.texto, 'E já deixa separado o vídeo da fachada também.');
  assertEquals(e.mencoes, []);

  const m2 = memoria({ slug: 'intermediador' });
  m2.cliente(MARCADA, 'Beleza, vou ver isso');
  m2.setEscritor((u) => (u.includes('continuar esta conversa agora') ? 'E já deixa separado o vídeo da fachada também.' : null));
  await intermediadorPedir({ ...CONTINUAR, integral: undefined, pergunta: 'Pedir também o vídeo da fachada.', marcar: 'Carla', idempotency_key: 'fred:verzelo:fachada:1' }, ctx(), m2.porta);
  const r2 = await intermediadorRodada({ modo: 'grupos' }, ctx(), m2.porta);
  const e2 = r2.envios.find((x) => x.tipo === 'continuacao')!;
  assertEquals(e2.mencoes, [`${MARCADA}@s.whatsapp.net`]);
  assert(e2.texto.startsWith(`@${MARCADA} `));
});

Deno.test('continuar: só com pedido explícito; fluxo de sempre exige o_que_conta; travas e horário valem', async () => {
  const m = memoria({ slug: 'intermediador' });
  const { o_que_conta: _o, ...semPontos } = PEDIDO;
  await assertRejects(() => intermediadorPedir(semPontos, ctx(), m.porta));
  await assertRejects(() => intermediadorPedir({ ...PEDIDO, integral: 'Roteiro completo aqui.' }, ctx(), m.porta));
  await assertRejects(() => intermediadorPedir({ ...CONTINUAR, integral: 'O orçamento da gravação fica em R$ 500.' }, ctx(), m.porta));
  await assertRejects(() => intermediadorPedir({ ...CONTINUAR, integral: 'Veja em https://exemplo.com' }, ctx(), m.porta));
  // 22h em São Paulo: fica para o dia seguinte.
  m.avancar(12 * 60);
  await intermediadorPedir(CONTINUAR, ctx(), m.porta);
  const r = await intermediadorRodada({ modo: 'grupos' }, ctx(), m.porta);
  assertEquals(r.envios.filter((e) => e.tipo === 'continuacao').length, 0);
  assertEquals(r.feito.continuacao_fora_do_horario, 1);
});

Deno.test('fila do Nexo: operador diferente, origem ausente e flag desligada não abrem assunto', async () => {
  const pedido = {...PEDIDO,modo:'fila',origem:'nexo_acq_11'};
  const m=memoria({slug:'nexo'});
  await assertRejects(()=>intermediadorPedir(pedido,ctx(),memoria().porta),Error,'Nexo');
  await assertRejects(()=>intermediadorPedir({...pedido,origem:undefined},ctx(),m.porta));
  await assertRejects(()=>intermediadorPedir(pedido,ctx(),m.porta),Error,'ligada');
  assertEquals(await m.porta.assuntos({}),[]);
});

Deno.test('rodada com fila simulada: duas retiradas simultâneas entregam uma vez e aprovação cancela antes da ponte', async () => {
  for (const pendente of [true,false]) {
    const m=memoria({slug:'intermediador'});
    const e=await m.porta.criarEnvio({tipo:'lembrete_aprovacao',assunto_id:null,client_id:CLIENTE,group_id:GRUPO,grupo_nome:'Teste',texto:'Teste sintético',texto_previa:'Teste sintético',destino:'grupo',mencoes:[]});
    let retirado=false;
    const fila = {
      gruposComFila:async()=>[], agora:m.porta.agora, pecasPendentes:async()=>[],
      comunsDeHoje:async()=>new Map(), envioDaPecaValido:async()=>pendente,
      retirar:async()=>{ if(retirado)return false; retirado=true; return true; },
    } as unknown as import('./intermediador-fila-banco.ts').PortaDaFilaReal;
    const rodar=()=>intermediadorRodada({modo:'grupos'},ctx(),m.porta,()=>fila,true);
    const resultados=await Promise.all([rodar(),rodar()]);
    assertEquals(resultados.flatMap(r=>r.envios).length,pendente?1:0);
    assertEquals((await m.porta.envio(e!.id))?.estado,pendente?'pendente':'cancelado');
  }
});
