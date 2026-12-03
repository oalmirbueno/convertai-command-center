// INF-14, revisão Codex (03/12/2026): formato explícito já salvo no post não é sobrescrito pelo file_type.
// Fluxo integrado num banco de mentira único: MP4 com file_type reel → post criado como Story (pedido
// explícito) → autoaprovação interna → criar publicação SEM content_type. O post tem que seguir Story.
import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import type { AuthContext } from '../../_shared/mcp-auth.ts';
import { criarPostDeArquivo, postDeArquivoSchema } from './agenda-post-de-arquivo.ts';
import { registrarAprovacaoInterna, registrarAprovacaoInternaSchema } from './registrar-aprovacao-interna.ts';
import { criarPublicacaoDeAprovado, criarPublicacaoSchema } from './criar-publicacao-de-aprovado.ts';
import { formatoInferidoDoArquivo } from './formato-do-post.ts';
import { bancoFalso, type Linha, type Tabelas, umaVezFalso } from './banco-falso-de-arquivos_test_util.ts';

// Cliente interno (autoaprovação ligada).
const CLIENTE = '4dd691a7-d481-451f-800b-5e6b6fdc8721';
const PROJETO = '33333333-3333-4333-8333-333333333333';
const ARQUIVO = '44444444-4444-4444-8444-444444444401';
const POST = '11111111-1111-4111-8111-111111111111';
const TASK = '77777777-7777-4777-8777-777777777777';
const IG = '22222222-2222-4222-8222-2222222222a1';
const PUB = '66666666-6666-4666-8666-666666666601';

const ctx: AuthContext = {
  keyId: '00000000-0000-0000-0000-000000000001',
  keyName: 'test-key',
  scopes: ['editorial:write'],
  origin: 'test',
  correlationId: '00000000-0000-0000-0000-0000000000cc',
  dataScope: { unrestricted: false, clientIds: [CLIENTE], principalUserId: '00000000-0000-0000-0000-0000000000a1', source: 'oauth' },
};

function tabelas(): Tabelas {
  return {
    files: [{
      id: ARQUIVO, client_id: CLIENTE, project_id: PROJETO, parent_file_id: null,
      file_name: 'story_lume_1080x1920.mp4', file_type: 'reel', folder: 'materiais',
      caption: 'Legenda do Story', description: 'Story da Lume', mime_type: 'video/mp4', extension: 'mp4',
      storage_bucket: 'files', storage_path: `${CLIENTE}/${ARQUIVO}/v1/story.mp4`, file_url: `mcp-files://${CLIENTE}/${ARQUIVO}/v1/story.mp4`,
      status: 'ready', archived_at: null, visibility: 'internal', agency_approval_status: 'not_requested',
      approval_status: 'none', locked_at: null, client_decided_at: null, created_at: '2026-12-03T10:00:00Z',
      extracted_metadata: { width: 1080, height: 1920 },
    }],
    projects: [{ id: PROJETO, client_id: CLIENTE, deleted_at: null }],
    editorial_posts: [],
    editorial_post_internal: [],
    editorial_publications: [],
    external_accounts: [{ id: IG, client_id: CLIENTE, platform: 'instagram', status: 'active' }],
    project_external_accounts: [{ project_id: PROJETO, external_account_id: IG, client_id: CLIENTE }],
  };
}

