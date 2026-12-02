import { assert, assertEquals, assertRejects } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import type { AuthContext } from '../../_shared/mcp-auth.ts';
import {
  aprovacoesRecentesPorPost,
  type ArquivoRaiz,
  bloqueioDasPublicacoes,
  type EventoDeDecisao,
  instanteEmBrasilia,
  janelaDasUltimasHoras,
  type PortaDasAprovacoes,
  type PostDaAprovacao,
  type PublicacaoDoPost,
  ultimaDecisaoPorArquivo,
} from './aprovacoes-recentes.ts';

const C1 = 'bad69252-05ad-4b80-ab76-4a0e9fd3c314';
const C2 = 'eb1270a5-4d9e-4c67-bb17-e25fa12ada34';
const PROJETO = '11111111-2222-4333-8444-555555555555';
// Quarta, 02/12/2026, 10h de Brasília.
const AGORA = Date.parse('2026-12-02T13:00:00Z');

const ctx = (clientes: string[] | null): AuthContext => ({
  keyId: 'k', keyName: 'teste', scopes: ['editorial:read'], origin: null,
  dataScope: { unrestricted: clientes === null, clientIds: clientes ?? [], principalUserId: null, source: 'api_key' },
});

const arquivo = (id: string, extra: Partial<ArquivoRaiz> = {}): ArquivoRaiz => ({
  id, client_id: C1, parent_file_id: null, archived_at: null, status: 'ready', agency_approval_status: 'approved',
  locked_at: '2026-12-02T03:00:00Z', visibility: 'approval', approval_status: 'approved', client_decided_at: '2026-12-02T03:00:00Z', ...extra,
});
const post = (n: number, extra: Partial<PostDaAprovacao> = {}): PostDaAprovacao => ({
  id: `p${n}`, project_id: PROJETO, primary_file_id: `f${n}`, title: `Post ${n}`, content_type: 'carousel', production_status: 'ready', ...extra,
});
const pub = (id: string, postId: string, status: string, extra: Partial<PublicacaoDoPost> = {}): PublicacaoDoPost => ({
  id, post_id: postId, status, scheduled_at: null, published_at: null, ...extra,
});
const ev = (fileId: string, tipo: string, quando: string): EventoDeDecisao => ({ file_id: fileId, event_type: tipo, created_at: quando });

const EVENTOS: EventoDeDecisao[] = [
  ev('f1', 'client_approved', '2026-12-02T12:00:00Z'),
  ev('f8', 'client_approved', '2026-12-02T11:00:00Z'),
  ev('f2', 'client_approved', '2026-12-02T10:00:00Z'),
  ev('f3', 'client_approved', '2026-12-02T09:00:00Z'),
  // 30 horas atrás: aprovação antiga de um arquivo que segue aprovado hoje.
  ev('f4', 'client_approved', '2026-12-01T07:00:00Z'),
  ev('f5', 'client_approved', '2026-12-02T08:00:00Z'),
  ev('f5', 'client_rejected', '2026-12-02T08:30:00Z'),
  ev('f6', 'client_approved', '2026-12-02T07:00:00Z'),
  ev('f7', 'client_approved', '2026-12-02T06:00:00Z'),
  ev('f9', 'client_approved', '2026-12-02T05:00:00Z'),
  ev('f10', 'client_approved', '2026-12-02T04:00:00Z'),
  ev('f11', 'client_approved_offline', '2026-12-02T12:30:00Z'),
  ev('f12', 'client_approved', '2026-12-02T03:00:00Z'),
];
const ARQUIVOS = [
  ...[1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12].map((n) => arquivo(`f${n}`)),
  arquivo('f9', { archived_at: '2026-12-02T06:00:00Z' }),
];
// f10 não é arquivo principal de nenhum post.
const POSTS = [1, 2, 3, 4, 6, 7, 8, 9, 11, 12].map((n) => post(n));
const PUBLICACOES = [
  pub('u2', 'p2', 'scheduled', { scheduled_at: '2026-12-05T14:30:00Z' }),
  pub('u3', 'p3', 'published', { scheduled_at: '2026-12-02T09:30:00Z', published_at: '2026-12-02T09:31:00Z' }),
  pub('u6', 'p6', 'cancelled'),
  pub('u8', 'p8', 'planned'),
  pub('u8c', 'p8', 'cancelled'),
  pub('u12', 'p12', 'failed'),
];

type Chamadas = { clientes: string[]; eventos: Array<Record<string, unknown>>; ordem: string[] };

