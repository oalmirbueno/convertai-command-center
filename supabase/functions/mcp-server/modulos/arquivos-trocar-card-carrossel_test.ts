// MCP 2.51.0 (02/12/2026): trocar um card do carrossel de Arquivos, sem banco nem rede. Dados sintéticos.
import { assert, assertEquals, assertRejects, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import type { AuthContext } from '../../_shared/mcp-auth.ts';
import { DataScopeError } from '../../_shared/mcp-auth.ts';
import { CAPA_NAO_TROCA, nomeDoCardSubstituido, ordenarComoOPainel, planoDaTroca } from './carrossel-de-arquivos.ts';
import {
  type DependenciasDaTroca,
  NOME_TROCAR_CARD,
  trocarCardDeCarrossel,
  trocarCardSchema,
} from './arquivos-trocar-card-carrossel.ts';
import { bancoFalso, type Linha, type Tabelas, trilhaDeAuditoria, umaVezFalso } from './banco-falso-de-arquivos_test_util.ts';
import { ErroDaFerramenta } from './robustez.ts';

const CLIENTE_A = '00000000-0000-4000-8000-0000000000aa';
const CLIENTE_B = '00000000-0000-4000-8000-0000000000bb';
const PROJETO = '33333333-3333-4333-8333-333333333333';
const OUTRO_PROJETO = '33333333-3333-4333-8333-333333333399';
const id = (n: number) => `44444444-4444-4444-8444-4444444444${String(n).padStart(2, '0')}`;
const RAIZ = id(1);
const NOVO = id(9);

const ctx: AuthContext = {
  keyId: '00000000-0000-0000-0000-000000000001',
  keyName: 'test-key',
  scopes: ['files:write'],
  origin: 'test',
  correlationId: '00000000-0000-0000-0000-0000000000cc',
  dataScope: { unrestricted: false, clientIds: [CLIENTE_A], principalUserId: '00000000-0000-0000-0000-000000000001', source: 'oauth' },
};
const ctxDeOutro: AuthContext = { ...ctx, dataScope: { ...ctx.dataScope, clientIds: [CLIENTE_B] } };

function arquivo(n: number, extra: Linha = {}): Linha {
  return {
    id: id(n), client_id: CLIENTE_A, project_id: PROJETO, parent_file_id: null, revision_of_file_id: null,
    file_name: `solto-0${n}.png`, file_type: null, folder: 'entregas', caption: null,
    mime_type: 'image/png', extension: 'png', storage_bucket: 'files',
    storage_path: `${CLIENTE_A}/${id(n)}/v1/arte.png`, file_url: `mcp-files://${CLIENTE_A}/${id(n)}/v1/arte.png`,
    status: 'ready', archived_at: null, visibility: 'internal', agency_approval_status: 'not_requested',
    approval_status: 'none', locked_at: null, created_at: `2026-11-19T10:0${n}:00Z`,
    ...extra,
  };
}

/** Carrossel de 5 já agrupado (raiz + 4 filhos "Black (i/5)") e uma imagem solta (9). */
function carrossel(extra: { novo?: Linha; raiz?: Linha; filho3?: Linha; outras?: Tabelas } = {}): Tabelas {
  const card = (n: number, mais: Linha = {}) =>
    arquivo(n, { parent_file_id: RAIZ, file_name: `Black (${n}/5)`, file_type: 'carrossel', folder: 'materiais', ...mais });
  return {
    files: [
      arquivo(1, { file_name: 'Black', file_type: 'carrossel', folder: 'materiais', caption: 'Legenda da raiz', ...extra.raiz }),
      card(2), card(3, extra.filho3), card(4), card(5),
      arquivo(9, { file_name: 'card novo.png', ...extra.novo }),
    ],
    editorial_posts: [],
    editorial_post_internal: [],
    editorial_publications: [],
    estudio_trabalhos: [],
    ...extra.outras,
  };
}

/**
 * RPC de mentira com a regra da SQL trocar_card_de_carrossel: confere o estado esperado
 * (o que a tool leu) e muda as DUAS linhas de uma vez, ou nenhuma.
 */
function rpcFalsa(tabelas: Tabelas, antes?: (n: number) => void) {
  const chamadas: Array<Record<string, unknown>> = [];
  const rpc = (async (nome: string, args: Record<string, unknown>) => {
    chamadas.push({ nome, ...args });
    antes?.(chamadas.length);
    const linha = (x: unknown) => tabelas.files.find((f) => f.id === x)!;
    const raiz = linha(args.p_root_file_id);
    const antigo = linha(args.p_card_antigo_id);
    const novo = linha(args.p_card_novo_id);
    const esperado = args.p_esperado as { filhos: string[]; nome_do_antigo: string; nome_do_novo: string; caminho_do_novo: string | null };
    const filhos = tabelas.files.filter((f) => f.parent_file_id === raiz.id).map((f) => String(f.id)).sort();
    const interno = (f: Linha) => !f.locked_at && f.visibility === 'internal' && f.agency_approval_status === 'not_requested' && f.approval_status === 'none';
    if (!interno(raiz)) throw new Error('O carrossel já entrou na aprovação ou está travado. Retire da aprovação antes de trocar um card.');
    if (antigo.parent_file_id !== raiz.id) throw new Error('O card antigo não é card deste carrossel.');
    if (
      JSON.stringify(filhos) !== JSON.stringify([...esperado.filhos].sort()) || antigo.file_name !== esperado.nome_do_antigo ||
      novo.file_name !== esperado.nome_do_novo || (novo.storage_path ?? null) !== esperado.caminho_do_novo || novo.parent_file_id
    ) {
      throw new Error('O carrossel mudou desde a leitura (outro pedido mexeu nos cards). Leia de novo antes de trocar.');
    }
    const nomeDoAntigo = antigo.file_name;
    Object.assign(antigo, { parent_file_id: null, file_name: args.p_nome_do_antigo });
    Object.assign(novo, { parent_file_id: raiz.id, file_name: nomeDoAntigo, file_type: 'carrossel', folder: 'materiais' });
    return { root_file_id: raiz.id, client_id: raiz.client_id, total: filhos.length + 1 };
  }) as never;
  return { rpc, chamadas };
}

function montar(tabelas: Tabelas, antes?: (n: number) => void) {
  const banco = bancoFalso(tabelas);
  const { rpc, chamadas } = rpcFalsa(tabelas, antes);
  const auditorias: Linha[] = [];
  const deps: DependenciasDaTroca = {
    banco: banco as never,
    rpc,
    umaVez: umaVezFalso(),
    auditar: (async (e: Linha) => { auditorias.push(e); }) as never,
  };
  return { banco, deps, chamadas, auditorias };
}

const ordemNoPainel = (t: Tabelas) => {
  const raiz = t.files.find((f) => f.id === RAIZ)!;
  return ordenarComoOPainel(raiz as never, t.files.filter((f) => f.parent_file_id === RAIZ) as never[]).map((f) => (f as { id: string }).id);
};
const caminhos = (t: Tabelas) => Object.fromEntries(t.files.map((f) => [String(f.id), `${f.storage_bucket}|${f.storage_path}|${f.file_url}`]));
const pedido = (extra: Record<string, unknown> = {}) => ({ root_file_id: RAIZ, card_antigo_id: id(3), card_novo_id: NOVO, ...extra });

// ------------------------------------------------------------------ schema e regras puras

Deno.test('schema: estrito; confirmar=true exige idempotency_key; nada de storage, aprovação ou portal na entrada', () => {
  assert(trocarCardSchema.safeParse(pedido()).success, 'simulação sem chave');
  assert(!trocarCardSchema.safeParse(pedido({ confirmar: true })).success);
  assert(trocarCardSchema.safeParse(pedido({ confirmar: true, idempotency_key: 'trocar-0001' })).success);
  for (const fora of ['storage_path', 'apagar', 'visibility', 'approval_status', 'callback_url', 'file_ids', 'posicao']) {
    assert(!trocarCardSchema.safeParse(pedido({ [fora]: 'x' })).success, `${fora} não entra`);
  }
  assert(!trocarCardSchema.safeParse({ root_file_id: RAIZ, card_antigo_id: 'x', card_novo_id: NOVO }).success);
});

Deno.test('plano: a capa (raiz) é recusada com o diagnóstico explícito e o resto continua valendo', () => {
  const t = carrossel();
  const filhos = t.files.filter((f) => f.parent_file_id === RAIZ) as never[];
  const por = (x: string) => t.files.find((f) => f.id === x) as never;
  const capa = planoDaTroca(RAIZ, RAIZ, NOVO, por(RAIZ), filhos, por(RAIZ), por(NOVO), false, () => true);
  assertEquals(capa.problemas, [CAPA_NAO_TROCA]);
  assertStringIncludes(CAPA_NAO_TROCA, 'o id dela é o id do carrossel');
  // O mesmo carrossel aceita trocar qualquer filho.
  for (const n of [2, 3, 4, 5]) {
    const p = planoDaTroca(RAIZ, id(n), NOVO, por(RAIZ), filhos, por(id(n)), por(NOVO), false, () => true);
    assertEquals(p.problemas, [], `card ${n}`);
    assertEquals(p.posicao, n);
    assertEquals(p.total, 5);
    assertEquals(p.nome_do_novo, `Black (${n}/5)`);
    assertEquals(p.ordem_confere, true);
  }
  assertEquals(nomeDoCardSubstituido('Black (3/5)', 3), 'Black · substituído (era a posição 3)');
});

// ------------------------------------------------------------------ handler

Deno.test('simulação não escreve e devolve posição e ordem antes e depois', async () => {
  const t = carrossel();
  const { banco, deps, chamadas } = montar(t);
  const r = await trocarCardDeCarrossel(pedido(), ctx, deps);
  assertEquals(r.simulacao, true);
  assertEquals(r.pode_trocar, true);
  const plano = r.plano as Record<string, unknown>;
  assertEquals(plano.posicao, 3);
  assertEquals(plano.total, 5);
  assertEquals(plano.ordem_antes, [RAIZ, id(2), id(3), id(4), id(5)]);
  assertEquals(plano.ordem_depois, [RAIZ, id(2), NOVO, id(4), id(5)]);
  assertEquals(chamadas.length, 0);
  assertEquals(banco.updates.length, 0);
});

Deno.test('aceite: troca do filho preserva raiz, posição, total, ids e TODOS os objetos de storage; nada é apagado', async () => {
  const t = carrossel();
  const storageAntes = caminhos(t);
  const idsAntes = t.files.map((f) => f.id);
  const raizAntes = JSON.parse(JSON.stringify(t.files[0]));
  const vizinhosAntes = JSON.parse(JSON.stringify(t.files.filter((f) => [id(2), id(4), id(5)].includes(String(f.id)))));
  const nomesECaminhosAntes = Object.fromEntries(t.files.filter((f) => f.parent_file_id === RAIZ)
    .map((f) => [String(f.id), [f.file_name, f.storage_path ?? null]]));
  const { banco, deps, chamadas, auditorias } = montar(t);

  const r = await trocarCardDeCarrossel(pedido({ confirmar: true, idempotency_key: 'trocar-0001' }), ctx, deps);
  assertEquals(r.ja_trocado, false);
  assertEquals(r.root_file_id, RAIZ);
  assertEquals(r.posicao, 3);
  assertEquals(r.total, 5);
  assertEquals(r.rotulo, 'Carrossel · 5');
  assertEquals(chamadas.length, 1, 'uma RPC só, uma transação só');
  assertEquals(chamadas[0].nome, 'trocar_card_de_carrossel');
  assertEquals(chamadas[0].p_esperado, {
    filhos: [id(2), id(3), id(4), id(5)], nomes_e_caminhos: nomesECaminhosAntes, nome_do_antigo: 'Black (3/5)', nome_do_novo: 'card novo.png', caminho_do_novo: `${CLIENTE_A}/${NOVO}/v1/arte.png`,
  });
  assertEquals(banco.updates.length, 0, 'a chave de serviço só lê: nenhum UPDATE solto que deixe carrossel pela metade');

  // Ordem e posição no painel, pela regra do painel.
  assertEquals(ordemNoPainel(t), [RAIZ, id(2), NOVO, id(4), id(5)]);
  const novo = t.files.find((f) => f.id === NOVO)!;
  const antigo = t.files.find((f) => f.id === id(3))!;
  assertEquals(novo.parent_file_id, RAIZ);
  assertEquals(novo.file_name, 'Black (3/5)');
  assertEquals(antigo.parent_file_id, null, 'o antigo sai do grupo');
  assertEquals(antigo.file_name, 'Black · substituído (era a posição 3)');
  assertEquals(antigo.archived_at, null, 'o registro continua vivo');

  // Raiz, vizinhos, ids e storage: iguais.
  assertEquals(t.files[0], raizAntes, 'raiz intacta (id, nome, legenda)');
  assertEquals(t.files.filter((f) => [id(2), id(4), id(5)].includes(String(f.id))), vizinhosAntes);
  assertEquals(t.files.map((f) => f.id), idsAntes, 'nenhum registro criado ou apagado');
  assertEquals(caminhos(t), storageAntes, 'bucket, caminho e URL de todos os arquivos iguais');
  for (const f of t.files) {
    assertEquals([f.visibility, f.agency_approval_status, f.approval_status, f.locked_at], ['internal', 'not_requested', 'none', null], 'aprovação intacta');
  }
  assertEquals(auditorias.length, 1, 'os nomes de antes ficam na trilha');
  assertStringIncludes(String(r.observacao), 'Nada foi apagado');

  // Sem o recibo da primeira chave, um filho já ocupado não comprova a troca pedida.
  await assertRejects(() => trocarCardDeCarrossel(pedido({ confirmar: true, idempotency_key: 'trocar-0002' }), ctx, deps), Error, 'card antigo não é card');
  assertEquals(chamadas.length, 1);
});

Deno.test('capa: pedir a raiz como card antigo é recusado com o motivo, na simulação e na execução', async () => {
  const t = carrossel();
  const { deps, chamadas } = montar(t);
  const sim = await trocarCardDeCarrossel(pedido({ card_antigo_id: RAIZ }), ctx, deps);
  assertEquals(sim.pode_trocar, false);
  assertEquals((sim.plano as { problemas: string[] }).problemas, [CAPA_NAO_TROCA]);
  const e = await assertRejects(
    () => trocarCardDeCarrossel(pedido({ card_antigo_id: RAIZ, confirmar: true, idempotency_key: 'trocar-capa' }), ctx, deps),
    Error,
  );
  assertStringIncludes(e.message, 'a capa é a raiz do carrossel');
  assertEquals(chamadas.length, 0);
  assertEquals(ordemNoPainel(t), [RAIZ, id(2), id(3), id(4), id(5)]);
});

Deno.test('fora do escopo: carrossel de outro cliente, card novo de outro cliente e outro projeto', async () => {
  // Credencial de outro cliente: nada sai com detalhe.
  const a = montar(carrossel());
  await assertRejects(() => trocarCardDeCarrossel(pedido(), ctxDeOutro, a.deps), DataScopeError);
  await assertRejects(() => trocarCardDeCarrossel(pedido({ confirmar: true, idempotency_key: 'trocar-fora' }), ctxDeOutro, a.deps), DataScopeError);
  assertEquals(a.chamadas.length, 0);

  // Card novo de outro cliente: fora do escopo desta credencial.
  const b = montar(carrossel({ novo: { client_id: CLIENTE_B } }));
  await assertRejects(() => trocarCardDeCarrossel(pedido({ confirmar: true, idempotency_key: 'trocar-fora2' }), ctx, b.deps), DataScopeError);
  assertEquals(b.chamadas.length, 0);

  // Mesmo cliente, outro projeto; card que não é deste carrossel; mídia que não é imagem.
  const casos: Array<[string, Tabelas, Record<string, unknown>, string]> = [
    ['outro projeto', carrossel({ novo: { project_id: OUTRO_PROJETO } }), {}, 'mesmo projeto'],
    ['vídeo', carrossel({ novo: { mime_type: 'video/mp4', extension: 'mp4' } }), {}, 'não é imagem'],
    ['não é membro', carrossel({ filho3: { parent_file_id: id(8) } }), {}, 'não é card deste carrossel'],
    ['novo já é card', carrossel({ novo: { parent_file_id: id(8) } }), {}, 'já é card de um carrossel'],
    ['novo é revisão', carrossel({ novo: { revision_of_file_id: id(8) } }), {}, 'revisão'],
    ['novo arquivado', carrossel({ novo: { archived_at: '2026-11-30T00:00:00Z' } }), {}, 'arquivado'],
    ['novo em upload', carrossel({ novo: { status: 'uploading', storage_path: null } }), {}, 'não está pronto'],
  ];
  for (const [nome, t, extra, trecho] of casos) {
    const m = montar(t);
    const sim = await trocarCardDeCarrossel(pedido(extra), ctx, m.deps);
    assertEquals(sim.pode_trocar, false, nome);
    const e = await assertRejects(() => trocarCardDeCarrossel(pedido({ ...extra, confirmar: true, idempotency_key: 'trocar-caso' }), ctx, m.deps), Error);
    assertStringIncludes(e.message, trecho, nome);
    assertEquals(m.chamadas.length, 0, nome);
  }
});

Deno.test('aprovado ou em aprovação: carrossel, card novo, post liberado, publicação e Estúdio fecham a troca', async () => {
  const aguardando = { visibility: 'approval', approval_status: 'pending', agency_approval_status: 'approved' };
  const aprovado = { visibility: 'approval', approval_status: 'approved', agency_approval_status: 'approved', locked_at: '2026-12-01T00:00:00Z' };
  const POST = '55555555-5555-4555-8555-555555555501';
  const post = { id: POST, client_id: CLIENTE_A, primary_file_id: RAIZ, archived_at: null };
  const casos: Array<[string, Tabelas, string]> = [
    ['carrossel aguardando o cliente', carrossel({ raiz: aguardando }), 'aceleriq_workspace_retirar_aprovacao'],
    ['carrossel aprovado e travado', carrossel({ raiz: aprovado }), 'aprovado pelo cliente'],
    ['carrossel na revisão da agência', carrossel({ raiz: { agency_approval_status: 'pending' } }), 'revisão da agência'],
    ['card novo em aprovação', carrossel({ novo: aguardando }), 'aguardando o cliente'],
    ['post com publicação', carrossel({ outras: { editorial_posts: [post], editorial_post_internal: [{ post_id: POST, approval_fingerprint: null }], editorial_publications: [{ id: 'p1', post_id: POST, client_id: CLIENTE_A, file_id: null, status: 'planned' }] } }), 'tem publicação'],
    ['card novo já é principal de um post', carrossel({ outras: { editorial_posts: [{ ...post, primary_file_id: NOVO }] } }), 'arquivo principal de um post'],
    ['card antigo numa publicação', carrossel({ outras: { editorial_publications: [{ id: 'p2', post_id: POST, client_id: CLIENTE_A, file_id: id(3), status: 'scheduled' }] } }), 'card antigo é o arquivo de uma publicação'],
    ['carrossel do Estúdio', carrossel({ outras: { estudio_trabalhos: [{ id: 't1', client_id: CLIENTE_A, file_ids: [RAIZ, id(2), id(3), id(4), id(5)] }] } }), 'trabalho do Estúdio'],
  ];
  for (const [nome, t, trecho] of casos) {
    const m = montar(t);
    const sim = await trocarCardDeCarrossel(pedido(), ctx, m.deps);
    assertEquals(sim.pode_trocar, false, nome);
    const e = await assertRejects(() => trocarCardDeCarrossel(pedido({ confirmar: true, idempotency_key: 'trocar-aprov' }), ctx, m.deps), Error);
    assertStringIncludes(e.message, trecho, nome);
    assertEquals(m.chamadas.length, 0, `${nome}: a RPC nem é chamada`);
    assertEquals(ordemNoPainel(t), [RAIZ, id(2), id(3), id(4), id(5)], `${nome}: carrossel intacto`);
  }
  // Post interno (sem liberação nem publicação) não fecha a troca: a raiz e o primary_file_id não mudam.
  const interno = montar(carrossel({ outras: { editorial_posts: [post], editorial_post_internal: [{ post_id: POST, approval_fingerprint: 'c'.repeat(64) }] } }));
  assertEquals((await trocarCardDeCarrossel(pedido(), ctx, interno.deps)).pode_trocar, true);
});

Deno.test('ordem: card novo com número no storage que tiraria a posição é recusado, sem mover nada', async () => {
  const t = carrossel({ novo: { storage_path: `${CLIENTE_A}/${NOVO}/v1/1-capa.png`, file_url: `mcp-files://${CLIENTE_A}/${NOVO}/v1/1-capa.png` } });
  const m = montar(t);
  const sim = await trocarCardDeCarrossel(pedido({ card_antigo_id: id(4) }), ctx, m.deps);
  assertEquals(sim.pode_trocar, false);
  const plano = sim.plano as { problemas: string[]; ordem_depois: string[] };
  assertStringIncludes(plano.problemas.join(' '), 'não cairia na posição 4');
  assertEquals(plano.ordem_depois[1], NOVO, 'o painel jogaria o card novo para a posição 2');
  await assertRejects(() => trocarCardDeCarrossel(pedido({ card_antigo_id: id(4), confirmar: true, idempotency_key: 'trocar-ordem' }), ctx, m.deps), Error, 'posição 4');
  assertEquals(m.chamadas.length, 0);
});

Deno.test('concorrência: se o carrossel muda entre a leitura e a troca, a RPC recusa inteira e nada fica pela metade', async () => {
  // Outro pedido troca o MESMO card por outra imagem (8) depois da leitura desta chamada e antes da RPC.
  const t = carrossel();
  t.files.push(arquivo(8, { file_name: 'outra.png' }));
  const m = montar(t, (n) => {
    if (n !== 1) return;
    const antigo = t.files.find((f) => f.id === id(3))!;
    const outra = t.files.find((f) => f.id === id(8))!;
    Object.assign(outra, { parent_file_id: RAIZ, file_name: 'Black (3/5)', file_type: 'carrossel', folder: 'materiais' });
    Object.assign(antigo, { parent_file_id: null, file_name: 'Black · substituído (era a posição 3)' });
  });
  const e = await assertRejects(() => trocarCardDeCarrossel(pedido({ confirmar: true, idempotency_key: 'trocar-corrida' }), ctx, m.deps), Error);
  assertStringIncludes(e.message, 'mesa:rpc_recusada');
  assertStringIncludes(e.message, 'Nada ficou alterado');
  // O carrossel é o do pedido que chegou primeiro, inteiro: 5 cards, sem o 9.
  assertEquals(ordemNoPainel(t), [RAIZ, id(2), id(8), id(4), id(5)]);
  assertEquals(t.files.find((f) => f.id === NOVO)!.parent_file_id, null, 'o card desta chamada não entrou');
  assertEquals(t.files.find((f) => f.id === NOVO)!.file_name, 'card novo.png');
  assertEquals(m.auditorias.length, 0);

  // Carrossel enviado ao cliente entre a leitura e a troca: recusa também.
  const t2 = carrossel();
  const m2 = montar(t2, () => Object.assign(t2.files[0], { visibility: 'approval', approval_status: 'pending', agency_approval_status: 'approved' }));
  await assertRejects(() => trocarCardDeCarrossel(pedido({ confirmar: true, idempotency_key: 'trocar-corrida2' }), ctx, m2.deps), Error, 'já entrou na aprovação');
  assertEquals(t2.files.find((f) => f.id === NOVO)!.parent_file_id, null);
  assertEquals(t2.files.find((f) => f.id === id(3))!.parent_file_id, RAIZ);
});

Deno.test('idempotência: simulação com a chave não vira replay; a chamada confirmada repetida não troca de novo', async () => {
  const t = carrossel();
  const banco = bancoFalso(t);
  const { rpc, chamadas } = rpcFalsa(t);
  const trilha = trilhaDeAuditoria();
  const deps: DependenciasDaTroca = { banco: banco as never, rpc, umaVez: trilha.umaVez, auditar: trilha.auditar as never };
  const handler = (input: unknown, c: AuthContext) => trocarCardDeCarrossel(trocarCardSchema.parse(input), c, deps);
  const chamar = (args: Record<string, unknown>) => trilha.chamar(NOME_TROCAR_CARD, handler, args, ctx);

  const sim = await chamar(pedido({ idempotency_key: 'trocar-p1a-01' }));
  assertEquals(sim.simulacao, true);
  const feito = await chamar(pedido({ confirmar: true, idempotency_key: 'trocar-p1a-01' }));
  assertEquals(feito.replay, undefined);
  assertEquals(feito.ja_trocado, false);
  assertEquals(chamadas.length, 1);
  const de_novo = await chamar(pedido({ confirmar: true, idempotency_key: 'trocar-p1a-01' }));
  assertEquals(de_novo.replay, true);
  assertEquals(chamadas.length, 1, 'não trocou de novo');
});

Deno.test('migração pendente: RPC ausente responde aguardando_migracao e o carrossel fica como estava', async () => {
  const t = carrossel();
  const m = montar(t);
  const deps: DependenciasDaTroca = {
    ...m.deps,
    rpc: (async () => { throw Object.assign(new Error('Could not find the function public.trocar_card_de_carrossel'), { code: 'PGRST202' }); }) as never,
  };
  const e = await assertRejects(() => trocarCardDeCarrossel(pedido({ confirmar: true, idempotency_key: 'trocar-semrpc' }), ctx, deps), ErroDaFerramenta);
  assertEquals(e.codigo, 'aguardando_migracao');
  assertEquals(ordemNoPainel(t), [RAIZ, id(2), id(3), id(4), id(5)]);
});