/** RPCs como o banco: save (post novo ou publicação), aprovação do cliente e ajuste de formato com versão. */
function montar(t: Tabelas) {
  const rpcs: Array<{ nome: string; args: Record<string, unknown> }> = [];
  const rpc = (nome: string, args: Record<string, unknown>) => {
    rpcs.push({ nome, args: structuredClone(args) });
    if (nome === 'save_editorial_post') {
      const p = args.p_payload as Linha;
      const existente = t.editorial_posts.find((x) => x.id === p.id);
      if (!existente) {
        // Arquivo ainda não aprovado: o banco grava o formato do payload.
        t.editorial_posts.push({
          id: POST, version: 1, client_id: p.client_id, project_id: p.project_id, primary_file_id: p.primary_file_id,
          title: p.title, content_type: p.content_type, objective: p.objective, default_caption: p.default_caption,
          production_status: 'ready', archived_at: null, created_at: '2026-12-03T10:05:00Z',
        });
        t.editorial_post_internal.push({
          post_id: POST, idempotency_key: p.idempotency_key, task_id: p.task_id, responsible_id: null,
          internal_notes: p.internal_notes, revision_of_post_id: null, approval_fingerprint: 'f'.repeat(64),
        });
        return Promise.resolve({ post_id: POST, version: 1 });
      }
      if (args.p_expected_version !== existente.version) return Promise.reject(new Error('mesa:rpc_recusada save_editorial_post: version conflict'));
      if (p.content_type !== existente.content_type) return Promise.reject(new Error('mesa:rpc_recusada save_editorial_post: approved content cannot change'));
      for (const pub of p.publications as Linha[]) {
        t.editorial_publications.push({ id: PUB, post_id: POST, version: 1, status: 'planned', platform: 'instagram', external_account_id: pub.external_account_id, scheduled_at: null });
      }
      existente.version = Number(existente.version) + 1;
      return Promise.resolve({ post_id: POST, version: existente.version });
    }
    if (nome === 'aprovar_pelo_cliente') {
      Object.assign(t.files[0], {
        agency_approval_status: 'approved', approval_status: 'approved', visibility: 'approval',
        client_decided_at: '2026-12-03T11:00:00Z', locked_at: '2026-12-03T11:00:00Z',
      });
      return Promise.resolve({ file_id: ARQUIVO, estado: 'aprovado', evento_id: '88888888-8888-4888-8888-888888888888', aprovado_por: 'Almir' });
    }
    if (nome === 'ajustar_formato_publicacao_aprovada') {
      const post = t.editorial_posts[0];
      if (args.p_expected_version !== post.version) return Promise.reject(new Error('mesa:rpc_recusada Este conteúdo mudou.'));
      post.content_type = args.p_content_type;
      post.version = Number(post.version) + 1;
      return Promise.resolve({ post_id: POST, changed: true, content_type: post.content_type, version: post.version });
    }
    return Promise.reject(new Error(`rpc inesperada ${nome}`));
  };
  const banco = bancoFalso(t) as never;
  return {
    rpcs,
    post: { banco, rpc: rpc as never, criarItem: () => Promise.resolve({ id: TASK, replayed: false }), umaVez: umaVezFalso(), hoje: () => '2026-12-03' },
    aprovacao: { banco, rpc: rpc as never, umaVez: umaVezFalso(), agora: () => new Date('2026-12-03T12:00:00-03:00') },
    criacao: { banco, rpc: rpc as never, umaVez: umaVezFalso() },
  };
}

const aprovar = () => registrarAprovacaoInternaSchema.parse({
  post_id: POST, origem: 'chat do Almir com a Lume', aprovado_pelo_dono_em: '2026-12-03T11:50:00-03:00', confirmar: true, idempotency_key: 'autoaprov-story-01',
});

Deno.test('revisão Codex: Story pedido em MP4 com file_type reel segue Story até a publicação (sem content_type)', async () => {
  const t = tabelas();
  const m = montar(t);

  // 1) post criado com formato=story explícito (arquivo ainda interno: nasce Story).
  const criado = await criarPostDeArquivo(postDeArquivoSchema.parse({
    file_id: ARQUIVO, data: '2026-12-04', formato: 'story', confirmar: true, idempotency_key: 'post-story-reel-01',
  }), ctx, m.post as never) as Record<string, unknown>;
  assertEquals(criado.post_id, POST);
  assertEquals(t.editorial_posts[0].content_type, 'story');
  assertEquals(criado.formato_pendente, undefined);

  // 2) autoaprovação: o file_type reel NÃO troca o Story salvo, nem aponta formato pendente.
  const aprovado = await registrarAprovacaoInterna(aprovar(), ctx, m.aprovacao as never) as Record<string, unknown>;
  assertEquals(aprovado.ja_aprovado, false);
  assertEquals(aprovado.formato_ajustado, undefined);
  assertEquals(aprovado.formato_pendente, undefined);
  assertEquals(t.editorial_posts[0].content_type, 'story');

  // 2b) repetir com outra chave (já aprovado) também não aponta Reel pendente.
  const deNovo = await registrarAprovacaoInterna({ ...aprovar(), idempotency_key: 'autoaprov-story-02' }, ctx, m.aprovacao as never) as Record<string, unknown>;
  assertEquals(deNovo.ja_aprovado, true);
  assertEquals(deNovo.formato_pendente, undefined);

  // 3) criar publicação sem content_type: nada de ajuste, a publicação nasce no post Story.
  const pub = await criarPublicacaoDeAprovado(criarPublicacaoSchema.parse({
    post_id: POST, external_account_id: IG, confirmar: true, idempotency_key: 'criar-pub-story-01',
  }), ctx, m.criacao as never) as Record<string, unknown>;
  assertEquals(pub.formato_ajustado, undefined);
  assertEquals(t.editorial_posts[0].content_type, 'story');
  assertEquals(t.editorial_publications.length, 1);
  const save = m.rpcs.filter((r) => r.nome === 'save_editorial_post').at(-1)!;
  assertEquals((save.args.p_payload as Linha).content_type, 'story');
  assert((pub.avisos as string[]).some((a) => a.includes('Stickers')), 'avisos de Story, não de Reel');

  assertEquals(m.rpcs.map((r) => r.nome), ['save_editorial_post', 'aprovar_pelo_cliente', 'save_editorial_post']);
});

