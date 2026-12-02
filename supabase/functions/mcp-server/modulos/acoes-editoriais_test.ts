// MCP 2.51.0 (02/12/2026): arquivar e restaurar post, reabrir publicação cancelada. Sem banco nem rede.
import { assert, assertEquals, assertRejects } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import type { AuthContext } from '../../_shared/mcp-auth.ts';
import { DataScopeError } from '../../_shared/mcp-auth.ts';
import { uuidEstavel } from '../../estudio-arte/modulos/entrega-na-agenda.ts';
import {
  arquivarPost,
  evidenciaDoArquivamento,
  FERRAMENTAS_DAS_ACOES_EDITORIAIS,
  ORIGEM_DO_ARQUIVAMENTO,
  publicacoesVivas,
  reabrirPublicacaoCancelada,
  restaurarPostArquivado,
  RPCS_DAS_ACOES_EDITORIAIS,
  sementeDaMutacao,
  traduzirErroDaAcao,
  type DependenciasDasAcoes,
} from './acoes-editoriais.ts';
import { RPCS_DA_PONTE } from './mcp-mesas-ponte.ts';

const CLIENTE_A = '00000000-0000-4000-8000-0000000000aa';
const CLIENTE_B = '00000000-0000-4000-8000-0000000000bb';
const POST = '11111111-1111-4111-8111-111111111111';
const ARQUIVO = '44444444-4444-4444-8444-444444444444';
const IG = '22222222-2222-4222-8222-2222222222a1';
const PUB = '66666666-6666-4666-8666-666666666601';
const EVENTO = '77777777-7777-4777-8777-777777777701';
const MOTIVO = 'Pauta cancelada pelo cliente na reunião.';

const ctx: AuthContext = {
  keyId: '00000000-0000-0000-0000-000000000001',
  keyName: 'test-oauth',
  scopes: ['editorial:write'],
  origin: 'test',
  correlationId: '00000000-0000-0000-0000-0000000000cc',
  userAccessToken: 'token-de-teste',
  dataScope: {
    unrestricted: false,
    clientIds: [CLIENTE_A],
    principalUserId: '00000000-0000-0000-0000-000000000001',
    source: 'oauth',
  },
} as AuthContext;
const ctxDeOutroCliente = { ...ctx, dataScope: { ...ctx.dataScope, clientIds: [CLIENTE_B] } } as AuthContext;
// Chave de API de dono admin: em outras ações ela empresta a sessão do dono. Aqui não.
const ctxDeChave = { ...ctx, userAccessToken: undefined, dataScope: { ...ctx.dataScope, source: 'api_key' } } as AuthContext;

type Linha = Record<string, unknown>;
type Tabelas = Record<string, Linha[]>;

function tabelasBase(): Tabelas {
  return {
    editorial_posts: [{
      id: POST, client_id: CLIENTE_A, version: 7, production_status: 'ready', archived_at: null,
      primary_file_id: ARQUIVO, title: 'Post de teste',
    }],
    editorial_post_internal: [{ post_id: POST, approval_fingerprint: 'f'.repeat(64) }],
    editorial_publications: [],
    editorial_events: [],
    files: [{
      id: ARQUIVO, parent_file_id: null, archived_at: null, status: 'ready', agency_approval_status: 'approved',
      locked_at: '2026-11-10T10:00:00Z', visibility: 'approval', approval_status: 'approved', client_decided_at: '2026-11-10T12:00:00Z',
    }],
  };
}

const publicacao = (status: string, extra: Linha = {}): Linha => ({
  id: PUB, post_id: POST, client_id: CLIENTE_A, status, version: 3, platform: 'instagram',
  external_account_id: IG, scheduled_at: null, ...extra,
});

