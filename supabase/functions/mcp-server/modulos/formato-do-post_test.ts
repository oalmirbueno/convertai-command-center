// INF-14 (03/12/2026): formato (Story/Reel), versões devolvidas e versão errada recusada cedo. Sem banco nem rede.
import { assert, assertEquals, assertRejects, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import type { AuthContext } from '../../_shared/mcp-auth.ts';
import {
  arquivoPublicavel,
  avisosDoStory,
  dimensoesDaMidia,
  escolherFormato,
  formatoDoArquivo,
  versoesDoPost,
} from './formato-do-post.ts';
import { ajustarFormatoPublicacao, type DependenciasDoFormato } from './editar-legenda-publicacao.ts';
import { reagendarPublicacao } from './reagendar-publicacao.ts';
import { explicarErro, ErroDaFerramenta } from './robustez.ts';
import { resultadoDeErro } from './executar-ferramenta.ts';
import { bancoFalso, type Tabelas, umaVezFalso } from './banco-falso-de-arquivos_test_util.ts';

const CLIENTE = '00000000-0000-4000-8000-0000000000aa';
const POST = '11111111-1111-4111-8111-111111111111';
const PUB = '66666666-6666-4666-8666-666666666601';
const ctx: AuthContext = {
  keyId: '00000000-0000-0000-0000-000000000001',
  keyName: 'test-key',
  scopes: ['editorial:write'],
  origin: 'test',
  correlationId: '00000000-0000-0000-0000-0000000000cc',
  dataScope: { unrestricted: false, clientIds: [CLIENTE], principalUserId: '00000000-0000-0000-0000-000000000001', source: 'oauth' },
};

function tabelas(): Tabelas {
  return {
    editorial_posts: [{ id: POST, client_id: CLIENTE, content_type: 'static', version: 1, archived_at: null }],
    editorial_publications: [{ id: PUB, post_id: POST, client_id: CLIENTE, status: 'planned', version: 3 }],
  };
}

function depsDoFormato(t: Tabelas) {
  const rpcs: Array<{ nome: string; args: Record<string, unknown> }> = [];
  const deps: DependenciasDoFormato = {
    banco: bancoFalso(t) as never,
    rpc: (nome, args) => {
      rpcs.push({ nome, args: structuredClone(args) });
      const post = t.editorial_posts[0];
      post.content_type = args.p_content_type;
      post.version = Number(post.version) + 1;
      return Promise.resolve({ post_id: POST, changed: true, content_type: post.content_type, version: post.version });
    },
    umaVez: umaVezFalso(),
  };
  return { deps, rpcs };
}

const pedido = (expected_version: number, extra: Record<string, unknown> = {}) => ({
  post_id: POST, expected_version, content_type: 'story' as const, confirmar: true as const, idempotency_key: `formato-${expected_version}-0001`, ...extra,
});

Deno.test('ajustar formato: versão errada (a da publicação) é recusada ANTES da RPC, com versao_atual', async () => {
  const { deps, rpcs } = depsDoFormato(tabelas());
  const e = await assertRejects(() => ajustarFormatoPublicacao(pedido(2), ctx, deps), ErroDaFerramenta);
  assertEquals(e.message, 'A versão atual do conteúdo é 1 (você mandou 2). Leia de novo e mande expected_version 1. Nada foi alterado.');
  assertEquals(e.detalhes, { versao_atual: 1, versao_enviada: 2 });
  assertEquals(rpcs.length, 0);
  // O erro estruturado que o agente recebe traz versao_atual.
  const x = explicarErro(e, 'aceleriq_ajustar_formato_publicacao');
  const r = resultadoDeErro(x.codigo, x.mensagem, x.dica, x.transitorio, 'corr-1', x.detalhes) as { structuredContent: { erro: Record<string, unknown> } };
  assertEquals(r.structuredContent.erro.versao_atual, 1);
  assertEquals(r.structuredContent.erro.codigo, 'versao_desatualizada');
  assertStringIncludes(String(r.structuredContent.erro.dica), 'não a versão da publicação');
});

Deno.test('ajustar formato: versão certa chama a RPC e devolve post_version e publication_version', async () => {
  const { deps, rpcs } = depsDoFormato(tabelas());
  const r = await ajustarFormatoPublicacao(pedido(1), ctx, deps) as Record<string, unknown>;
  assertEquals(rpcs.length, 1);
  assertEquals(rpcs[0].args.p_expected_version, 1);
  assertEquals(r.post_version, 2);
  assertEquals(r.publication_version, 3);
  // Replay da mesma chave: não refaz nem recusa pela versão nova.
  const de_novo = await ajustarFormatoPublicacao(pedido(1), ctx, deps) as Record<string, unknown>;
  assertEquals(de_novo.replay, true);
  assertEquals(rpcs.length, 1);
});

Deno.test('reagendar devolve post_version e publication_version relidas', async () => {
  const t = tabelas();
  const banco = bancoFalso(t);
  const r = await reagendarPublicacao({
    publication_id: PUB, expected_version: 3, scheduled_at: '2026-12-05T10:00:00-03:00', confirmar: true, idempotency_key: 'reag-0001',
  }, ctx, {
    banco: banco as never,
    rpc: (_nome, _args) => {
      t.editorial_publications[0].version = 4;
      t.editorial_publications[0].status = 'scheduled';
      return Promise.resolve({ id: PUB, version: 4, status: 'scheduled' });
    },
    umaVez: umaVezFalso(),
  }) as Record<string, unknown>;
  assertEquals(r.post_version, 1);
  assertEquals(r.publication_version, 4);
  assertEquals(r.post_id, POST);
});

Deno.test('versoesDoPost: sem publicação viva só post_version', async () => {
  const t = tabelas();
  t.editorial_publications[0].status = 'cancelled';
  const v = await versoesDoPost(bancoFalso(t) as never, POST);
  assertEquals(v.post_version, 1);
  assertEquals(v.publication_version, undefined);
});

Deno.test('formatoDoArquivo e escolherFormato: story/reel do arquivo, pedido explícito validado pela mídia', () => {
  assertEquals(formatoDoArquivo(' Story '), 'story');
  assertEquals(formatoDoArquivo('REEL'), 'reel');
  assertEquals(formatoDoArquivo('imagem'), null);
  assertEquals(escolherFormato('static', null, 'story').formato, 'story');
  assertEquals(escolherFormato('video', null, 'reel').formato, 'reel');
  assertEquals(escolherFormato('video', 'story', null).formato, 'story');
  const r = escolherFormato('static', null, 'reel');
  assertEquals(r.formato, 'static');
  assert(r.aviso);
  assertEquals(escolherFormato('carousel', null, 'story').formato, 'carousel');
  let erro = '';
  try { escolherFormato('carousel', 'story', null); } catch (e) { erro = (e as Error).message; }
  assertStringIncludes(erro, 'Invalid input');
});

Deno.test('arquivoPublicavel: a mesma regra de editorial_file_is_publishable', () => {
  const base = { parent_file_id: null, archived_at: null, status: 'ready', agency_approval_status: 'approved', locked_at: 'x' };
  assert(arquivoPublicavel({ ...base, visibility: 'approval', approval_status: 'approved' }));
  assert(arquivoPublicavel({ ...base, visibility: 'client_shared', approval_status: 'none' }));
  assert(!arquivoPublicavel({ ...base, visibility: 'approval', approval_status: 'pending' }));
  assert(!arquivoPublicavel({ ...base, locked_at: null, visibility: 'client_shared' }));
  assert(!arquivoPublicavel({ ...base, visibility: 'internal', agency_approval_status: 'not_requested', approval_status: 'none' }));
});

Deno.test('avisosDoStory: 9:16 pelo metadado ou pelo nome, JPEG para imagem, stickers sempre', () => {
  assertEquals(dimensoesDaMidia({ file_name: 'a_1080x1920.jpg' }), { largura: 1080, altura: 1920, fonte: 'nome' });
  assertEquals(dimensoesDaMidia({ file_name: 'a.jpg', extracted_metadata: { width: 720, height: 1280 } })?.fonte, 'metadados');
  const ok = avisosDoStory({ file_name: 'story_1080x1920.jpg', mime_type: 'image/jpeg' });
  assertEquals(ok.length, 1);
  assertStringIncludes(ok[0], 'Stickers');
  const quadrado = avisosDoStory({ file_name: 'post_1080x1080.png', mime_type: 'image/png' });
  assert(quadrado.some((a) => a.includes('fora de 9:16')));
  assert(quadrado.some((a) => a.includes('JPEG')));
  const semMedida = avisosDoStory({ file_name: 'story.mp4', mime_type: 'video/mp4' });
  assert(semMedida.some((a) => a.includes('Proporção não conferida')));
  assert(!semMedida.some((a) => a.includes('JPEG')), 'vídeo não precisa ser JPEG');
});
