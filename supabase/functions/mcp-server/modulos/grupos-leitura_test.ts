import { assert, assertEquals, assertRejects } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import type { AuthContext } from '../../_shared/mcp-auth.ts';
import { gruposLer, horarioDeTrabalho, leituraDaSaude, type PortaDosGrupos } from './grupos-leitura.ts';

const C1 = 'bad69252-05ad-4b80-ab76-4a0e9fd3c314';
const C2 = 'eb1270a5-4d9e-4c67-bb17-e25fa12ada34';
// Quarta, 02/12/2026, 10h de Brasília.
const AGORA = Date.parse('2026-12-02T13:00:00Z');

const ctx = (clientes: string[] | null): AuthContext => ({
  keyId: 'k', keyName: 'teste', scopes: ['aceleriq:read'], origin: null,
  dataScope: { unrestricted: clientes === null, clientIds: clientes ?? [], principalUserId: null, source: 'api_key' },
});

function porta(resposta: unknown, pedidos: unknown[] = []): PortaDosGrupos {
  return { agora: () => AGORA, ler: (a) => { pedidos.push(a); return Promise.resolve(resposta); } };
}

const saude = { ultima_mensagem_recebida_em: '2026-12-02T12:55:00Z', minutos_sem_receber: 5, mensagens_24h: 208, midias_24h: 81, midias_descritas_24h: 78, ultimo_resumo_em: '2026-12-02T13:02:00Z' };

Deno.test('saúde do leitor: em dia, parado em horário de trabalho, silêncio fora do horário e sem dados', () => {
  assertEquals(leituraDaSaude({ minutos_sem_receber: 5 }, AGORA).estado, 'em_dia');
  const parado = leituraDaSaude({ minutos_sem_receber: 2160 }, AGORA);
  assertEquals(parado.estado, 'atencao');
  assert(parado.frase.includes('nenhum login resolve'));
  // Domingo às 10h: 36 horas sem mensagem é normal.
  assertEquals(leituraDaSaude({ minutos_sem_receber: 2160 }, Date.parse('2026-12-06T13:00:00Z')).estado, 'em_dia');
  assertEquals(leituraDaSaude({}, AGORA).estado, 'sem_dados');
  assertEquals([horarioDeTrabalho(AGORA), horarioDeTrabalho(Date.parse('2026-12-02T23:30:00Z')), horarioDeTrabalho(Date.parse('2026-12-05T15:00:00Z'))], [true, false, false]);
});

Deno.test('panorama: só os clientes que a credencial pode ver, com quem espera resposta', async () => {
  const bruto = { disponivel: true, saude, grupos: [
    { client_id: C1, cliente: 'SKC', esperando_resposta_desde: '2026-12-02T12:32:00Z', esperando_quem: 'Andreus', esperando_texto: 'dia 08 cedo seria o limite' },
    { client_id: C2, cliente: 'Mirante', esperando_resposta_desde: null },
  ] };
  const tudo = await gruposLer({}, ctx(null), porta(bruto)) as Record<string, unknown>;
  assertEquals([(tudo.grupos as unknown[]).length, tudo.esperando_resposta], [2, 1]);
  assertEquals((tudo.leitor as Record<string, unknown>).estado, 'em_dia');
  const restrito = await gruposLer({}, ctx([C2]), porta(bruto)) as Record<string, unknown>;
  assertEquals((restrito.grupos as Array<Record<string, unknown>>).map((g) => g.cliente), ['Mirante']);
  assertEquals(restrito.esperando_resposta, 0);
});

Deno.test('conversa do cliente: enxuta por padrão, completa quando pedida, e o pedido chega certo ao banco', async () => {
  const longa = 'x'.repeat(2000);
  const bruto = { disponivel: true, saude, tem_grupo: true, cliente: 'SKC', desde: '2026-11-29T13:00:00Z', total_no_periodo: 120,
    situacao: { esperando_desde: '2026-12-02T12:32:00Z' }, resumos: [{ dia: '2026-12-02' }, { dia: '2026-12-01' }, { dia: '2026-11-30' }],
    mensagens: [
      { id: 'M1', quando: '2026-12-01T18:05', quem: 'cliente', nome: 'Andreus', tipo: 'imagem', texto: null, veio_de_audio: false, descricao_do_arquivo: longa, arquivo_id: 'f-1', arquivo_nome: null, responde_a: null, conversa_social: false },
      { id: 'M2', quando: '2026-12-02T09:02', quem: 'cliente', nome: 'Andreus', tipo: 'audio', texto: 'pode colocar esse tema como prioridade', veio_de_audio: true, descricao_do_arquivo: null, arquivo_id: null, responde_a: 'M1', conversa_social: false },
      { id: 'M3', quando: '2026-12-02T09:15', quem: 'agencia', nome: 'Almir', tipo: 'texto', texto: 'Bom dia', veio_de_audio: false, conversa_social: true },
    ] };
  const pedidos: Array<Record<string, unknown>> = [];
  const r = await gruposLer({ client_id: C1, dias: 7, busca: 'prioridade' }, ctx([C1]), porta(bruto, pedidos)) as Record<string, unknown>;
  assertEquals([pedidos[0].client_id, pedidos[0].limite, pedidos[0].busca, pedidos[0].so_midia], [C1, 40, 'prioridade', false]);
  assertEquals(pedidos[0].desde, '2026-11-25T13:00:00.000Z');
  const ms = r.mensagens as Array<Record<string, unknown>>;
  assertEquals(ms.length, 3);
  assert((ms[0].descricao_do_arquivo as string).length <= 321);
  assertEquals([ms[0].arquivo_id, ms[0].id, ms[1].veio_de_audio, ms[2].conversa_social], ['f-1', undefined, true, true]);
  assertEquals((r.resumos as unknown[]).length, 2);
  assert(String(r.ha_mais).includes('3 mais recentes de 120'));
  const completo = await gruposLer({ client_id: C1, detalhe: 'completo' }, ctx(null), porta(bruto, pedidos)) as Record<string, unknown>;
  const mc = completo.mensagens as Array<Record<string, unknown>>;
  assertEquals([(mc[0].descricao_do_arquivo as string).length > 1000, mc[0].id, mc[1].responde_a, (completo.resumos as unknown[]).length, pedidos[1].limite], [true, 'M1', 'M1', 3, 80]);
});

Deno.test('cliente fora do alcance da credencial é recusado; entrada torta e ambiente sem leitura têm resposta própria', async () => {
  await assertRejects(() => gruposLer({ client_id: C1 }, ctx([C2]), porta({ disponivel: true })));
  await assertRejects(() => gruposLer({ client_id: 'nao-e-id' }, ctx(null), porta({ disponivel: true })));
  await assertRejects(() => gruposLer({ limite: 900 }, ctx(null), porta({ disponivel: true })));
  const fora = await gruposLer({}, ctx(null), porta({ disponivel: false })) as Record<string, unknown>;
  assertEquals(fora.disponivel, false);
  const semGrupo = await gruposLer({ client_id: C1 }, ctx(null), porta({ disponivel: true, saude, tem_grupo: false })) as Record<string, unknown>;
  assertEquals(semGrupo.tem_grupo, false);
});