/** Post já arquivado na versão 8, com (ou sem) a evidência reversível. */
function tabelasArquivado(evidencia: Linha | null): Tabelas {
  const t = tabelasBase();
  t.editorial_posts[0] = { ...t.editorial_posts[0], version: 8, production_status: 'archived', archived_at: '2026-12-02T15:00:00Z' };
  if (evidencia) t.editorial_events.push(evidencia);
  return t;
}

const eventoReversivel = (extra: Linha = {}): Linha => ({
  id: EVENTO, post_id: POST, event_type: 'post_archived', from_status: 'ready', to_status: 'archived',
  metadata: { version: 8, previous_version: 7, previous_production_status: 'ready', reversible: true, source: ORIGEM_DO_ARQUIVAMENTO },
  ...extra,
});

/** Banco de mentira: select/eq/maybeSingle/then sobre as tabelas acima. Só lê. */
function bancoFalso(tabelas: Tabelas) {
  return {
    from(tabela: string) {
      const filtros: Array<[string, unknown]> = [];
      const resolver = () => ({
        data: (tabelas[tabela] ?? []).filter((l) => filtros.every(([c, v]) => l[c] === v)).map((l) => ({ ...l })),
        error: null,
      });
      const q: Record<string, unknown> = {};
      q.select = () => q;
      q.eq = (c: string, v: unknown) => { filtros.push([c, v]); return q; };
      q.maybeSingle = () => Promise.resolve(resolver()).then((r) => ({ data: r.data[0] ?? null, error: null }));
      q.then = (ok: (r: unknown) => unknown, falha?: (e: unknown) => unknown) => Promise.resolve(resolver()).then(ok, falha);
      return q;
    },
  };
}

function montar(tabelas: Tabelas = tabelasBase(), opcoes: { rpcFalha?: string } = {}) {
  const chamadas: Array<{ nome: string; args: Record<string, unknown> }> = [];
  const chaves = new Set<string>();
  const deps: DependenciasDasAcoes = {
    banco: bancoFalso(tabelas),
    rpc: (nome, args) => {
      chamadas.push({ nome, args: structuredClone(args) });
      if (opcoes.rpcFalha) return Promise.reject(new Error(`mesa:rpc_recusada ${nome}: ${opcoes.rpcFalha}`));
      if (nome === 'arquivar_post_editorial_reversivel') {
        return Promise.resolve({ post_id: POST, version: 8, production_status: 'archived', archived_at: '2026-12-02T15:00:00Z', archive_event_id: EVENTO, recovered: false });
      }
      if (nome === 'restaurar_post_editorial_arquivado') {
        return Promise.resolve({ post_id: POST, version: 9, production_status: 'ready', archive_event_id: EVENTO, restore_event_id: EVENTO, recovered: false });
      }
      return Promise.resolve({ publication_id: PUB, status: 'planned', version: 4, scheduled_at: null, post_id: POST, post_version: 8, recovered: false });
    },
    // Igual ao umaVez real: a mesma chave (com o escopo) não refaz.
    umaVez: (async (ferramenta: string, _ctx: AuthContext, chave: string, fazer: () => Promise<{ ref: string | null; resultado: Record<string, unknown> }>, escopo?: Record<string, string>) => {
      const k = `${ferramenta}|${chave}|${JSON.stringify(escopo ?? {})}`;
      if (chaves.has(k)) return { ok: true, replay: true };
      const { resultado } = await fazer();
      chaves.add(k);
      return { ok: true, ...resultado };
    }) as never,
  };
  return { deps, chamadas, tabelas };
}

const pedidoDoPost = (extra: Record<string, unknown> = {}) => ({
  post_id: POST, expected_version: 7, motivo: MOTIVO, confirmar: true as const, idempotency_key: 'arquivar-0001', ...extra,
});
const pedidoDeReabrir = (extra: Record<string, unknown> = {}) => ({
  publication_id: PUB, expected_version: 3, expected_post_version: 7, motivo: MOTIVO, confirmar: true as const,
  idempotency_key: 'reabrir-0001', ...extra,
});

