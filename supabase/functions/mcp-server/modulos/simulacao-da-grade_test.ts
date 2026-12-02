import { assert, assertEquals, assertRejects } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import type { AuthContext } from '../../_shared/mcp-auth.ts';
import { itemDaSimulacao, type PortaDaSimulacao, PROXIMOS_DA_SIMULACAO, simulacaoDaGrade } from './simulacao-da-grade.ts';

const C1 = 'bad69252-05ad-4b80-ab76-4a0e9fd3c314';
const CONTA = '22222222-3333-4444-8555-666666666666';
const MARCA = '33333333-4444-4555-8666-777777777777';
const idDoPost = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const ctx: AuthContext = {
  keyId: 'k', keyName: 'teste', scopes: ['editorial:read'], origin: null,
  dataScope: { unrestricted: true, clientIds: [], principalUserId: null, source: 'api_key' },
};

type Chamadas = { ordem: string[]; corpos: Array<Record<string, unknown>> };

function porta(resposta: unknown, chamadas: Chamadas = { ordem: [], corpos: [] }, recusar = false): PortaDaSimulacao {
  return {
    conferir: () => {
      chamadas.ordem.push('conferir');
      return recusar ? Promise.reject(new Error('resource is outside this MCP principal data scope')) : Promise.resolve();
    },
    ler: (corpo) => {
      chamadas.ordem.push('ler');
      chamadas.corpos.push(corpo);
      return Promise.resolve(resposta as Record<string, unknown>);
    },
  };
}

/** Um item como a mesa devolveria se um dia vazasse tudo o que ela sabe do post. */
const itemGordo = (n: number, extra: Record<string, unknown> = {}) => ({
  posicao: n,
  id: idDoPost(n),
  titulo: `Post ${n}`,
  data: n % 2 ? `2026-12-${String(n + 2).padStart(2, '0')}T14:30:00+00:00` : null,
  data_confirmada: n % 2 === 1,
  formato: 'carrossel',
  cor_de_fundo: '#1a2b3c',
  cor_de_fundo_fonte: 'pixels_da_capa',
  cor_de_fundo_motivo: null,
  imagem: { bucket: 'mesa', caminho: `${C1}/artes/capa-${n}.png` },
  laminas: [`${C1}/artes/capa-${n}.png`],
  legenda: 'Legenda interna do post',
  peca: { id: 'trabalho', agenda_aviso: 'nota interna' },
  publicacao: { permalink: 'https://www.instagram.com/p/abc', status: 'planned' },
  url: 'https://storage.example/signed?token=segredo',
  ...extra,
});

Deno.test('simulação: lista fechada de campos, nada de caminho, link, legenda ou token', async () => {
  const mesa = {
    conta: { id: CONTA, username: 'cliente', igUserId: '178414', token: 'segredo' },
    marca: { id: MARCA, nome: 'Marca Principal', principal: true, kit: { logo_path: 'x/logo.png' } },
    total_na_simulacao: 3,
    ordem: 'Ordem de ir ao ar: por data crescente.',
    itens: [itemGordo(1), itemGordo(2), itemGordo(3)],
    cor_de_fundo: { como: 'Medida nos pixels da capa.', motivos: { fundo_nao_solido: 'Foto ou degradê.', inventado: 'x' } },
    perfil: { foto_url: 'https://cdn.example/foto.jpg' },
  };
  const r = await simulacaoDaGrade({ client_id: C1 }, ctx, porta(mesa));
  assertEquals(Object.keys(r.itens[0]), ['posicao', 'id', 'titulo', 'data', 'data_confirmada', 'formato', 'cor_de_fundo', 'cor_de_fundo_fonte', 'cor_de_fundo_motivo']);
  assertEquals(r.itens[0], {
    posicao: 1, id: idDoPost(1), titulo: 'Post 1', data: '2026-12-03T14:30:00.000Z', data_confirmada: true, formato: 'carrossel',
    cor_de_fundo: '#1A2B3C', cor_de_fundo_fonte: 'pixels_da_capa', cor_de_fundo_motivo: null,
  });
  assertEquals(r.conta, { id: CONTA, username: 'cliente' });
  assertEquals(r.marca, { id: MARCA, nome: 'Marca Principal', principal: true });
  assertEquals(r.cor_de_fundo.motivos, { fundo_nao_solido: 'Foto ou degradê.' });
  assertEquals([r.limite, r.total_na_simulacao, r.devolvidos, r.escrita], [12, 3, 3, 'nenhuma']);
  const texto = JSON.stringify(r);
  for (const proibido of ['caminho', 'bucket', 'legenda', 'Legenda interna', 'laminas', 'permalink', 'http', 'token', 'segredo', '.png', '.jpg', 'igUserId', 'nota interna', 'logo_path']) {
    assert(!texto.includes(proibido), `${proibido} não pode sair`);
  }
});