function porta(chamadas: Chamadas = { clientes: [], eventos: [], ordem: [] }, projetoOk = true): PortaDasAprovacoes {
  const visto = (nome: string, clientId: string) => { chamadas.ordem.push(nome); chamadas.clientes.push(clientId); };
  return {
    agora: () => AGORA,
    projetoDoCliente: (clientId) => { visto('projeto', clientId); return Promise.resolve(projetoOk); },
    eventos: (a) => {
      visto('eventos', a.clientId);
      chamadas.eventos.push(a);
      // O banco de mentira respeita a janela e os tipos, como a consulta real.
      return Promise.resolve(EVENTOS.filter((e) => a.tipos.includes(e.event_type) && Date.parse(e.created_at) >= Date.parse(a.desdeIso) && Date.parse(e.created_at) <= Date.parse(a.ateIso)));
    },
    arquivos: (clientId, ids) => { visto('arquivos', clientId); return Promise.resolve(ARQUIVOS.filter((f) => ids.includes(f.id))); },
    posts: (clientId, fileIds, projectId) => {
      visto('posts', clientId);
      return Promise.resolve(POSTS.filter((p) => fileIds.includes(String(p.primary_file_id)) && (!projectId || p.project_id === projectId)));
    },
    publicacoes: (clientId, postIds) => { visto('publicacoes', clientId); return Promise.resolve(PUBLICACOES.filter((p) => postIds.includes(p.post_id))); },
    arquivosNaFila: (clientId, fileIds) => { visto('fila', clientId); return Promise.resolve(['f7'].filter((f) => fileIds.includes(f))); },
  };
}

type Saida = Awaited<ReturnType<typeof aprovacoesRecentesPorPost>>;
const ids = (r: Saida) => r.items.map((i) => i.post_id);

Deno.test('janela: últimas N horas são instantes absolutos, escritos em UTC e em Brasília', () => {
  assertEquals(janelaDasUltimasHoras(AGORA, 24), {
    horas: 24,
    desde_utc: '2026-12-01T13:00:00.000Z',
    ate_utc: '2026-12-02T13:00:00.000Z',
    desde_brt: '2026-12-01T10:00:00-03:00',
    ate_brt: '2026-12-02T10:00:00-03:00',
    fuso: 'America/Sao_Paulo',
  });
  // 1h30 da madrugada em UTC ainda é o dia anterior em Brasília.
  assertEquals(instanteEmBrasilia(Date.parse('2026-12-02T01:30:15Z')), '2026-12-01T22:30:15-03:00');
  assertEquals(instanteEmBrasilia(Date.parse('2026-12-02T03:00:00Z')), '2026-12-02T00:00:00-03:00');
  // 3 horas e 26 horas: o tamanho da janela é o pedido, sem arredondar para o dia.
  assertEquals(janelaDasUltimasHoras(AGORA, 3).desde_utc, '2026-12-02T10:00:00.000Z');
  assertEquals(janelaDasUltimasHoras(AGORA, 26).desde_brt, '2026-12-01T08:00:00-03:00');
});

Deno.test('só entra aprovação do cliente em vigor, na janela, de post ainda sem agenda; a ordem é fixa', async () => {
  const chamadas: Chamadas = { clientes: [], eventos: [], ordem: [] };
  const r = await aprovacoesRecentesPorPost({ client_id: C1 }, ctx([C1]), porta(chamadas));
  assertEquals(ids(r), ['p1', 'p8']);
  assertEquals(r.order, 'approved_at desc, post_id asc');
  assertEquals([r.total, r.has_more, r.next_offset, r.limit, r.offset], [2, false, null, 25, 0]);
  assertEquals(r.items[0], {
    post_id: 'p1', title: 'Post 1', content_type: 'carousel', production_status: 'ready', project_id: PROJETO, root_file_id: 'f1',
    approval_status: 'approved', approval_event: 'client_approved',
    approved_at: '2026-12-02T12:00:00.000Z', approved_at_brt: '2026-12-02T09:00:00-03:00', publications: [],
  });
  // A planejada aparece (id, status e datas); a cancelada do mesmo post não.
  assertEquals(r.items[1].publications, [{ id: 'u8', status: 'planned', scheduled_at: null, published_at: null }]);
  // Quem ficou de fora, e por quê. A aprovação de 30 h atrás (f4) nem é contada: não está na janela.
  assertEquals(
    Object.fromEntries(Object.entries(r.fora_da_lista).map(([m, v]) => [m, v.quantos])),
    { aprovacao_nao_vigente: 1, decisao_posterior: 1, sem_post_ativo: 1, publicada: 1, agendada: 1, em_processamento: 1, com_falha: 1, so_cancelada: 1 },
  );
  assert(!ids(r).includes('p4'), 'aprovação antiga não vira aprovação nova');
  assert(!ids(r).includes('p6'), 'cancelamento não vira aprovação nova');
  assert(!ids(r).includes('p11'), 'aprovação registrada pela equipe só entra quando pedida');
  // A janela pedida ao banco é a das últimas 24 h, e toda consulta leva o cliente.
  assertEquals([chamadas.eventos[0].desdeIso, chamadas.eventos[0].ateIso], ['2026-12-01T13:00:00.000Z', '2026-12-02T13:00:00.000Z']);
  assert(chamadas.clientes.length >= 5 && chamadas.clientes.every((c) => c === C1));
  assertEquals(r.window.desde_brt, '2026-12-01T10:00:00-03:00');
  assertEquals(r.semantics.writes, 'none');
});

