// INF-14 (03/12/2026): metadado em versão final e upload grande, sem banco nem rede.
import { assert, assertEquals, assertRejects, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import {
  __bancoDeTeste,
  estadoDeVersaoFinal,
  FileError,
  type FileCtx,
  createFileVersion,
  finalizeFileUpload,
  MENSAGEM_CHAVE_DIFERENTE,
  MENSAGEM_MIGRACAO_PENDENTE,
  prepareFileUpload,
  updateFileMetadata,
  uploadFileInline,
} from './mcp-files-services.ts';
import { encodeBase64 } from 'https://deno.land/std@0.224.0/encoding/base64.ts';

type Linha = Record<string, unknown>;
type Tabelas = Record<string, Linha[]>;

const CLIENTE = '00000000-0000-4000-8000-0000000000aa';
const RAIZ = '44444444-4444-4444-8444-444444444401';
const CARD = '44444444-4444-4444-8444-444444444402';
const ctx: FileCtx = { keyId: 'chave-1', scopes: ['files:write'], origin: 'test', correlationId: 'c-1' };

export interface BancoDeArquivos {
  tabelas: Tabelas;
  updates: Array<{ tabela: string; patch: Linha }>;
  inserts: Array<{ tabela: string; linha: Linha }>;
  /** Erro devolvido pelo próximo UPDATE em files (como o trigger do banco). */
  erroNoUpdate?: string;
  storage: { assinadas: string[]; objetos: Record<string, Uint8Array> };
}

/** Banco falso com select/eq/neq/is/limit/maybeSingle/single/update/insert e o storage mínimo. */
export function bancoDeArquivos(tabelas: Tabelas, extra: Partial<BancoDeArquivos> = {}): BancoDeArquivos & { cliente: unknown } {
  const estado: BancoDeArquivos = { tabelas, updates: [], inserts: [], storage: { assinadas: [], objetos: {} }, ...extra };
  const cliente = {
    from(tabela: string) {
      const filtros: Array<(l: Linha) => boolean> = [];
      let patch: Linha | null = null;
      let nova: Linha | null = null;
      let limite: number | null = null;
      const executar = (): { data: Linha[] | null; error: { message: string } | null } => {
        const linhas = estado.tabelas[tabela] ?? (estado.tabelas[tabela] = []);
        if (nova) {
          estado.inserts.push({ tabela, linha: { ...nova } });
          const l = { id: crypto.randomUUID(), ...nova };
          linhas.push(l);
          return { data: [{ ...l }], error: null };
        }
        let casadas = linhas.filter((l) => filtros.every((f) => f(l)));
        if (patch) {
          if (tabela === 'files' && estado.erroNoUpdate) return { data: null, error: { message: estado.erroNoUpdate } };
          for (const l of casadas) Object.assign(l, patch);
          estado.updates.push({ tabela, patch: { ...patch } });
        }
        if (limite != null) casadas = casadas.slice(0, limite);
        return { data: casadas.map((l) => ({ ...l })), error: null };
      };
      const q: Record<string, unknown> = {};
      q.select = () => q;
      q.update = (p: Linha) => { patch = p; return q; };
      q.insert = (l: Linha) => { nova = l; return q; };
      q.eq = (c: string, v: unknown) => { filtros.push((l) => l[c] === v); return q; };
      q.neq = (c: string, v: unknown) => { filtros.push((l) => l[c] !== v); return q; };
      q.is = (c: string, v: unknown) => { filtros.push((l) => (l[c] ?? null) === v); return q; };
      q.order = () => q;
      q.limit = (n: number) => { limite = n; return q; };
      q.maybeSingle = () => Promise.resolve(executar()).then((r) => ({ data: r.data?.[0] ?? null, error: r.error }));
      q.single = () => Promise.resolve(executar()).then((r) => ({ data: r.data?.[0] ?? null, error: r.error ?? (r.data?.length ? null : { message: 'no rows' }) }));
      q.then = (ok: (r: unknown) => unknown, falha?: (e: unknown) => unknown) => Promise.resolve(executar()).then(ok, falha);
      return q;
    },
    storage: {
      from(_bucket: string) {
        return {
          createSignedUploadUrl: (path: string) => {
            estado.storage.assinadas.push(path);
            return Promise.resolve({ data: { signedUrl: `https://storage.test/upload/${path}?token=x` }, error: null });
          },
          createSignedUrl: (path: string) => Promise.resolve({ data: { signedUrl: `https://storage.test/obj/${path}` }, error: null }),
          upload: (path: string, bin: Uint8Array) => { estado.storage.objetos[path] = bin; return Promise.resolve({ error: null }); },
          remove: () => Promise.resolve({ error: null }),
        };
      },
    },
  };
  return { ...estado, cliente, get updates() { return estado.updates; }, get inserts() { return estado.inserts; } };
}

function arquivo(extra: Linha = {}): Linha {
  return {
    id: RAIZ, client_id: CLIENTE, project_id: null, parent_file_id: null, file_name: 'story.jpg', file_type: 'story',
    folder: 'criativos', sensitivity: 'normal', description: null, caption: 'Legenda', tags: [], status: 'ready',
    mime_type: 'image/jpeg', size_bytes: 100, version: 1, visibility: 'approval', agency_approval_status: 'approved',
    approval_status: 'approved', locked_at: '2026-12-03T10:00:00Z', ...extra,
  };
}

function usar(tabelas: Tabelas, extra: Partial<BancoDeArquivos> = {}) {
  const b = bancoDeArquivos(tabelas, extra);
  __bancoDeTeste(b.cliente);
  return b;
}

Deno.test('INF-14 metadado: versão final aceita tags e descrição e grava só elas', async () => {
  const b = usar({ files: [arquivo()] });
  const r = await updateFileMetadata({ file_id: RAIZ, tags: ['story', 'dezembro'], description: 'Story do dia 5', idempotency_key: 'meta-0001' }, ctx);
  assertEquals(b.updates.length, 1);
  assertEquals(b.updates[0].patch, { description: 'Story do dia 5', tags: ['story', 'dezembro'] });
  assertEquals((r as Linha).versao_final, true);
  __bancoDeTeste(null);
});

Deno.test('INF-14 metadado: versão final recusa outro campo antes do banco, com o nome do campo', async () => {
  const b = usar({ files: [arquivo()] });
  const e = await assertRejects(
    () => updateFileMetadata({ file_id: RAIZ, tags: ['x'], folder: 'entregas', caption: 'Outra', idempotency_key: 'meta-0002' }, ctx),
    FileError,
  );
  assertEquals(e.code, 'write:forbidden');
  assertStringIncludes(e.message, 'folder, caption');
  assertStringIncludes(e.message, 'só tags e descrição');
  assertEquals(b.updates.length, 0, 'nada vai ao banco');
  __bancoDeTeste(null);
});

Deno.test('INF-14 metadado: mandar o mesmo valor de um campo travado não conta como mudança', async () => {
  const b = usar({ files: [arquivo()] });
  await updateFileMetadata({ file_id: RAIZ, folder: 'criativos', caption: 'Legenda', tags: ['novo'], idempotency_key: 'meta-0003' }, ctx);
  assertEquals(b.updates[0].patch, { tags: ['novo'] });
  __bancoDeTeste(null);
});

Deno.test('INF-14 metadado: card de carrossel segue a trava da capa; em revisão também recusa conteúdo', async () => {
  const b = usar({ files: [arquivo(), arquivo({ id: CARD, parent_file_id: RAIZ, locked_at: null })] });
  await assertRejects(() => updateFileMetadata({ file_id: CARD, file_type: 'imagem', idempotency_key: 'meta-0004' }, ctx), FileError, 'versão final');
  assertEquals(b.updates.length, 0);
  const emRevisao = arquivo({ locked_at: null, visibility: 'approval', agency_approval_status: 'pending', approval_status: 'none' });
  usar({ files: [emRevisao] });
  await assertRejects(() => updateFileMetadata({ file_id: RAIZ, sensitivity: 'confidential', idempotency_key: 'meta-0005' }, ctx), FileError, 'versão em revisão');
  __bancoDeTeste(null);
});

Deno.test('INF-14 metadado: banco sem a migração devolve frase clara (pendente de OK)', async () => {
  usar({ files: [arquivo()] }, { erroNoUpdate: 'terminal file versions are immutable' });
  await assertRejects(() => updateFileMetadata({ file_id: RAIZ, tags: ['x'], idempotency_key: 'meta-0006' }, ctx), FileError, MENSAGEM_MIGRACAO_PENDENTE);
  assertStringIncludes(MENSAGEM_MIGRACAO_PENDENTE, '20261203210000');
  __bancoDeTeste(null);
});

Deno.test('INF-14 metadado: arquivo interno sem aprovação continua editável por inteiro', async () => {
  const b = usar({ files: [arquivo({ visibility: 'internal', agency_approval_status: 'not_requested', approval_status: 'none', locked_at: null })] });
  await updateFileMetadata({ file_id: RAIZ, folder: 'entregas', caption: 'Nova', idempotency_key: 'meta-0007' }, ctx);
  assertEquals(b.updates[0].patch, { folder: 'entregas', caption: 'Nova' });
  assert(estadoDeVersaoFinal(null, {}) === null);
  __bancoDeTeste(null);
});

// ─── INF-14 item 4: upload grande pelo fluxo assinado ───

const PROJETO = '33333333-3333-4333-8333-333333333333';
const RECUSADO = '44444444-4444-4444-8444-444444444409';

function reelRecusado(extra: Linha = {}): Linha {
  return {
    id: RECUSADO, client_id: CLIENTE, project_id: PROJETO, parent_file_id: null, file_name: 'reel_v1.mp4', file_type: 'reel',
    folder: 'criativos', sensitivity: 'normal', description: 'Reel de dezembro', tags: ['reel'], status: 'ready', uploaded_by: CLIENTE,
    mime_type: 'video/mp4', size_bytes: 18_000_000, version: 1, visibility: 'approval', agency_approval_status: 'approved',
    approval_status: 'rejected', locked_at: '2026-12-02T10:00:00Z', idempotency_key: null, ...extra,
  };
}

const pedidoDeVersao = (extra: Record<string, unknown> = {}) => ({
  client_id: CLIENTE, file_name: 'reel_v2.mp4', mime_type: 'video/mp4', size_bytes: 18_874_368, folder: 'materiais' as const,
  idempotency_key: 'reel-v2-0001', revision_of_file_id: RECUSADO, ...extra,
});

Deno.test('INF-14 upload: prepare com revision_of_file_id cria a versão 2 do reel, interna, com pasta, projeto e tags do original', async () => {
  const b = usar({ files: [reelRecusado()], profiles: [{ id: CLIENTE }] });
  const r = await prepareFileUpload(pedidoDeVersao(), ctx) as Linha;
  assertEquals(b.inserts.length, 1);
  const nova = b.inserts[0].linha;
  assertEquals(nova.revision_of_file_id, RECUSADO);
  assertEquals(nova.version, 2);
  assertEquals(nova.project_id, PROJETO);
  assertEquals(nova.folder, 'criativos', 'a pasta vem do original');
  assertEquals(nova.tags, ['reel']);
  assertEquals(nova.status, 'uploading');
  assertEquals(nova.approval_status, 'none');
  assertEquals(nova.agency_approval_status, 'not_requested');
  assertEquals(nova.visibility, 'internal');
  assertStringIncludes(String(nova.storage_path), '/v2/reel_v2.mp4');
  assertEquals(r.version, 2);
  assertStringIncludes(String(r.proximo_passo), 'curl -X PUT --data-binary @arquivo');
  assertStringIncludes(String(r.proximo_passo), 'MESMA idempotency_key');
  // Replay da mesma chave devolve o mesmo rascunho.
  const de_novo = await prepareFileUpload(pedidoDeVersao(), ctx) as Linha;
  assertEquals(de_novo.reused, true);
  assertEquals(de_novo.file_id, r.file_id);
  assertEquals(b.inserts.length, 1);
  __bancoDeTeste(null);
});

Deno.test('INF-14 upload: versão pelo fluxo assinado segue as regras de create_file_version', async () => {
  usar({ files: [reelRecusado({ approval_status: 'approved', agency_approval_status: 'approved' })] });
  await assertRejects(() => prepareFileUpload(pedidoDeVersao(), ctx), FileError, 'Só versão recusada e travada');
  usar({ files: [reelRecusado({ client_id: '00000000-0000-4000-8000-0000000000bb' })] });
  await assertRejects(() => prepareFileUpload(pedidoDeVersao(), ctx), FileError, 'outro cliente');
  usar({ files: [reelRecusado({ folder: 'contratos', status: 'archived' })] });
  await assertRejects(() => prepareFileUpload(pedidoDeVersao(), ctx), FileError, 'immutable');
  usar({ files: [reelRecusado()] });
  await assertRejects(() => prepareFileUpload(pedidoDeVersao({ project_id: '33333333-3333-4333-8333-3333333333bb' }), ctx), FileError, 'mesmo projeto');
  usar({ files: [] });
  await assertRejects(() => prepareFileUpload(pedidoDeVersao(), ctx), FileError, 'não encontrado');
  __bancoDeTeste(null);
});

Deno.test('INF-14 upload: finalize com chave diferente explica que é a do prepare, sem mostrar a guardada', async () => {
  const b = usar({ files: [reelRecusado()], profiles: [{ id: CLIENTE }] });
  const r = await prepareFileUpload(pedidoDeVersao(), ctx) as Linha;
  const e = await assertRejects(() => finalizeFileUpload({ file_id: String(r.file_id), idempotency_key: 'outra-chave-0001' }, ctx), FileError);
  assertEquals(e.code, 'conflict:idempotency');
  assertEquals(e.message, MENSAGEM_CHAVE_DIFERENTE);
  assert(!e.message.includes('reel-v2-0001') && !e.message.includes('chave-1'), 'não revela a chave guardada');
  assertEquals(b.updates.length, 0);
  __bancoDeTeste(null);
});

Deno.test('INF-14 upload: finalize da versão com a mesma chave fecha e devolve revision_of_file_id e version', async () => {
  usar({ files: [reelRecusado()], profiles: [{ id: CLIENTE }] });
  const tamanho = 1024;
  const r = await prepareFileUpload(pedidoDeVersao({ size_bytes: tamanho }), ctx) as Linha;
  const original = globalThis.fetch;
  globalThis.fetch = (() => Promise.resolve(new Response(new Uint8Array(tamanho)))) as typeof fetch;
  try {
    const f = await finalizeFileUpload({ file_id: String(r.file_id), idempotency_key: 'reel-v2-0001' }, ctx) as Linha;
    assertEquals(f.storage_status, 'ready');
    assertEquals(f.revision_of_file_id, RECUSADO);
    assertEquals(f.version, 2);
  } finally {
    globalThis.fetch = original;
    __bancoDeTeste(null);
  }
});

Deno.test('INF-14 upload: inline e versão inline acima do limite apontam o passo a passo assinado', async () => {
  usar({ files: [reelRecusado()] });
  const grande = encodeBase64(new Uint8Array(10 * 1024 * 1024 + 1));
  const e = await assertRejects(() => uploadFileInline({
    client_id: CLIENTE, file_name: 'reel.mp4', mime_type: 'video/mp4', content_base64: grande, folder: 'criativos', idempotency_key: 'inline-0001',
  }, ctx), FileError);
  assertEquals(e.code, 'file:too_large');
  assertStringIncludes(e.message, 'aceleriq_prepare_file_upload');
  assertStringIncludes(e.message, "curl -X PUT --data-binary @arquivo -H 'content-type: video/mp4' '<upload_url>'");
  assertStringIncludes(e.message, 'MESMA idempotency_key');
  const v = await assertRejects(() => createFileVersion({
    parent_file_id: RECUSADO, content_base64: grande, mime_type: 'video/mp4', idempotency_key: 'versao-0001',
  }, ctx), FileError);
  assertStringIncludes(v.message, `revision_of_file_id=${RECUSADO}`);
  __bancoDeTeste(null);
});