// ------------------------------------------------------------------ A) arquivar

Deno.test('arquivar: post sem publicação chama a RPC uma vez, com versão, motivo e mutação estável', async () => {
  const { deps, chamadas } = montar();
  const r = await arquivarPost(pedidoDoPost(), ctx, deps) as Record<string, any>;
  assertEquals(chamadas.length, 1);
  assertEquals(chamadas[0].nome, 'arquivar_post_editorial_reversivel');
  assertEquals(chamadas[0].args, {
    p_post_id: POST,
    p_expected_version: 7,
    p_motivo: MOTIVO,
    p_mutation_id: await uuidEstavel(sementeDaMutacao('arquivar', POST, 7, 'arquivar-0001')),
  });
  assertEquals(r.ok, true);
  assertEquals(r.post, { id: POST, version: 8, production_status: 'archived', archived_at: '2026-12-02T15:00:00Z' });
  assertEquals(r.estado_anterior, { production_status: 'ready', version: 7 });
  assertEquals(r.client_id, CLIENTE_A);
  assert(r.proximo_passo.includes('aceleriq_restaurar_post_arquivado') && r.proximo_passo.includes('expected_version 8'));
  assert(r.observacao.includes('Nada foi agendado, publicado, avisado ou apagado'));
});

Deno.test('arquivar: todas as publicações canceladas passa e elas são preservadas', async () => {
  const t = tabelasBase();
  t.editorial_publications.push(publicacao('cancelled'), publicacao('cancelled', { id: '66666666-6666-4666-8666-666666666602' }));
  const { deps, chamadas } = montar(t);
  const r = await arquivarPost(pedidoDoPost(), ctx, deps) as Record<string, any>;
  assertEquals(chamadas.length, 1);
  assertEquals(r.publicacoes_canceladas_preservadas, 2);
});

Deno.test('arquivar: publicação não cancelada é recusa sem nenhuma escrita', async () => {
  for (const status of ['planned', 'scheduled', 'published', 'failed']) {
    const t = tabelasBase();
    t.editorial_publications.push(publicacao('cancelled', { id: '66666666-6666-4666-8666-666666666602' }), publicacao(status));
    const { deps, chamadas } = montar(t);
    await assertRejects(() => arquivarPost(pedidoDoPost(), ctx, deps), Error, 'não está cancelada');
    assertEquals(chamadas.length, 0, `${status}: a RPC não é chamada`);
  }
  assertEquals(publicacoesVivas([{ id: 'a', status: 'cancelled', version: 1 }, { id: 'b', status: 'planned', version: 1 }]).map((p) => p.id), ['b']);
});

Deno.test('arquivar: chave de API, outro cliente, versão velha e estado fora da régua não escrevem', async () => {
  const chave = montar();
  await assertRejects(() => arquivarPost(pedidoDoPost(), ctxDeChave, chave.deps), Error, 'mesa:exige_oauth');
  assertEquals(chave.chamadas.length, 0);

  const outro = montar();
  await assertRejects(() => arquivarPost(pedidoDoPost(), ctxDeOutroCliente, outro.deps), DataScopeError);
  assertEquals(outro.chamadas.length, 0);

  const velha = montar();
  await assertRejects(() => arquivarPost(pedidoDoPost({ expected_version: 6 }), ctx, velha.deps), Error, 'versão atual 7');
  assertEquals(velha.chamadas.length, 0);

  const t = tabelasBase();
  t.editorial_posts[0].production_status = 'cancelled';
  const cancelado = montar(t);
  await assertRejects(() => arquivarPost(pedidoDoPost(), ctx, cancelado.deps), Error, 'só rascunho, produção ou pronto');
  assertEquals(cancelado.chamadas.length, 0);
});

