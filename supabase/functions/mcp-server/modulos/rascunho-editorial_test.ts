// MCP 2.51.0 (02/12/2026): rascunho editorial privado, sem banco nem rede. Dados sintéticos.
import { assert, assertEquals, assertRejects, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import type { AuthContext } from '../../_shared/mcp-auth.ts';
import { DataScopeError } from '../../_shared/mcp-auth.ts';
import { motivoDoFechamento, projetarRascunho, rascunhoVigente } from '../../_shared/rascunho-editorial.ts';
import { instanteComFuso } from './rascunho-editorial-entrada.ts';
import { type DependenciasDoRascunho, editarRascunhoEditorial, editarRascunhoSchema, NOME_RASCUNHO, patchDoRascunho } from './rascunho-editorial.ts';
import { bancoFalso, type Linha, type OpcoesDoBanco, type Tabelas, trilhaDeAuditoria, umaVezFalso } from './banco-falso-de-arquivos_test_util.ts';
import { ErroDaFerramenta } from './robustez.ts';

const CLIENTE_A = '00000000-0000-4000-8000-0000000000aa';
const CLIENTE_B = '00000000-0000-4000-8000-0000000000bb';
const PROJETO = '33333333-3333-4333-8333-333333333333';
const POST = '55555555-5555-4555-8555-555555555501';
const ARQUIVO = '44444444-4444-4444-8444-444444444401';
const AGORA = Date.parse('2026-12-02T12:00:00Z');
const LEGENDA = 'Primeira linha do gancho.\n\nSegunda linha com o detalhe.\n#hashtag';
const QUANDO = '2026-12-10T09:30:00-03:00';

const ctx: AuthContext = {
  keyId: '00000000-0000-0000-0000-000000000001',
  keyName: 'test-key',
  scopes: ['editorial:write'],
  origin: 'test',
  correlationId: '00000000-0000-0000-0000-0000000000cc',
  dataScope: { unrestricted: false, clientIds: [CLIENTE_A], principalUserId: '00000000-0000-0000-0000-000000000001', source: 'oauth' },
};
const ctxDeOutro: AuthContext = { ...ctx, dataScope: { ...ctx.dataScope, clientIds: [CLIENTE_B] } };

/** Post avulso de Arquivos: pronto, interno, sem trabalho do Estúdio e sem publicação. */
function avulso(extra: { post?: Linha; interno?: Linha; arquivo?: Linha; publicacoes?: Linha[]; trabalhos?: Linha[] } = {}): Tabelas {
  return {
    editorial_posts: [{
      id: POST, client_id: CLIENTE_A, project_id: PROJETO, title: 'Post de Arquivos', default_caption: 'Legenda do portal',
      content_type: 'static', production_status: 'ready', version: 3, archived_at: null, primary_file_id: ARQUIVO, ...extra.post,
    }],
    editorial_post_internal: [{
      post_id: POST, client_id: CLIENTE_A, approval_fingerprint: 'a'.repeat(64), rascunho_titulo: null, rascunho_legenda: null,
      rascunho_planejado_em: null, rascunho_versao: 0, rascunho_post_versao: null, ...extra.interno,
    }],
    files: [{
      id: ARQUIVO, client_id: CLIENTE_A, project_id: PROJETO, parent_file_id: null, archived_at: null, visibility: 'internal',
      agency_approval_status: 'not_requested', approval_status: 'none', locked_at: null, ...extra.arquivo,
    }],
    editorial_publications: extra.publicacoes ?? [],
    estudio_trabalhos: extra.trabalhos ?? [],
  };
}

/** RPC de mentira com a mesma regra de escrita da SQL: só mexe em editorial_post_internal. */
function rpcFalsa(tabelas: Tabelas) {
  const chamadas: Array<Record<string, unknown>> = [];
  const rpc = (async (nome: string, args: Record<string, unknown>) => {
    chamadas.push({ nome, ...args });
    const interno = tabelas.editorial_post_internal.find((l) => l.post_id === args.p_post_id)!;
    const post = tabelas.editorial_posts.find((l) => l.id === args.p_post_id)!;
    if (interno.rascunho_versao !== args.p_expected_version) throw new Error('O rascunho mudou desde a leitura. Leia de novo e repita com a versão atual.');
    const patch = args.p_patch as Record<string, string | null>;
    if ('titulo' in patch) interno.rascunho_titulo = patch.titulo;
    if ('legenda' in patch) interno.rascunho_legenda = patch.legenda;
    if ('planejado_em' in patch) interno.rascunho_planejado_em = patch.planejado_em;
    interno.rascunho_versao = Number(interno.rascunho_versao) + 1;
    interno.rascunho_post_versao = post.version;
    return {
      post_id: post.id, client_id: post.client_id, changed: true, rascunho_versao: interno.rascunho_versao, post_version: post.version,
      titulo: interno.rascunho_titulo, legenda: interno.rascunho_legenda, planejado_em: interno.rascunho_planejado_em,
    };
  }) as never;
  return { rpc, chamadas };
}

function montar(tabelas: Tabelas, opcoes: OpcoesDoBanco = {}) {
  const banco = bancoFalso(tabelas, opcoes);
  const { rpc, chamadas } = rpcFalsa(tabelas);
  const deps: DependenciasDoRascunho = { banco: banco as never, rpc, umaVez: umaVezFalso(), agora: () => AGORA };
  return { banco, deps, chamadas };
}

const copia = <T>(v: T): T => JSON.parse(JSON.stringify(v));

// ------------------------------------------------------------------ regras puras

Deno.test('data e hora: só ISO 8601 com fuso explícito', () => {
  assertEquals(instanteComFuso(QUANDO), Date.parse('2026-12-10T12:30:00Z'));
  assertEquals(instanteComFuso('2026-12-10T12:30:00Z'), Date.parse('2026-12-10T12:30:00Z'));
  assertEquals(instanteComFuso('2026-12-10T09:30-03:00'), Date.parse('2026-12-10T12:30:00Z'));
  for (const ruim of ['2026-12-10T09:30:00', '2026-12-10', '2026-12-10 09:30:00-03:00', '10/12/2026 09:30', '2026-13-01T09:00:00Z', '2026-02-31T09:00:00-03:00', '2026-12-10T25:00:00Z', '']) {
    assertEquals(instanteComFuso(ruim), null, ruim);
  }
});

Deno.test('schema: qualquer combinação válida; estrito; confirmar exige chave e versão; null limpa', () => {
  const ok = (v: Record<string, unknown>) => editarRascunhoSchema.safeParse({ post_id: POST, ...v }).success;
  assert(ok({ titulo: 'Só o título' }));
  assert(ok({ legenda: LEGENDA }));
  assert(ok({ planejado_em: QUANDO }));
  assert(ok({ titulo: 'T', legenda: LEGENDA, planejado_em: QUANDO }));
  assert(ok({ planejado_em: null }), 'null limpa');
  assert(ok({ titulo: 'T', confirmar: true, expected_version: 0, idempotency_key: 'rascunho-0001' }));
  assert(!ok({}), 'sem nenhum campo');
  assert(!ok({ titulo: 'T', confirmar: true, expected_version: 0 }), 'sem chave');
  assert(!ok({ titulo: 'T', confirmar: true, idempotency_key: 'rascunho-0001' }), 'sem versão');
  assert(!ok({ planejado_em: '2026-12-10T09:30:00' }), 'sem fuso');
  assert(!ok({ titulo: 'duas\nlinhas' }), 'título em uma linha');
  assert(!ok({ legenda: 'x'.repeat(2201) }));
  for (const fora of ['scheduled_at', 'publications', 'external_account_id', 'client_id', 'production_status', 'enviar_para_aprovacao']) {
    assert(!ok({ titulo: 'T', [fora]: 'x' }), `${fora} não entra`);
  }
  const p = editarRascunhoSchema.parse({ post_id: POST, legenda: `  ${LEGENDA}  ` });
  assertEquals(p.legenda, LEGENDA, 'apara as bordas e mantém as quebras de linha');
  assertEquals(patchDoRascunho(p), { legenda: LEGENDA }, 'só as chaves que vieram');
});

// ------------------------------------------------------------------ regressão do caso de aceite

Deno.test('aceite: post ready interno avulso mantém o MESMO id; legenda multilinha e hora privada; portal e publicações intactos', async () => {
  const t = avulso();
  const postAntes = copia(t.editorial_posts[0]);
  const arquivoAntes = copia(t.files[0]);
  const { banco, deps, chamadas } = montar(t);

  const sim = await editarRascunhoEditorial({ post_id: POST, titulo: 'Título revisado', legenda: LEGENDA, planejado_em: QUANDO }, ctx, deps);
  assertEquals(sim.simulacao, true);
  assertEquals(sim.pode_editar, true);
  assertEquals(sim.expected_version, 0);
  assertEquals(chamadas.length, 0, 'simulação não chama a RPC');

  const r = await editarRascunhoEditorial(
    { post_id: POST, titulo: 'Título revisado', legenda: LEGENDA, planejado_em: QUANDO, confirmar: true, expected_version: 0, idempotency_key: 'rascunho-0001' },
    ctx,
    deps,
  );
  assertEquals(r.post_id, POST, 'mesmo post');
  assertEquals(r.mudou, true);
  assertEquals(chamadas.length, 1);
  assertEquals(chamadas[0].nome, 'editar_rascunho_editorial');
  assertEquals(chamadas[0].p_post_id, POST);
  assertEquals(chamadas[0].p_patch, { titulo: 'Título revisado', legenda: LEGENDA, planejado_em: QUANDO });
  const rascunho = r.rascunho as Record<string, unknown>;
  assertEquals(rascunho.legenda, LEGENDA, 'as quebras de linha ficam');
  assertEquals(rascunho.planejado_em, QUANDO);
  assertEquals(rascunho.versao, 1);

  // Nada duplicado, nada no que o cliente lê, nenhuma publicação, nenhum trabalho do Estúdio.
  assertEquals(t.editorial_posts.length, 1, 'não duplica o post');
  assertEquals(t.editorial_posts[0], postAntes, 'título e legenda do portal intactos');
  assertEquals(t.editorial_publications, [], 'nenhuma publicação (nem planned)');
  assertEquals(t.estudio_trabalhos, [], 'nenhum trabalho do Estúdio inventado');
  assertEquals(t.files[0], arquivoAntes, 'arquivo e aprovação intactos');
  assertEquals(banco.updates.length, 0, 'a chave de serviço só lê; quem escreve é a RPC');
  assertEquals(t.editorial_post_internal[0].approval_fingerprint, 'a'.repeat(64), 'o hash calculado no primeiro save fica intacto');

  // A grade de Redes projeta o rascunho: post avulso tinha data null e passa a ter a hora privada.
  const interno = t.editorial_post_internal[0] as never;
  const fatos = { production_status: 'ready', version: 3, arquivo: t.files[0] as never, cards: [], publicacoes: [], trabalho: null };
  const visto = projetarRascunho({ titulo: 'Post de Arquivos', legenda: 'Legenda do portal', data: null, data_confirmada: false }, interno, fatos);
  assertEquals(visto.titulo, 'Título revisado');
  assertEquals(visto.legenda, LEGENDA);
  assertEquals(visto.data, QUANDO);
  assertEquals(visto.data_confirmada, false, 'data de rascunho nunca conta como confirmada');
  assertEquals(visto.rascunho, { titulo: true, legenda: true, data: true, versao: 1 });
});

Deno.test('combinação parcial: só a data não mexe em título nem legenda; null limpa um campo', async () => {
  const t = avulso({ interno: { rascunho_titulo: 'Já tinha', rascunho_legenda: 'Texto', rascunho_versao: 2, rascunho_post_versao: 3 } });
  const { deps, chamadas } = montar(t);
  await editarRascunhoEditorial({ post_id: POST, planejado_em: QUANDO, confirmar: true, expected_version: 2, idempotency_key: 'rascunho-0002' }, ctx, deps);
  assertEquals(chamadas[0].p_patch, { planejado_em: QUANDO });
  assertEquals(t.editorial_post_internal[0].rascunho_titulo, 'Já tinha');
  await editarRascunhoEditorial({ post_id: POST, legenda: null, confirmar: true, expected_version: 3, idempotency_key: 'rascunho-0003' }, ctx, deps);
  assertEquals(chamadas[1].p_patch, { legenda: null });
  assertEquals(t.editorial_post_internal[0].rascunho_legenda, null);
  assertEquals(t.editorial_post_internal[0].rascunho_planejado_em, QUANDO);
});

// ------------------------------------------------------------------ fechado para conteúdo encaminhado

Deno.test('fechado: aprovação em curso, imagem fora do interno, publicação viva e Estúdio encaminhado não gravam', async () => {
  const casos: Array<[string, Parameters<typeof avulso>[0], string]> = [
    ['revisão da agência em curso', { arquivo: { agency_approval_status: 'pending' } }, 'saiu do interno'],
    ['aguardando o cliente', { arquivo: { visibility: 'approval', approval_status: 'pending', agency_approval_status: 'approved' } }, 'saiu do interno'],
    ['aprovado e travado', { arquivo: { visibility: 'approval', approval_status: 'approved', locked_at: '2026-12-01T00:00:00Z' } }, 'saiu do interno'],
    ['publicação planejada', { publicacoes: [{ id: 'p1', post_id: POST, status: 'planned' }] }, 'já tem publicação'],
    ['publicação agendada', { publicacoes: [{ id: 'p1', post_id: POST, status: 'scheduled' }] }, 'já tem publicação'],
    ['publicada', { publicacoes: [{ id: 'p1', post_id: POST, status: 'published' }] }, 'já tem publicação'],
    ['Estúdio encaminhado', { trabalhos: [{ id: 't1', post_id: POST, client_id: CLIENTE_A, entrega_status: 'aguardando_cliente', aprovado_em: null }] }, 'Estúdio'],
    ['sem arquivo', { post: { primary_file_id: null } }, 'arquivo principal'],
    ['cancelado', { post: { production_status: 'cancelled' } }, 'indisponível'],
  ];
  for (const [nome, extra, trecho] of casos) {
    const t = avulso(extra);
    const { deps, chamadas } = montar(t);
    const sim = await editarRascunhoEditorial({ post_id: POST, titulo: 'T' }, ctx, deps);
    assertEquals(sim.pode_editar, false, nome);
    assertStringIncludes(String(sim.motivo), trecho, nome);
    const e = await assertRejects(
      () => editarRascunhoEditorial({ post_id: POST, titulo: 'T', confirmar: true, expected_version: 0, idempotency_key: 'rascunho-fech' }, ctx, deps),
      Error,
    );
    assertStringIncludes(e.message, trecho, nome);
    assertEquals(chamadas.length, 0, `${nome}: a RPC nem é chamada`);
    assertEquals(t.editorial_post_internal[0].rascunho_titulo, null, nome);
  }
  // Publicação cancelada e trabalho ainda não entregue não fecham.
  const aberto = avulso({
    publicacoes: [{ id: 'p1', post_id: POST, status: 'cancelled' }],
    trabalhos: [{ id: 't1', post_id: POST, client_id: CLIENTE_A, entrega_status: null, aprovado_em: null }],
  });
  assertEquals((await editarRascunhoEditorial({ post_id: POST, titulo: 'T' }, ctx, montar(aberto).deps)).pode_editar, true);
});

Deno.test('projeção: rascunho obsoleto some e a data real sempre ganha', () => {
  const r = { rascunho_titulo: 'Rascunho', rascunho_legenda: 'Legenda do rascunho', rascunho_planejado_em: QUANDO, rascunho_versao: 4, rascunho_post_versao: 3, approval_fingerprint: null };
  const arquivo = { parent_file_id: null, archived_at: null, visibility: 'internal', agency_approval_status: 'not_requested', approval_status: 'none', locked_at: null };
  const fatos = { production_status: 'ready', version: 3, arquivo, cards: [], publicacoes: [] as string[], trabalho: null };
  const base = { titulo: 'Do post', legenda: 'Do post', data: null, data_confirmada: false };
  assert(rascunhoVigente(r, fatos));

  // Data real (publicação agendada ou data do Estúdio) ganha; título e legenda do rascunho seguem.
  const comDataReal = projetarRascunho({ ...base, data: '2026-12-20T15:00:00+00:00', data_confirmada: true }, r, fatos);
  assertEquals(comDataReal.data, '2026-12-20T15:00:00+00:00');
  assertEquals(comDataReal.data_confirmada, true);
  assertEquals(comDataReal.rascunho?.data, false);
  assertEquals(comDataReal.titulo, 'Rascunho');

  // Obsoleto: cada um destes devolve a base intacta.
  const obsoletos = [
    { ...fatos, version: 4 }, // o post mudou na Agenda depois do rascunho
    { ...fatos, publicacoes: ['planned'] },
    { ...fatos, publicacoes: ['cancelled', 'scheduled'] },
    { ...fatos, arquivo: { ...arquivo, visibility: 'approval', approval_status: 'pending' } },
    { ...fatos, arquivo: { ...arquivo, locked_at: '2026-12-01T00:00:00Z' } },
    { ...fatos, arquivo: null },
    { ...fatos, cards: [{ ...arquivo, agency_approval_status: 'pending' }] },
    { ...fatos, trabalho: { entrega_status: 'aguardando_agencia', aprovado_em: null } },
    { ...fatos, production_status: 'cancelled' },
  ];
  for (const f of obsoletos) assertEquals(projetarRascunho(base, r, f), { ...base, rascunho: null }, JSON.stringify(f));
  assertEquals(projetarRascunho(base, { ...r, rascunho_post_versao: null }, fatos).rascunho, null, 'sem versão de base');
  assertEquals(projetarRascunho(base, null, fatos).rascunho, null);
  assertEquals(motivoDoFechamento(r, { ...fatos, publicacoes: ['cancelled'] }), null, 'cancelada não fecha');
});

// ------------------------------------------------------------------ cliente, versão, idempotência, migração

Deno.test('proteção de cliente: post de outro cliente é fora do escopo, sem detalhe e sem RPC', async () => {
  const t = avulso();
  const { deps, chamadas } = montar(t);
  await assertRejects(() => editarRascunhoEditorial({ post_id: POST, titulo: 'T' }, ctxDeOutro, deps), DataScopeError);
  await assertRejects(
    () => editarRascunhoEditorial({ post_id: POST, titulo: 'T', confirmar: true, expected_version: 0, idempotency_key: 'rascunho-fora' }, ctxDeOutro, deps),
    DataScopeError,
  );
  assertEquals(chamadas.length, 0);
});

Deno.test('versão: expected_version velha é recusada antes da RPC; recusa da RPC (corrida) sobe sem gravar de novo', async () => {
  const t = avulso({ interno: { rascunho_versao: 5, rascunho_post_versao: 3, rascunho_titulo: 'Atual' } });
  const { deps, chamadas } = montar(t);
  const e = await assertRejects(
    () => editarRascunhoEditorial({ post_id: POST, titulo: 'Novo', confirmar: true, expected_version: 4, idempotency_key: 'rascunho-velha' }, ctx, deps),
    Error,
  );
  assertStringIncludes(e.message, 'versão atual 5');
  assertEquals(chamadas.length, 0);

  // Corrida: outro pedido grava entre a leitura e a RPC. A RPC (que trava a linha) recusa.
  const corrida: DependenciasDoRascunho = {
    ...deps,
    rpc: (async () => { throw new Error('mesa:rpc_recusada editar_rascunho_editorial: O rascunho mudou desde a leitura. Leia de novo e repita com a versão atual.'); }) as never,
  };
  const e2 = await assertRejects(
    () => editarRascunhoEditorial({ post_id: POST, titulo: 'Novo', confirmar: true, expected_version: 5, idempotency_key: 'rascunho-corrida' }, ctx, corrida),
    Error,
  );
  assertStringIncludes(e2.message, 'mesa:rpc_recusada');
  assertStringIncludes(e2.message, 'mudou desde a leitura');
  assertEquals(t.editorial_post_internal[0].rascunho_titulo, 'Atual');
});

Deno.test('idempotência: simulação com a chave não vira replay; repetir a chamada confirmada não grava de novo', async () => {
  const t = avulso();
  const banco = bancoFalso(t);
  const { rpc, chamadas } = rpcFalsa(t);
  const trilha = trilhaDeAuditoria();
  const deps: DependenciasDoRascunho = { banco: banco as never, rpc, umaVez: trilha.umaVez, agora: () => AGORA };
  const handler = (input: unknown, c: AuthContext) => editarRascunhoEditorial(editarRascunhoSchema.parse(input), c, deps);
  const chamar = (args: Record<string, unknown>) => trilha.chamar(NOME_RASCUNHO, handler, args, ctx);

  const sim = await chamar({ post_id: POST, legenda: LEGENDA, idempotency_key: 'rascunho-p1a-01' });
  assertEquals(sim.simulacao, true);
  const feito = await chamar({ post_id: POST, legenda: LEGENDA, confirmar: true, expected_version: 0, idempotency_key: 'rascunho-p1a-01' });
  assertEquals(feito.replay, undefined, 'a simulação com a mesma chave não é replay');
  assertEquals(feito.mudou, true);
  assertEquals(chamadas.length, 1);

  // Mesma chamada de novo: a versão já é 1, mas o replay vem ANTES da conferência de versão.
  const replay = await chamar({ post_id: POST, legenda: LEGENDA, confirmar: true, expected_version: 0, idempotency_key: 'rascunho-p1a-01' });
  assertEquals(replay.replay, true);
  assertEquals(chamadas.length, 1, 'não gravou de novo');
  assertEquals(t.editorial_post_internal[0].rascunho_versao, 1);
});

Deno.test('migração pendente: coluna ou RPC ausente responde aguardando_migracao, sem gravar', async () => {
  const t = avulso();
  const banco = bancoFalso(t);
  const semColuna = {
    from(tabela: string) {
      if (tabela !== 'editorial_post_internal') return banco.from(tabela);
      const q: Record<string, unknown> = {};
      q.select = () => q;
      q.eq = () => q;
      q.maybeSingle = () => Promise.resolve({ data: null, error: { code: '42703', message: 'column editorial_post_internal.rascunho_titulo does not exist' } });
      return q;
    },
  };
  const deps: DependenciasDoRascunho = { banco: semColuna as never, rpc: (async () => ({})) as never, umaVez: umaVezFalso(), agora: () => AGORA };
  const e = await assertRejects(() => editarRascunhoEditorial({ post_id: POST, titulo: 'T' }, ctx, deps), ErroDaFerramenta);
  assertEquals(e.codigo, 'aguardando_migracao');

  const semRpc = montar(avulso());
  const depsSemRpc: DependenciasDoRascunho = {
    ...semRpc.deps,
    rpc: (async () => { throw Object.assign(new Error('Could not find the function public.editar_rascunho_editorial'), { code: 'PGRST202' }); }) as never,
  };
  const e2 = await assertRejects(
    () => editarRascunhoEditorial({ post_id: POST, titulo: 'T', confirmar: true, expected_version: 0, idempotency_key: 'rascunho-semrpc' }, ctx, depsSemRpc),
    ErroDaFerramenta,
  );
  assertEquals(e2.codigo, 'aguardando_migracao');
});

Deno.test('data planejada: instante no passado é recusado', async () => {
  const { deps } = montar(avulso());
  await assertRejects(() => editarRascunhoEditorial({ post_id: POST, planejado_em: '2026-12-01T09:00:00-03:00' }, ctx, deps), Error, 'já passou');
});