Deno.test('revisão Codex: content_type explícito na chamada continua mandando sobre o Story salvo', async () => {
  const t = tabelas();
  const m = montar(t);
  await criarPostDeArquivo(postDeArquivoSchema.parse({
    file_id: ARQUIVO, data: '2026-12-04', formato: 'story', confirmar: true, idempotency_key: 'post-story-reel-02',
  }), ctx, m.post as never);
  await registrarAprovacaoInterna(aprovar(), ctx, m.aprovacao as never);
  const pub = await criarPublicacaoDeAprovado(criarPublicacaoSchema.parse({
    post_id: POST, external_account_id: IG, confirmar: true, idempotency_key: 'criar-pub-story-02', content_type: 'reel',
  }), ctx, m.criacao as never) as Record<string, unknown>;
  assertEquals(pub.formato_ajustado, { formato_antes: 'story', formato: 'reel' });
  assertEquals(t.editorial_posts[0].content_type, 'reel');
});

Deno.test('revisão Codex: post ainda no formato canônico (video) segue recebendo o Reel do file_type', async () => {
  const t = tabelas();
  const m = montar(t);
  // Sem formato: file_type reel já vale na criação (nasce Reel). Simula post antigo, salvo como video.
  await criarPostDeArquivo(postDeArquivoSchema.parse({
    file_id: ARQUIVO, data: '2026-12-04', formato: 'video', confirmar: true, idempotency_key: 'post-video-01',
  }), ctx, m.post as never);
  assertEquals(t.editorial_posts[0].content_type, 'video');
  const aprovado = await registrarAprovacaoInterna(aprovar(), ctx, m.aprovacao as never) as Record<string, unknown>;
  assertEquals(aprovado.formato_ajustado, { formato_antes: 'video', formato: 'reel' });
  assertEquals(t.editorial_posts[0].content_type, 'reel');
});

Deno.test('formatoInferidoDoArquivo: só ajusta post no formato canônico da mídia', () => {
  const mp4 = { file_type: 'reel', file_name: 'x.mp4', mime_type: 'video/mp4', extension: 'mp4' };
  const jpg = { file_type: 'story', file_name: 'x.jpg', mime_type: 'image/jpeg', extension: 'jpg' };
  assertEquals(formatoInferidoDoArquivo(mp4, 'video'), 'reel');
  assertEquals(formatoInferidoDoArquivo(mp4, 'story'), null, 'Story explícito fica');
  assertEquals(formatoInferidoDoArquivo(mp4, 'reel'), null, 'já está');
  assertEquals(formatoInferidoDoArquivo({ ...mp4, file_type: 'story' }, 'reel'), null, 'Reel explícito fica');
  assertEquals(formatoInferidoDoArquivo(jpg, 'static'), 'story');
  assertEquals(formatoInferidoDoArquivo({ ...jpg, file_type: 'reel' }, 'static'), null, 'Reel não cabe em imagem');
  assertEquals(formatoInferidoDoArquivo(jpg, 'carousel'), null);
  assertEquals(formatoInferidoDoArquivo({ ...jpg, file_type: null }, 'static'), null);
  assertEquals(formatoInferidoDoArquivo(mp4, null), null);
  assertEquals(formatoInferidoDoArquivo(null, 'video'), null);
});
