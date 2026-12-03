// INF-14 (03/12/2026): metadado em versão final e upload grande, sem banco nem rede.
import { assert, assertEquals, assertRejects, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import {
  __bancoDeTeste,
  estadoDeVersaoFinal,
  FileError,
  type FileCtx,
  MENSAGEM_MIGRACAO_PENDENTE,
  updateFileMetadata,
} from './mcp-files-services.ts';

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