Deno.test('arquivar: repetir a mesma chave não refaz; post já arquivado por outro caminho é recusa', async () => {
  const { deps, chamadas } = montar();
  await arquivarPost(pedidoDoPost(), ctx, deps);
  const de_novo = await arquivarPost(pedidoDoPost(), ctx, deps) as Record<string, any>;
  assertEquals(de_novo.replay, true);
  assertEquals(chamadas.length, 1);

  const arquivado = montar(tabelasArquivado(null));
  await assertRejects(() => arquivarPost(pedidoDoPost(), ctx, arquivado.deps), Error, 'já está arquivado');
  assertEquals(arquivado.chamadas.length, 0);
});

Deno.test('arquivar: a recusa do banco volta traduzida e nada é devolvido como feito', async () => {
  const { deps } = montar(tabelasBase(), { rpcFalha: 'post has publications that are not cancelled; nothing was changed' });
  await assertRejects(() => arquivarPost(pedidoDoPost(), ctx, deps), Error, 'mesa:rpc_recusada O post tem publicação que não está cancelada');
});

// ------------------------------------------------------------------ A) restaurar

Deno.test('restaurar: só com a evidência reversível da versão arquivada; chama a RPC uma vez', async () => {
  const { deps, chamadas } = montar(tabelasArquivado(eventoReversivel()));
  const r = await restaurarPostArquivado(pedidoDoPost({ expected_version: 8, idempotency_key: 'restaurar-0001' }), ctx, deps) as Record<string, any>;
  assertEquals(chamadas.length, 1);
  assertEquals(chamadas[0].nome, 'restaurar_post_editorial_arquivado');
  assertEquals(chamadas[0].args, {
    p_post_id: POST,
    p_expected_version: 8,
    p_motivo: MOTIVO,
    p_mutation_id: await uuidEstavel(sementeDaMutacao('restaurar', POST, 8, 'restaurar-0001')),
  });
  assertEquals(r.post, { id: POST, version: 9, production_status: 'ready', archived_at: null });
  assert(r.observacao.includes('publicações canceladas continuam canceladas'));
});

Deno.test('restaurar: arquivamento da Agenda, evidência de outra versão ou sem marca não é desfeito', async () => {
  const semMarca = eventoReversivel({ metadata: { version: 8 } });
  const outraVersao = eventoReversivel({ metadata: { version: 5, previous_production_status: 'ready', reversible: true, source: ORIGEM_DO_ARQUIVAMENTO } });
  const outraOrigem = eventoReversivel({ metadata: { version: 8, previous_production_status: 'ready', reversible: true, source: 'outra_funcao' } });
  for (const evento of [null, semMarca, outraVersao, outraOrigem]) {
    const { deps, chamadas } = montar(tabelasArquivado(evento));
    await assertRejects(
      () => restaurarPostArquivado(pedidoDoPost({ expected_version: 8 }), ctx, deps),
      Error,
      'não foi arquivado por aceleriq_arquivar_post',
    );
    assertEquals(chamadas.length, 0);
  }
  assertEquals(evidenciaDoArquivamento([eventoReversivel() as never], 8)?.id, EVENTO);
  assertEquals(evidenciaDoArquivamento([eventoReversivel() as never], 9), null);
});

Deno.test('restaurar: post que não está arquivado, versão velha, chave de API e outro cliente não escrevem', async () => {
  const ativo = montar();
  await assertRejects(() => restaurarPostArquivado(pedidoDoPost(), ctx, ativo.deps), Error, 'não está arquivado');
  assertEquals(ativo.chamadas.length, 0);

  const velha = montar(tabelasArquivado(eventoReversivel()));
  await assertRejects(() => restaurarPostArquivado(pedidoDoPost({ expected_version: 7 }), ctx, velha.deps), Error, 'versão atual 8');
  assertEquals(velha.chamadas.length, 0);

  const chave = montar(tabelasArquivado(eventoReversivel()));
  await assertRejects(() => restaurarPostArquivado(pedidoDoPost({ expected_version: 8 }), ctxDeChave, chave.deps), Error, 'mesa:exige_oauth');
  assertEquals(chave.chamadas.length, 0);

  const outro = montar(tabelasArquivado(eventoReversivel()));
  await assertRejects(() => restaurarPostArquivado(pedidoDoPost({ expected_version: 8 }), ctxDeOutroCliente, outro.deps), DataScopeError);
  assertEquals(outro.chamadas.length, 0);
});