Deno.test('simulação: no máximo 12, na ordem que a mesa mandou, com aviso do que ficou de fora', async () => {
  const mesa = { total_na_simulacao: 15, itens: Array.from({ length: 15 }, (_, k) => itemGordo(k + 1)) };
  const r = await simulacaoDaGrade({ client_id: C1 }, ctx, porta(mesa));
  assertEquals(PROXIMOS_DA_SIMULACAO, 12);
  assertEquals(r.itens.length, 12);
  assertEquals(r.itens.map((i) => i.posicao), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  assertEquals(r.itens.map((i) => i.id), Array.from({ length: 12 }, (_, k) => idDoPost(k + 1)));
  assert(typeof r.ha_mais === 'string' && r.ha_mais.includes('15'));
  // Item sem id válido cai fora e a posição é recontada.
  const comLixo = await simulacaoDaGrade({ client_id: C1 }, ctx, porta({ itens: [itemGordo(1), { id: 'sim:abc', titulo: 'só do navegador' }, itemGordo(3)] }));
  assertEquals(comLixo.itens.map((i) => [i.posicao, i.id]), [[1, idDoPost(1)], [2, idDoPost(3)]]);
});

Deno.test('cor de fundo: só passa cor medida; sem fonte confiável vira null com o motivo', () => {
  assertEquals(itemDaSimulacao(itemGordo(1), 1)?.cor_de_fundo, '#1A2B3C');
  const semFonte = itemDaSimulacao(itemGordo(1, { cor_de_fundo_fonte: 'direcao_de_arte' }), 1)!;
  assertEquals([semFonte.cor_de_fundo, semFonte.cor_de_fundo_fonte, semFonte.cor_de_fundo_motivo], [null, null, 'capa_nao_lida']);
  const naoHex = itemDaSimulacao(itemGordo(1, { cor_de_fundo: 'azul marinho' }), 1)!;
  assertEquals([naoHex.cor_de_fundo, naoHex.cor_de_fundo_fonte], [null, null]);
  const foto = itemDaSimulacao(itemGordo(1, { cor_de_fundo: null, cor_de_fundo_fonte: null, cor_de_fundo_motivo: 'fundo_nao_solido' }), 1)!;
  assertEquals([foto.cor_de_fundo, foto.cor_de_fundo_motivo], [null, 'fundo_nao_solido']);
  const motivoEstranho = itemDaSimulacao(itemGordo(1, { cor_de_fundo: null, cor_de_fundo_fonte: null, cor_de_fundo_motivo: 'chute do modelo' }), 1)!;
  assertEquals(motivoEstranho.cor_de_fundo_motivo, 'capa_nao_lida');
  assertEquals(itemDaSimulacao(itemGordo(1, { formato: 'meme' }), 1)?.formato, 'outro');
  assertEquals(itemDaSimulacao({ titulo: 'sem id' }, 1), null);
});

Deno.test('fronteira e pedido: confere o cliente antes de chamar a mesa e só manda a ação de leitura', async () => {
  const recusado: Chamadas = { ordem: [], corpos: [] };
  await assertRejects(() => simulacaoDaGrade({ client_id: C1 }, ctx, porta({ itens: [] }, recusado, true)), Error, 'outside this MCP principal data scope');
  assertEquals(recusado.ordem, ['conferir'], 'a mesa não é chamada para cliente fora do escopo');

  const feito: Chamadas = { ordem: [], corpos: [] };
  await simulacaoDaGrade({ client_id: C1, conta_id: CONTA, marca_id: MARCA, medir_cor: false }, ctx, porta({ itens: [] }, feito));
  assertEquals(feito.ordem, ['conferir', 'ler']);
  assertEquals(feito.corpos[0], { client_id: C1, conta_id: CONTA, marca_id: MARCA, sem_cor: true });
  const padrao: Chamadas = { ordem: [], corpos: [] };
  await simulacaoDaGrade({ client_id: C1 }, ctx, porta({ itens: [] }, padrao));
  assertEquals(padrao.corpos[0], { client_id: C1 });
});

Deno.test('entrada: client_id obrigatório e nenhum campo de escrita passa', async () => {
  for (const ruim of [{}, { client_id: 'x' }, { client_id: C1, conta_id: 'x' }, { client_id: C1, acao: 'salvar_ordem' }, { client_id: C1, ordem: [idDoPost(1)] }, { client_id: C1, medir_cor: 'sim' }]) {
    const chamadas: Chamadas = { ordem: [], corpos: [] };
    const e = await assertRejects(() => simulacaoDaGrade(ruim, ctx, porta({ itens: [] }, chamadas))) as { codigo?: string };
    assertEquals(e.codigo, 'entrada_invalida');
    assertEquals(chamadas.ordem, []);
  }
});