Deno.test('janela maior alcança a aprovação antiga; aprovação da equipe entra só com a opção', async () => {
  const r30 = await aprovacoesRecentesPorPost({ client_id: C1, horas: 31 }, ctx(null), porta());
  assertEquals(ids(r30), ['p1', 'p8', 'p4']);
  const comEquipe = await aprovacoesRecentesPorPost({ client_id: C1, incluir_registradas_pela_equipe: true }, ctx(null), porta());
  assertEquals(ids(comEquipe), ['p11', 'p1', 'p8']);
  assertEquals(comEquipe.items[0].approval_event, 'client_approved_offline');
  assertEquals(comEquipe.semantics.accepted_events, ['client_approved', 'client_approved_offline']);
});

Deno.test('paginação por limit e offset, sobre a lista já filtrada', async () => {
  const p1 = await aprovacoesRecentesPorPost({ client_id: C1, limit: 1 }, ctx(null), porta());
  assertEquals([ids(p1), p1.total, p1.has_more, p1.next_offset], [['p1'], 2, true, 1]);
  const p2 = await aprovacoesRecentesPorPost({ client_id: C1, limit: 1, offset: 1 }, ctx(null), porta());
  assertEquals([ids(p2), p2.total, p2.has_more, p2.next_offset], [['p8'], 2, false, null]);
  const fim = await aprovacoesRecentesPorPost({ client_id: C1, limit: 1, offset: 5 }, ctx(null), porta());
  assertEquals([ids(fim), fim.total], [[], 2]);
});

Deno.test('fronteira: cliente fora do escopo não chega ao banco; projeto de outro cliente é recusado', async () => {
  const chamadas: Chamadas = { clientes: [], eventos: [], ordem: [] };
  await assertRejects(() => aprovacoesRecentesPorPost({ client_id: C1 }, ctx([C2]), porta(chamadas)));
  assertEquals(chamadas.ordem, [], 'nenhuma leitura antes da fronteira do cliente');
  await assertRejects(() => aprovacoesRecentesPorPost({ client_id: C1, project_id: PROJETO }, ctx([C1]), porta(chamadas, false)), Error, 'project_id does not belong');
  assertEquals(chamadas.ordem, ['projeto'], 'só conferiu o projeto');
  const doProjeto = await aprovacoesRecentesPorPost({ client_id: C1, project_id: PROJETO }, ctx([C1]), porta());
  assertEquals(ids(doProjeto), ['p1', 'p8']);
  assertEquals(doProjeto.filters.project_id, PROJETO);
});

Deno.test('entrada: horas e limite têm teto, e campo desconhecido é recusado', async () => {
  for (const ruim of [{}, { client_id: 'x' }, { client_id: C1, horas: 0 }, { client_id: C1, horas: 169 }, { client_id: C1, horas: 1.5 }, { client_id: C1, limit: 101 }, { client_id: C1, offset: -1 }, { client_id: C1, confirmar: true }]) {
    const e = await assertRejects(() => aprovacoesRecentesPorPost(ruim, ctx(null), porta())) as { codigo?: string };
    assertEquals(e.codigo, 'entrada_invalida');
  }
});

Deno.test('a resposta não carrega arquivo, anexo, link nem texto interno', async () => {
  const r = await aprovacoesRecentesPorPost({ client_id: C1, incluir_registradas_pela_equipe: true }, ctx(null), porta());
  const texto = JSON.stringify(r.items);
  for (const proibido of ['feedback', 'internal_notes', 'storage', 'file_name', 'caption', 'permalink', 'http', 'actor_id', 'metadata']) {
    assert(!texto.includes(proibido), `${proibido} não pode sair`);
  }
  assertEquals(Object.keys(r.items[0]).sort(), ['approval_event', 'approval_status', 'approved_at', 'approved_at_brt', 'content_type', 'post_id', 'production_status', 'project_id', 'publications', 'root_file_id', 'title']);
});

Deno.test('regras puras: última decisão por arquivo e bloqueio pelas publicações', () => {
  const ultima = ultimaDecisaoPorArquivo(EVENTOS);
  assertEquals(ultima.get('f5')?.event_type, 'client_rejected');
  assertEquals(ultima.get('f1')?.event_type, 'client_approved');
  assertEquals(bloqueioDasPublicacoes([], false), null);
  assertEquals(bloqueioDasPublicacoes([pub('a', 'p', 'planned')], false), null);
  assertEquals(bloqueioDasPublicacoes([pub('a', 'p', 'planned'), pub('b', 'p', 'cancelled')], false), null);
  assertEquals(bloqueioDasPublicacoes([pub('a', 'p', 'cancelled')], false), 'so_cancelada');
  assertEquals(bloqueioDasPublicacoes([pub('a', 'p', 'scheduled')], false), 'agendada');
  assertEquals(bloqueioDasPublicacoes([pub('a', 'p', 'planned', { published_at: '2026-12-01T10:00:00Z' })], false), 'publicada');
  assertEquals(bloqueioDasPublicacoes([pub('a', 'p', 'failed')], false), 'com_falha');
  assertEquals(bloqueioDasPublicacoes([], true), 'em_processamento');
  assertEquals(bloqueioDasPublicacoes([pub('a', 'p', 'publishing')], false), 'estado_desconhecido');
});