// ------------------------------------------------------------------ B) reabrir cancelada

Deno.test('reabrir: cancelada de post aprovado volta planejada, sem data e sem selo, pela RPC única', async () => {
  const t = tabelasBase();
  t.editorial_publications.push(publicacao('cancelled'));
  const { deps, chamadas } = montar(t);
  const r = await reabrirPublicacaoCancelada(pedidoDeReabrir(), ctx, deps) as Record<string, any>;
  assertEquals(chamadas.length, 1);
  assertEquals(chamadas[0].nome, 'reabrir_publicacao_cancelada_sem_data');
  assertEquals(chamadas[0].args, { p_publication_id: PUB, p_expected_version: 3, p_expected_post_version: 7 });
  assert(!JSON.stringify(chamadas[0].args).includes('scheduled'), 'nenhuma data sai para o banco');
  assertEquals(r.publicacao, { id: PUB, status: 'planned', version: 4, scheduled_at: null, external_account_id: IG, platform: 'instagram' });
  assertEquals(r.selo_de_aprovacao, false);
  assertEquals(r.post_version, 8);
  assert(r.proximo_passo.includes('pessoa na Agenda') && r.proximo_passo.includes('não agenda plano reaberto'));
});

Deno.test('reabrir: não cancelada, versões velhas, post arquivado e conteúdo sem aprovação atual não escrevem', async () => {
  const viva = tabelasBase();
  viva.editorial_publications.push(publicacao('planned'));
  const a = montar(viva);
  await assertRejects(() => reabrirPublicacaoCancelada(pedidoDeReabrir(), ctx, a.deps), Error, 'só cancelada reabre');
  assertEquals(a.chamadas.length, 0);

  const base = () => { const t = tabelasBase(); t.editorial_publications.push(publicacao('cancelled')); return t; };

  const b = montar(base());
  await assertRejects(() => reabrirPublicacaoCancelada(pedidoDeReabrir({ expected_version: 2 }), ctx, b.deps), Error, 'A publicação mudou');
  await assertRejects(() => reabrirPublicacaoCancelada(pedidoDeReabrir({ expected_post_version: 6 }), ctx, b.deps), Error, 'O post mudou');
  assertEquals(b.chamadas.length, 0);

  const arquivado = base();
  arquivado.editorial_posts[0].archived_at = '2026-12-02T15:00:00Z';
  const c = montar(arquivado);
  await assertRejects(() => reabrirPublicacaoCancelada(pedidoDeReabrir(), ctx, c.deps), Error, 'Post arquivado');
  assertEquals(c.chamadas.length, 0);

  // Aprovação pendente, reprovada, post fora de pronto ou sem impressão digital: nada reabre.
  const semAprovacao: Array<(t: Tabelas) => void> = [
    (t) => { t.files[0].approval_status = 'pending'; t.files[0].client_decided_at = null; },
    (t) => { t.files[0].approval_status = 'rejected'; },
    (t) => { t.editorial_posts[0].production_status = 'production'; },
    (t) => { t.editorial_post_internal[0].approval_fingerprint = null; },
  ];
  for (const mudar of semAprovacao) {
    const t = base();
    mudar(t);
    const d = montar(t);
    await assertRejects(() => reabrirPublicacaoCancelada(pedidoDeReabrir(), ctx, d.deps), Error, 'sem aprovação atual do cliente');
    assertEquals(d.chamadas.length, 0);
  }

  const e = montar(base());
  await assertRejects(() => reabrirPublicacaoCancelada(pedidoDeReabrir(), ctxDeChave, e.deps), Error, 'mesa:exige_oauth');
  await assertRejects(() => reabrirPublicacaoCancelada(pedidoDeReabrir(), ctxDeOutroCliente, e.deps), DataScopeError);
  assertEquals(e.chamadas.length, 0);
});

Deno.test('reabrir: impressão digital divergente no banco volta como recusa clara', async () => {
  const t = tabelasBase();
  t.editorial_publications.push(publicacao('cancelled'));
  const { deps } = montar(t, { rpcFalha: 'editorial approval snapshot changed; create a revision in the Agenda' });
  await assertRejects(() => reabrirPublicacaoCancelada(pedidoDeReabrir(), ctx, deps), Error, 'Reabrir esconderia essa mudança');
});

// ------------------------------------------------------------------ contrato

Deno.test('erros do banco em frase de gente', () => {
  assert(traduzirErroDaAcao(new Error('Could not find the function public.arquivar_post_editorial_reversivel')).startsWith('aguardando_migracao'));
  assert(traduzirErroDaAcao(new Error('editorial post changed; refresh before archiving')).includes('Leia de novo'));
  assert(traduzirErroDaAcao(new Error('restoring would change the linked task; restore through the Agenda')).includes('tarefa'));
  assert(traduzirErroDaAcao(new Error('the cancelled plan text differs from the approved content; reopen it in the Agenda')).includes('legenda'));
  assert(traduzirErroDaAcao(new Error('editorial post not found or archive access denied')).includes('admin nem gestor'));
  assert(traduzirErroDaAcao(new Error('archived editorial posts are immutable')).includes('imutável'));
  assert(traduzirErroDaAcao(new Error('algo novo')).startsWith('A Agenda recusou: algo novo'));
});

Deno.test('catálogo: três tools de escrita, com confirmar, motivo, versão e idempotência; RPCs na ponte', () => {
  assertEquals(FERRAMENTAS_DAS_ACOES_EDITORIAIS.map((t) => t.name), [
    'aceleriq_arquivar_post',
    'aceleriq_restaurar_post_arquivado',
    'aceleriq_reabrir_publicacao_cancelada',
  ]);
  for (const t of FERRAMENTAS_DAS_ACOES_EDITORIAIS) {
    assertEquals([...t.scopes], ['editorial:write']);
    assertEquals(t.annotations?.readOnlyHint, false);
    const s = t.inputSchema as { additionalProperties: boolean; required: string[]; properties: Record<string, Record<string, unknown>> };
    assertEquals(s.additionalProperties, false);
    for (const campo of ['confirmar', 'motivo', 'expected_version', 'idempotency_key']) assert(s.required.includes(campo), `${t.name}: ${campo}`);
    assertEquals(s.properties.confirmar.const, true);
    assert(!('scheduled_at' in s.properties), `${t.name} não recebe data`);
    assert(t.description.includes('Não agenda') && t.description.includes('chave de API não age'), t.name);
  }
  for (const r of RPCS_DAS_ACOES_EDITORIAIS) assert((RPCS_DA_PONTE as readonly string[]).includes(r), r);
});

Deno.test('entrada inválida: sem confirmar, sem motivo ou com campo a mais é recusada antes de ler', async () => {
  const [arquivar, , reabrir] = FERRAMENTAS_DAS_ACOES_EDITORIAIS;
  await assertRejects(() => Promise.resolve(arquivar.handler({ ...pedidoDoPost(), confirmar: false }, ctx)), Error, 'Invalid input');
  await assertRejects(() => Promise.resolve(arquivar.handler({ ...pedidoDoPost(), motivo: 'curto' }, ctx)), Error, 'Invalid input');
  await assertRejects(() => Promise.resolve(reabrir.handler({ ...pedidoDeReabrir(), scheduled_at: '2026-12-10T12:00:00-03:00' }, ctx)), Error, 'Invalid input');
});
