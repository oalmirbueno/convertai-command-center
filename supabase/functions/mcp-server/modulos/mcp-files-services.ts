// Aceleriq OS — MCP Files v2 service layer (v1.7.0, Bloco B).
// Uploads, versioning, metadata, content read/search, archive/restore.
// Reuses public.files (extended in Bloco A) + file_content_chunks + file_processing_jobs.
// Feature flag: MCP_FILE_WRITE_V2 (default true).

import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { z } from 'https://esm.sh/zod@3.23.8';

// ─── Config / limits (env-overridable) ────────────────────────
export const FILE_WRITE_ENABLED =
  (Deno.env.get('MCP_FILE_WRITE_V2') ?? 'true').toLowerCase() !== 'false';

const N = (k: string, d: number) => {
  const v = Number(Deno.env.get(k));
  return Number.isFinite(v) && v > 0 ? v : d;
};
export const LIMITS = {
  bucket: 'mcp-files',
  inlineMaxBytes: N('MCP_FILE_INLINE_MAX_BYTES', 10 * 1024 * 1024),   // 10 MB
  signedMaxBytes: N('MCP_FILE_SIGNED_MAX_BYTES', 50 * 1024 * 1024),   // 50 MB
  mediaMaxBytes: N('MCP_FILE_MEDIA_MAX_BYTES', 250 * 1024 * 1024),    // 250 MB
  signedUploadTtlSec: N('MCP_FILE_SIGNED_TTL', 900),                  // 15 min
  signedDownloadTtlSec: N('MCP_FILE_DOWNLOAD_TTL', 600),              // 10 min
} as const;

const IDEMP_TTL_HOURS = 24;

// ─── Allowed formats ──────────────────────────────────────────
const DOC_MIMES = new Set([
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain', 'text/markdown', 'text/csv', 'application/json',
]);
const IMG_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml']);
const MEDIA_MIMES = new Set(['video/mp4', 'video/quicktime', 'audio/mpeg', 'audio/wav']);
export function isAllowedMime(m: string): boolean {
  return DOC_MIMES.has(m) || IMG_MIMES.has(m) || MEDIA_MIMES.has(m);
}
export function isMedia(m: string): boolean { return MEDIA_MIMES.has(m); }

// Mesmas pastas da tela (src/lib/fileTaxonomy.ts). 'criativos' faltava aqui e
// fazia envio por agente falhar; 'identidade' e 'base' sao as novas.
const FOLDERS = ['estrategicos','materiais','criativos','identidade','base','operacionais','contratos','relatorios','entregas'] as const;
const LEGACY_VISIBILITY = ['internal','client_shared','approval'] as const;
const SENSITIVITY = ['normal','confidential','restricted'] as const;

// Pastas cujos documentos são internos por padrão
const INTERNAL_FOLDERS = new Set(['estrategicos','operacionais','contratos','relatorios']);

// ─── Supabase (service role) ──────────────────────────────────
let _db: SupabaseClient | null = null;
/** Só para os testes (*_test.ts): troca o cliente do banco por um falso. null volta ao real. */
export function __bancoDeTeste(banco: unknown): void { _db = banco as SupabaseClient | null; }
function db(): SupabaseClient {
  if (_db) return _db;
  const url = Deno.env.get('SUPABASE_URL')!;
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  if (!url || !key) throw new Error('SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY missing');
  _db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return _db;
}

// ─── Errors ───────────────────────────────────────────────────
export type FileErrorCode =
  | 'auth:required' | 'auth:forbidden' | 'resource:not_found'
  | 'validation:invalid_request' | 'file:too_large' | 'file:unsupported_media_type'
  | 'file:mime_mismatch' | 'file:checksum_mismatch' | 'file:duplicate'
  | 'file:upload_expired' | 'file:quarantined' | 'file:processing'
  | 'file:extraction_failed' | 'file:content_unavailable'
  | 'write:forbidden' | 'conflict:idempotency';

export class FileError extends Error {
  constructor(public code: FileErrorCode, message: string, public field?: string, public retryable = false) {
    super(message);
  }
}

// ─── Ctx ──────────────────────────────────────────────────────
export interface FileCtx {
  keyId: string;
  scopes: string[];
  origin: string | null;
  correlationId: string;
  resultRefHolder?: { value?: string };
}

function ensureWriteAllowed(_ctx: FileCtx) {
  if (!FILE_WRITE_ENABLED) throw new FileError('write:forbidden', 'File write disabled (MCP_FILE_WRITE_V2=false)');
}

// Fire-and-forget worker trigger. Never awaited: extraction must not block the tool call.
function kickWorker(jobId: string): void {
  try {
    const url = `${Deno.env.get('SUPABASE_URL')}/functions/v1/mcp-files-worker`;
    const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    // deno-lint-ignore no-explicit-any
    (globalThis as any).EdgeRuntime?.waitUntil?.(
      fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}`, apikey: key },
        body: JSON.stringify({ job_id: jobId }),
      }).catch(() => { /* worker will pick it up via cron */ })
    );
  } catch { /* ignore */ }
}



// ─── Idempotency (via files.idempotency_key unique index) ─────
// A chave persistida leva o principal na frente: duas credenciais com a
// mesma idempotency_key nao podem cair no arquivo uma da outra (antes uma
// chave adivinhada devolvia o registro de outro cliente como "reused").
// prepare, inline, version e finalize usam a mesma composicao.
function scopedIdempotencyKey(ctx: FileCtx, key: string): string {
  return `${ctx.keyId}:${key}`;
}

async function findByIdempotency(ctx: FileCtx, key: string) {
  const { data } = await db().from('files').select('*')
    .eq('idempotency_key', scopedIdempotencyKey(ctx, key)).maybeSingle();
  return data;
}

// Quarentena de um upload que falhou na validacao (tamanho ou checksum).
// Nunca deixa o arquivo virar 'ready' com conteudo diferente do declarado.
async function quarantineUpload(fileId: string, reason: string): Promise<void> {
  const { data: quarantined, error: quarantineError } = await db().from('files')
    .update({ status: 'quarantined', extraction_status: 'failed', extraction_error: reason.slice(0, 1000) })
    .eq('id', fileId)
    .eq('status', 'uploading')
    .select('id')
    .maybeSingle();
  if (quarantineError || !quarantined) {
    throw new FileError(
      'validation:invalid_request',
      `failed to quarantine upload (${reason}): ${quarantineError?.message ?? 'upload state changed'}`,
    );
  }
}

// Falha ao enfileirar a extracao de um arquivo que ja esta no storage: o
// arquivo fica, mas marcado como extracao 'failed' e a resposta avisa.
// Antes o job sumia em silencio e a resposta dizia 'pending' para sempre.
async function markExtractionEnqueueFailed(fileId: string, message: string): Promise<string> {
  const aviso = `extraction_enqueue_failed: ${message}`;
  await db().from('files')
    .update({ extraction_status: 'failed', extraction_error: aviso.slice(0, 1000) })
    .eq('id', fileId);
  return aviso;
}

// ─── Validation helpers ───────────────────────────────────────
async function assertClientAndProject(clientId: string, projectId?: string) {
  const { data: c } = await db().from('profiles').select('id').eq('id', clientId).maybeSingle();
  if (!c) throw new FileError('resource:not_found', 'client_id not found');
  if (projectId) {
    const { data: p } = await db().from('projects').select('id,client_id').eq('id', projectId).maybeSingle();
    if (!p) throw new FileError('resource:not_found', 'project_id not found');
    if (p.client_id !== clientId) {
      throw new FileError('validation:invalid_request', 'project_id does not belong to client_id', 'project_id');
    }
  }
}

function computeDefaults(folder: string, sensitivity?: string) {
  const isInternal = INTERNAL_FOLDERS.has(folder);
  let s = sensitivity ?? 'normal';
  // Contratos e operacionais (políticas etc.) tendem a restrito por padrão
  if (!sensitivity && (folder === 'contratos' || folder === 'operacionais')) s = 'restricted';
  return { visibility: 'internal', sensitivity: s, isInternal };
}

function extFromName(n: string): string {
  const i = n.lastIndexOf('.');
  return i >= 0 ? n.slice(i + 1).toLowerCase() : '';
}

async function sha256Hex(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
}

// ─── Schemas ──────────────────────────────────────────────────
const UUID = z.string().uuid();

export const prepareUploadSchema = z.object({
  client_id: UUID,
  project_id: UUID.optional(),
  file_name: z.string().min(1).max(255),
  mime_type: z.string().min(3).max(200),
  size_bytes: z.number().int().min(1).max(LIMITS.mediaMaxBytes),
  sha256: z.string().regex(/^[a-f0-9]{64}$/i).optional(),
  folder: z.enum(FOLDERS),
  file_type: z.string().max(64).optional(),
  // Deprecated compatibility fields. Accepted from cached MCP clients but ignored.
  visibility: z.enum(LEGACY_VISIBILITY).optional(),
  sensitivity: z.enum(SENSITIVITY).optional(),
  requires_approval: z.boolean().optional(),
  description: z.string().max(2000).optional(),
  tags: z.array(z.string().max(40)).max(20).optional(),
  idempotency_key: z.string().min(8).max(128),
  // INF-14: nova versão de arquivo grande (reel) pelo fluxo assinado, com as regras de create_file_version.
  revision_of_file_id: UUID.optional(),
}).strict();

export const finalizeUploadSchema = z.object({
  file_id: UUID,
  sha256: z.string().regex(/^[a-f0-9]{64}$/i).optional(),
  idempotency_key: z.string().min(8).max(128),
}).strict();

export const inlineUploadSchema = z.object({
  client_id: UUID,
  project_id: UUID.optional(),
  file_name: z.string().min(1).max(255),
  mime_type: z.string().min(3).max(200),
  content_base64: z.string().min(4),
  folder: z.enum(FOLDERS),
  file_type: z.string().max(64).optional(),
  // Deprecated compatibility fields. Accepted from cached MCP clients but ignored.
  visibility: z.enum(LEGACY_VISIBILITY).optional(),
  sensitivity: z.enum(SENSITIVITY).optional(),
  requires_approval: z.boolean().optional(),
  description: z.string().max(2000).optional(),
  tags: z.array(z.string().max(40)).max(20).optional(),
  idempotency_key: z.string().min(8).max(128),
}).strict();

export const getContentSchema = z.object({
  file_id: UUID,
  mode: z.enum(['metadata','full','chunks','pages','sheets','slides']).default('metadata'),
  start_page: z.number().int().min(1).optional(),
  end_page: z.number().int().min(1).optional(),
  sheet_name: z.string().max(120).optional(),
  start_slide: z.number().int().min(1).optional(),
  end_slide: z.number().int().min(1).optional(),
  offset: z.number().int().min(0).default(0),
  limit: z.number().int().min(1).max(200).default(50),
  include_metadata: z.boolean().default(true),
}).strict();

export const searchContentSchema = z.object({
  query: z.string().min(1).max(500),
  client_id: UUID.optional(),
  project_id: UUID.optional(),
  file_id: UUID.optional(),
  folder: z.enum(FOLDERS).optional(),
  file_type: z.string().max(64).optional(),
  tags: z.array(z.string().max(40)).max(20).optional(),
  limit: z.number().int().min(1).max(100).default(20),
  offset: z.number().int().min(0).default(0),
  include_snippets: z.boolean().default(true),
}).strict();

export const updateMetadataSchema = z.object({
  file_id: UUID,
  project_id: UUID.nullable().optional(),
  folder: z.enum(FOLDERS).optional(),
  file_type: z.string().max(64).optional(),
  // Deprecated compatibility fields. Accepted from cached MCP clients but ignored.
  visibility: z.enum(LEGACY_VISIBILITY).optional(),
  sensitivity: z.enum(SENSITIVITY).optional(),
  requires_approval: z.boolean().optional(),
  description: z.string().max(2000).optional(),
  caption: z.string().max(500).optional(),
  tags: z.array(z.string().max(40)).max(20).optional(),
  idempotency_key: z.string().min(8).max(128),
}).strict();

export const createVersionSchema = z.object({
  parent_file_id: UUID,
  content_base64: z.string().min(4),
  file_name: z.string().min(1).max(255).optional(),
  mime_type: z.string().min(3).max(200),
  version_notes: z.string().max(2000).optional(),
  idempotency_key: z.string().min(8).max(128),
}).strict();

export const archiveSchema = z.object({
  file_id: UUID,
  reason: z.string().max(1000).optional(),
  idempotency_key: z.string().min(8).max(128),
}).strict();

export const restoreSchema = z.object({
  file_id: UUID,
  idempotency_key: z.string().min(8).max(128),
}).strict();

export const processingStatusSchema = z.object({
  file_id: UUID.optional(),
  processing_job_id: UUID.optional(),
}).strict().refine(v => v.file_id || v.processing_job_id, {
  message: 'file_id or processing_job_id required',
});

// ─── Storage helpers ──────────────────────────────────────────
function storagePath(clientId: string, fileId: string, version: number, fileName: string) {
  const safe = fileName.replace(/[^\w.\-]+/g, '_').slice(0, 200);
  return `${clientId}/${fileId}/v${version}/${safe}`;
}

async function cleanupUploadedObject(path: string): Promise<string | null> {
  const { error } = await db().storage.from(LIMITS.bucket).remove([path]);
  return error?.message ?? null;
}

// ─── INF-14: fluxo assinado explicado ─────────────────────────
/** Limite prático do transporte base64 de clientes MCP: acima disto, o fluxo assinado. */
export const LIMITE_PRATICO_INLINE_MB = 8;

export function passoAPassoAssinado(mime = '<mime>', extra = ''): string {
  return `Use o fluxo assinado: 1) aceleriq_prepare_file_upload (client_id, file_name, mime_type, size_bytes, folder, idempotency_key${extra}) devolve file_id e upload_url; 2) envie o arquivo: curl -X PUT --data-binary @arquivo -H 'content-type: ${mime}' '<upload_url>'; 3) aceleriq_finalize_file_upload com o file_id e a MESMA idempotency_key do passo 1.`;
}

export const MENSAGEM_CHAVE_DIFERENTE =
  'A idempotency_key não é a do prepare deste file_id. O finalize precisa da MESMA idempotency_key usada no aceleriq_prepare_file_upload que criou este file_id (por segurança a chave guardada não é mostrada). Nada foi finalizado: o upload continua aberto; repita o finalize com a chave do prepare.';

/** Mesmas regras de create_file_version (e da guarda do banco) para a versão nascer do pai. */
async function lerPaiDaVersao(parentId: string, clientId: string) {
  const { data: parent } = await db().from('files').select('*').eq('id', parentId).maybeSingle();
  if (!parent) throw new FileError('resource:not_found', 'revision_of_file_id: arquivo não encontrado');
  if (parent.client_id !== clientId) {
    throw new FileError('validation:invalid_request', 'revision_of_file_id é de outro cliente: a versão nasce no mesmo cliente do arquivo original', 'revision_of_file_id');
  }
  if (parent.folder === 'contratos' && parent.status !== 'ready') {
    throw new FileError('write:forbidden', 'signed contract copies are immutable');
  }
  if (parent.parent_file_id) {
    throw new FileError('validation:invalid_request', 'revision_of_file_id precisa ser a raiz (capa), não um card do carrossel', 'revision_of_file_id');
  }
  const recusado = parent.approval_status === 'rejected' || parent.agency_approval_status === 'rejected';
  if (!recusado || !parent.locked_at) {
    throw new FileError('write:forbidden', 'Só versão recusada e travada ganha nova versão (a mesma regra de aceleriq_create_file_version). Arquivo ainda interno: suba por cima com aceleriq_prepare_file_upload sem revision_of_file_id.', 'revision_of_file_id');
  }
  return parent;
}

// ─── Core: prepare (signed upload URL) ────────────────────────
export async function prepareFileUpload(input: z.infer<typeof prepareUploadSchema>, ctx: FileCtx) {
  ensureWriteAllowed(ctx);
  if (!isAllowedMime(input.mime_type)) throw new FileError('file:unsupported_media_type', `MIME not allowed: ${input.mime_type}`);
  const cap = isMedia(input.mime_type) ? LIMITS.mediaMaxBytes : LIMITS.signedMaxBytes;
  if (input.size_bytes > cap) throw new FileError('file:too_large', `Max ${cap} bytes for this type`);

  const existing = await findByIdempotency(ctx, input.idempotency_key);
  if (existing) {
    const sameRequest =
      existing.client_id === input.client_id
      && (input.revision_of_file_id ? true : (existing.project_id ?? null) === (input.project_id ?? null))
      && (existing.revision_of_file_id ?? null) === (input.revision_of_file_id ?? null)
      && existing.file_name === input.file_name
      && existing.mime_type === input.mime_type
      && Number(existing.size_bytes) === input.size_bytes;
    if (
      existing.status !== 'uploading'
      || existing.locked_at
      || existing.storage_bucket !== LIMITS.bucket
      || !existing.storage_path
      || !sameRequest
    ) {
      throw new FileError(
        'conflict:idempotency',
        'idempotency_key belongs to a finalized, immutable, or different upload',
      );
    }
    const { data: signed, error: signedError } = await db().storage.from(LIMITS.bucket)
      .createSignedUploadUrl(existing.storage_path!);
    if (signedError || !signed?.signedUrl) {
      throw new FileError(
        'validation:invalid_request',
        `signed url: ${signedError?.message ?? 'unavailable'}`,
      );
    }
    return {
      file_id: existing.id, upload_id: input.idempotency_key,
      upload_url: signed.signedUrl, storage_path: existing.storage_path,
      required_headers: { 'content-type': existing.mime_type },
      expires_at: new Date(Date.now() + LIMITS.signedUploadTtlSec * 1000).toISOString(),
      max_size_bytes: cap, upload_status: 'uploading',
      reused: true,
      ...(existing.revision_of_file_id ? { revision_of_file_id: existing.revision_of_file_id, version: existing.version } : {}),
      proximo_passo: proximoPassoDoUpload(existing.mime_type),
    };
  }

  // INF-14: versão nova pelo fluxo assinado: nasce do pai (cliente, projeto, pasta, tipo, tags), interna e sem aprovação.
  const parent = input.revision_of_file_id ? await lerPaiDaVersao(input.revision_of_file_id, input.client_id) : null;
  if (parent && input.project_id && input.project_id !== (parent.project_id ?? null)) {
    throw new FileError('validation:invalid_request', 'project_id diferente do arquivo original: a versão fica no mesmo projeto (omita project_id)', 'project_id');
  }
  if (!parent) await assertClientAndProject(input.client_id, input.project_id);
  const folder = parent ? parent.folder : input.folder;
  const defs = computeDefaults(folder, parent ? parent.sensitivity : input.sensitivity);
  const fileId = crypto.randomUUID();
  const version = parent ? (parent.version ?? 1) + 1 : 1;
  const path = storagePath(input.client_id, fileId, version, input.file_name);

  const { error: insErr } = await db().from('files').insert({
    id: fileId,
    client_id: input.client_id,
    project_id: parent ? parent.project_id : (input.project_id ?? null),
    uploaded_by: parent ? parent.uploaded_by : input.client_id, // registro provisório; sobrescrito no finalize se necessário
    ...(parent ? { revision_of_file_id: parent.id, parent_file_id: null } : {}),
    file_name: input.file_name,
    file_url: '',                          // preenchido no finalize
    file_type: input.file_type ?? (parent ? parent.file_type : null),
    folder,
    approval_status: 'none',
    agency_approval_status: 'not_requested',
    description: input.description ?? (parent ? parent.description : null),
    version,
    mime_type: input.mime_type,
    extension: extFromName(input.file_name),
    size_bytes: input.size_bytes,
    sha256: input.sha256 ?? null,
    storage_bucket: LIMITS.bucket,
    storage_path: path,
    tags: input.tags ?? (parent ? parent.tags : []),
    visibility: defs.visibility,
    sensitivity: defs.sensitivity,
    requires_approval: false,
    status: 'uploading',
    extraction_status: 'pending',
    source: ctx.origin ?? 'mcp',
    idempotency_key: scopedIdempotencyKey(ctx, input.idempotency_key),
  });
  if (insErr) throw new FileError('validation:invalid_request', insErr.message);

  if (ctx.resultRefHolder) ctx.resultRefHolder.value = fileId;

  const { data: signed, error: sErr } = await db().storage.from(LIMITS.bucket).createSignedUploadUrl(path);
  if (sErr || !signed?.signedUrl) {
    throw new FileError('validation:invalid_request', `signed url: ${sErr?.message ?? 'unavailable'}`);
  }

  return {
    file_id: fileId, upload_id: input.idempotency_key,
    upload_url: signed.signedUrl, storage_path: path,
    required_headers: { 'content-type': input.mime_type },
    expires_at: new Date(Date.now() + LIMITS.signedUploadTtlSec * 1000).toISOString(),
    max_size_bytes: cap, upload_status: 'uploading',
    accepted_mime_types: [...DOC_MIMES, ...IMG_MIMES, ...MEDIA_MIMES],
    ...(parent ? { revision_of_file_id: parent.id, version } : {}),
    proximo_passo: proximoPassoDoUpload(input.mime_type),
  };
}

function proximoPassoDoUpload(mime: string): string {
  return `Envie o arquivo: curl -X PUT --data-binary @arquivo -H 'content-type: ${mime}' '<upload_url>' (a URL vale ${Math.round(LIMITS.signedUploadTtlSec / 60)} min). Depois chame aceleriq_finalize_file_upload com este file_id e a MESMA idempotency_key deste prepare.`;
}

// ─── Core: finalize ───────────────────────────────────────────
export async function finalizeFileUpload(input: z.infer<typeof finalizeUploadSchema>, ctx: FileCtx) {
  ensureWriteAllowed(ctx);
  const { data: f, error: fileError } = await db().from('files')
    .select('*').eq('id', input.file_id).maybeSingle();
  if (fileError) throw new FileError('validation:invalid_request', `file lookup: ${fileError.message}`);
  if (!f) throw new FileError('resource:not_found', 'file not found');
  if (f.idempotency_key !== scopedIdempotencyKey(ctx, input.idempotency_key)) {
    throw new FileError('conflict:idempotency', MENSAGEM_CHAVE_DIFERENTE, 'idempotency_key');
  }
  if (
    f.status !== 'uploading'
    || f.locked_at
    || f.storage_bucket !== LIMITS.bucket
    || !f.storage_path
  ) {
    throw new FileError('conflict:idempotency', 'upload is not open for finalization');
  }

  const { data: obj, error: hErr } = await db().storage.from(LIMITS.bucket)
    .createSignedUrl(f.storage_path, 60);
  if (hErr || !obj) throw new FileError('resource:not_found', 'upload not found in storage');

  // Baixa para validar tamanho/checksum
  const res = await fetch(obj.signedUrl);
  if (!res.ok) throw new FileError('resource:not_found', 'storage fetch failed');
  const bytes = new Uint8Array(await res.arrayBuffer());

  // Tamanho: o que chegou tem de ser exatamente o declarado no prepare e
  // caber no teto do tipo. Antes so o checksum opcional era conferido, e
  // um objeto de outro tamanho virava 'ready' com size_bytes reescrito.
  const cap = isMedia(String(f.mime_type ?? '')) ? LIMITS.mediaMaxBytes : LIMITS.signedMaxBytes;
  const declaredSize = Number(f.size_bytes);
  if (bytes.byteLength > cap) {
    await quarantineUpload(f.id, `uploaded ${bytes.byteLength} bytes exceeds cap ${cap}`);
    throw new FileError('file:too_large', `uploaded content (${bytes.byteLength} bytes) exceeds max ${cap} bytes for this type`);
  }
  if (Number.isFinite(declaredSize) && declaredSize > 0 && bytes.byteLength !== declaredSize) {
    await quarantineUpload(f.id, `uploaded ${bytes.byteLength} bytes, declared ${declaredSize}`);
    throw new FileError('validation:invalid_request', `uploaded content is ${bytes.byteLength} bytes but ${declaredSize} were declared at prepare`, 'size_bytes');
  }

  // Checksum: compara com o sha informado agora ou, na falta dele, com o
  // declarado no prepare. Antes o sha do prepare era ignorado no finalize.
  const actualSha = await sha256Hex(bytes);
  const expectedSha = String(input.sha256 ?? f.sha256 ?? '').toLowerCase() || null;
  if (expectedSha && expectedSha !== actualSha) {
    await quarantineUpload(f.id, 'sha256 mismatch');
    throw new FileError('file:checksum_mismatch', 'sha256 does not match uploaded content');
  }

  // Dedupe soft: se o mesmo cliente já tem um arquivo com esse sha256 pronto, marca warning
  const warnings: string[] = [];
  if (actualSha) {
    const { data: dupes, error: dedupeError } = await db().from('files')
      .select('id').eq('client_id', f.client_id).eq('sha256', actualSha).neq('id', f.id).limit(1);
    if (dedupeError) warnings.push('dedupe_check_unavailable');
    if (dupes && dupes.length) warnings.push(`duplicate:${dupes[0].id}`);
  }

  // Publica URL/registro pronto e enfileira extração
  const publicUrl = `mcp-files://${f.storage_path}`;
  const { data: finalized, error: finalizeError } = await db().from('files')
    .update({
      file_url: publicUrl, sha256: actualSha, size_bytes: bytes.byteLength,
      status: 'ready', extraction_status: 'pending',
    })
    .eq('id', f.id)
    .eq('status', 'uploading')
    .is('locked_at', null)
    .select('id')
    .maybeSingle();
  if (finalizeError || !finalized) {
    throw new FileError(
      'validation:invalid_request',
      `failed to finalize upload: ${finalizeError?.message ?? 'upload state changed'}`,
    );
  }

  const { data: job, error: jobError } = await db().from('file_processing_jobs')
    .insert({ file_id: f.id, job_type: 'extract', payload: { mime_type: f.mime_type } })
    .select('id').single();
  if (jobError || !job?.id) {
    const { data: rolledBack, error: rollbackError } = await db().from('files')
      .update({
        file_url: f.file_url,
        sha256: f.sha256,
        size_bytes: f.size_bytes,
        status: 'uploading',
        extraction_status: f.extraction_status ?? 'pending',
      })
      .eq('id', f.id)
      .eq('status', 'ready')
      .is('locked_at', null)
      .select('id')
      .maybeSingle();
    if (rollbackError || !rolledBack) {
      throw new FileError(
        'validation:invalid_request',
        `failed to enqueue extraction (${jobError?.message ?? 'job unavailable'}) and rollback finalization (${rollbackError?.message ?? 'upload state changed'})`,
      );
    }
    throw new FileError(
      'validation:invalid_request',
      `failed to enqueue extraction: ${jobError?.message ?? 'job unavailable'}`,
    );
  }
  if (job?.id) kickWorker(job.id);

  if (ctx.resultRefHolder) ctx.resultRefHolder.value = f.id;
  return {
    file_id: f.id, storage_status: 'ready', extraction_status: 'pending',
    processing_job_id: job?.id ?? null, sha256: actualSha, size_bytes: bytes.byteLength,
    ...(f.revision_of_file_id ? { revision_of_file_id: f.revision_of_file_id, version: f.version } : {}),
    warnings,
  };
}

// ─── Core: inline upload (base64) ─────────────────────────────
export async function uploadFileInline(input: z.infer<typeof inlineUploadSchema>, ctx: FileCtx) {
  ensureWriteAllowed(ctx);
  if (!isAllowedMime(input.mime_type)) throw new FileError('file:unsupported_media_type', `MIME not allowed: ${input.mime_type}`);

  const bin = Uint8Array.from(atob(input.content_base64), c => c.charCodeAt(0));
  if (bin.byteLength > LIMITS.inlineMaxBytes) {
    throw new FileError(
      'file:too_large',
      `O arquivo tem ${(bin.byteLength / 1048576).toFixed(1)} MB e o envio inline (base64) vai até ${Math.round(LIMITS.inlineMaxBytes / 1048576)} MB. ${passoAPassoAssinado(input.mime_type)}`,
    );
  }
  const sha = await sha256Hex(bin);
  const existing = await findByIdempotency(ctx, input.idempotency_key);
  if (existing) {
    const sameClientAndPayload =
      existing.client_id === input.client_id
      && (existing.project_id ?? null) === (input.project_id ?? null)
      && existing.file_name === input.file_name
      && existing.mime_type === input.mime_type
      && existing.folder === input.folder
      && (existing.file_type ?? null) === (input.file_type ?? null)
      && Number(existing.size_bytes) === bin.byteLength
      && String(existing.sha256 ?? '').toLowerCase() === sha;
    if (!sameClientAndPayload) {
      throw new FileError(
        'conflict:idempotency',
        'idempotency_key belongs to a different client or inline payload',
      );
    }
    return _summarize(existing, { reused: true });
  }

  await assertClientAndProject(input.client_id, input.project_id);

  const defs = computeDefaults(input.folder, input.sensitivity);
  const fileId = crypto.randomUUID();
  const path = storagePath(input.client_id, fileId, 1, input.file_name);

  const { error: upErr } = await db().storage.from(LIMITS.bucket)
    .upload(path, bin, { contentType: input.mime_type, upsert: false });
  if (upErr) throw new FileError('validation:invalid_request', `storage: ${upErr.message}`);

  const { data: inserted, error: insErr } = await db().from('files').insert({
    id: fileId,
    client_id: input.client_id, project_id: input.project_id ?? null,
    uploaded_by: input.client_id, file_name: input.file_name,
    file_url: `mcp-files://${path}`, file_type: input.file_type ?? null, folder: input.folder,
    approval_status: 'none',
    agency_approval_status: 'not_requested',
    description: input.description ?? null, version: 1,
    mime_type: input.mime_type, extension: extFromName(input.file_name),
    size_bytes: bin.byteLength, sha256: sha,
    storage_bucket: LIMITS.bucket, storage_path: path,
    tags: input.tags ?? [], visibility: defs.visibility, sensitivity: defs.sensitivity,
    requires_approval: false,
    status: 'ready', extraction_status: 'pending',
    source: ctx.origin ?? 'mcp', idempotency_key: scopedIdempotencyKey(ctx, input.idempotency_key),
  }).select('*').single();
  if (insErr) {
    const cleanupError = await cleanupUploadedObject(path);
    throw new FileError(
      'validation:invalid_request',
      cleanupError
        ? `${insErr.message}; storage compensation failed: ${cleanupError}`
        : insErr.message,
    );
  }

  const warnings: string[] = [];
  const { data: jobRow, error: jobError } = await db().from('file_processing_jobs').insert({
    file_id: fileId, job_type: 'extract', payload: { mime_type: input.mime_type },
  }).select('id').single();
  if (jobError || !jobRow?.id) {
    warnings.push(await markExtractionEnqueueFailed(fileId, jobError?.message ?? 'job unavailable'));
    inserted.extraction_status = 'failed';
  } else {
    kickWorker(jobRow.id);
  }

  if (ctx.resultRefHolder) ctx.resultRefHolder.value = fileId;

  // Dedupe warning
  const { data: dupes } = await db().from('files')
    .select('id').eq('client_id', input.client_id).eq('sha256', sha).neq('id', fileId).limit(1);
  if (dupes && dupes.length) warnings.push(`duplicate:${dupes[0].id}`);

  return _summarize(inserted, { warnings });
}

function _summarize(f: any, extra: Record<string, unknown> = {}) {
  return {
    file_id: f.id, file_name: f.file_name, mime_type: f.mime_type,
    size_bytes: f.size_bytes, version: f.version,
    status: f.status, extraction_status: f.extraction_status,
    approval_state: f.approval_status,
    is_internal_document: (f.visibility === 'internal'),
    visibility: f.visibility, sensitivity: f.sensitivity,
    sha256: f.sha256, folder: f.folder,
    ...extra,
  };
}

// ─── Read: content ────────────────────────────────────────────
export async function getFileContent(input: z.infer<typeof getContentSchema>, ctx: FileCtx) {
  const { data: f } = await db().from('files').select('*').eq('id', input.file_id).maybeSingle();
  if (!f) throw new FileError('resource:not_found', 'file not found');
  if (f.status === 'quarantined') throw new FileError('file:quarantined', 'file is quarantined');

  const isSensitive = f.sensitivity === 'confidential' || f.sensitivity === 'restricted';
  if (isSensitive) {
    const has = ctx.scopes.includes('files:sensitive:read') || ctx.scopes.includes('admin');
    if (!has) throw new FileError('auth:forbidden', 'files:sensitive:read required for confidential/restricted content');
  }

  if (input.mode === 'metadata') {
    return { file: _summarize(f), extraction_status: f.extraction_status, content_available: !!(f.extraction_status === 'completed' || f.extraction_status === 'partial') };
  }

  if (f.extraction_status === 'pending' || f.extraction_status === 'processing') {
    return { file: _summarize(f), extraction_status: f.extraction_status, content: null, warnings: ['extraction in progress'] };
  }
  if (f.extraction_status === 'unsupported') {
    return { file: _summarize(f), extraction_status: 'unsupported', content: null, warnings: ['content extraction not supported for this type'] };
  }

  let q = db().from('file_content_chunks').select('*', { count: 'exact' })
    .eq('file_id', f.id)
    .order('chunk_index', { ascending: true })
    .range(input.offset, input.offset + input.limit - 1);
  if (input.mode === 'pages') {
    if (input.start_page) q = q.gte('page_number', input.start_page);
    if (input.end_page) q = q.lte('page_number', input.end_page);
  } else if (input.mode === 'sheets' && input.sheet_name) {
    q = q.eq('sheet_name', input.sheet_name);
  } else if (input.mode === 'slides') {
    if (input.start_slide) q = q.gte('slide_number', input.start_slide);
    if (input.end_slide) q = q.lte('slide_number', input.end_slide);
  }
  const { data: chunks, count } = await q;
  const total = count ?? 0;
  return {
    file: _summarize(f), extraction_status: f.extraction_status,
    chunks: chunks ?? [], total,
    has_more: input.offset + (chunks?.length ?? 0) < total,
    next_offset: input.offset + (chunks?.length ?? 0),
  };
}

// ─── Read: search ─────────────────────────────────────────────
export async function searchFileContent(input: z.infer<typeof searchContentSchema>, ctx: FileCtx) {
  const canSensitive = ctx.scopes.includes('files:sensitive:read') || ctx.scopes.includes('admin');

  // Os filtros de quarentena e sensibilidade entram na consulta (join
  // !inner), nao em memoria: assim total e has_more contam so o que o
  // chamador pode ver, e uma pagina nao volta vazia com has_more=true.
  let q = db().from('file_content_chunks')
    .select('id,file_id,client_id,project_id,page_number,sheet_name,slide_number,text,files!inner(id,file_name,folder,sensitivity,visibility,status)', { count: 'exact' })
    .textSearch('search_vector', input.query, { config: 'portuguese', type: 'websearch' })
    .neq('files.status', 'quarantined')
    .range(input.offset, input.offset + input.limit - 1);
  if (!canSensitive) {
    q = q.or('sensitivity.is.null,sensitivity.eq.normal', { referencedTable: 'files' });
  }

  if (input.client_id) q = q.eq('client_id', input.client_id);
  if (input.project_id) q = q.eq('project_id', input.project_id);
  if (input.file_id) q = q.eq('file_id', input.file_id);
  if (input.folder) q = q.eq('files.folder', input.folder);

  const { data, count, error } = await q;
  if (error) throw new FileError('validation:invalid_request', error.message);

  const results = (data ?? [])
    .map((r: any) => ({
      file_id: r.file_id, file_name: r.files?.file_name,
      snippet: input.include_snippets ? r.text.slice(0, 320) : undefined,
      page_number: r.page_number, sheet_name: r.sheet_name, slide_number: r.slide_number,
      score: 1,
    }));

  return {
    results, total: count ?? results.length,
    has_more: input.offset + results.length < (count ?? 0),
    next_offset: input.offset + results.length,
  };
}

// ─── Write: metadata ──────────────────────────────────────────
/**
 * INF-14 (03/12/2026): versão final (raiz travada) ou em revisão só aceita
 * metadado interno. A guarda do banco (files_secure_guard) recusava qualquer
 * UPDATE; a migração 20261203210000 libera tags e descrição. Aqui o pedido
 * com outro campo é recusado antes, com o nome dos campos, e o erro antigo do
 * banco (migração ainda não aplicada) volta em frase clara.
 */
export const METADADO_LIVRE_EM_VERSAO_FINAL: ReadonlySet<string> = new Set(['tags', 'description']);
export const MENSAGEM_MIGRACAO_PENDENTE =
  'Versão final: tags e descrição só ficam editáveis depois da migração 20261203210000 (pendente de OK). Conteúdo continua imutável.';
const ERRO_DE_VERSAO_FINAL = /terminal file versions are immutable|file versions under review or released are immutable/i;

const igual = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

type EstadoDaRaiz = { locked_at: string | null; visibility: string | null; agency_approval_status: string | null; approval_status: string | null };

/** 'final' (raiz travada), 'em_revisao' (fora do interno sem pedido) ou null (editável). Mesma regra da guarda. */
export function estadoDeVersaoFinal(raiz: EstadoDaRaiz | null, proprio: { locked_at?: string | null }): 'final' | 'em_revisao' | null {
  if (raiz?.locked_at || proprio.locked_at) return 'final';
  if (!raiz) return null;
  const editavel = (raiz.visibility ?? 'internal') === 'internal'
    && (raiz.agency_approval_status ?? 'not_requested') === 'not_requested'
    && (raiz.approval_status ?? 'none') === 'none';
  return editavel ? null : 'em_revisao';
}

export async function updateFileMetadata(input: z.infer<typeof updateMetadataSchema>, ctx: FileCtx) {
  ensureWriteAllowed(ctx);
  const { data: f } = await db().from('files').select('*').eq('id', input.file_id).maybeSingle();
  if (!f) throw new FileError('resource:not_found', 'file not found');
  if (f.status === 'archived') throw new FileError('write:forbidden', 'file is archived');

  const patch: Record<string, unknown> = {};
  if (input.project_id !== undefined && !igual(input.project_id, f.project_id)) {
    if (input.project_id) await assertClientAndProject(f.client_id, input.project_id);
    patch.project_id = input.project_id;
  }
  // Só o que muda de verdade entra no patch: mandar o mesmo valor não conta como mudança.
  for (const k of ['folder','file_type','sensitivity','description','caption','tags'] as const) {
    const v = (input as any)[k];
    if (v !== undefined && !igual(v, f[k])) (patch as any)[k] = v;
  }
  if (Object.keys(patch).length === 0) return _summarize(f);

  // Versão final ou em revisão: só tags e descrição. A raiz decide (card de carrossel segue a capa).
  let raiz: EstadoDaRaiz | null = f;
  if (f.parent_file_id) {
    const { data: r } = await db().from('files')
      .select('locked_at, visibility, agency_approval_status, approval_status')
      .eq('id', f.parent_file_id).maybeSingle();
    raiz = (r as EstadoDaRaiz | null) ?? null;
  }
  const estado = estadoDeVersaoFinal(raiz, f);
  if (estado) {
    const bloqueados = Object.keys(patch).filter((k) => !METADADO_LIVRE_EM_VERSAO_FINAL.has(k));
    if (bloqueados.length) {
      const onde = estado === 'final' ? 'versão final (travada depois da aprovação)' : 'versão em revisão';
      throw new FileError(
        'write:forbidden',
        `Este arquivo é ${onde}: não dá para mudar ${bloqueados.join(', ')}. Em versão final só tags e descrição mudam; para mudar o conteúdo, crie uma nova versão (aceleriq_create_file_version ou aceleriq_prepare_file_upload com revision_of_file_id). Nada foi alterado.`,
        bloqueados[0],
      );
    }
  }

  const { data: updated, error } = await db().from('files').update(patch).eq('id', f.id).select('*').single();
  if (error) {
    if (ERRO_DE_VERSAO_FINAL.test(error.message)) throw new FileError('write:forbidden', MENSAGEM_MIGRACAO_PENDENTE);
    throw new FileError('validation:invalid_request', error.message);
  }
  if (ctx.resultRefHolder) ctx.resultRefHolder.value = f.id;
  return _summarize(updated, estado ? { versao_final: true, alterado: Object.keys(patch) } : {});
}

// ─── Write: create version ────────────────────────────────────
export async function createFileVersion(input: z.infer<typeof createVersionSchema>, ctx: FileCtx) {
  ensureWriteAllowed(ctx);
  const { data: parent } = await db().from('files').select('*').eq('id', input.parent_file_id).maybeSingle();
  if (!parent) throw new FileError('resource:not_found', 'parent file not found');
  if (parent.folder === 'contratos' && parent.status !== 'ready') {
    throw new FileError('write:forbidden', 'signed contract copies are immutable');
  }
  if (!isAllowedMime(input.mime_type)) throw new FileError('file:unsupported_media_type', `MIME not allowed: ${input.mime_type}`);

  const existing = await findByIdempotency(ctx, input.idempotency_key);
  if (existing) {
    // A mesma chave so vale para a mesma versao do mesmo pai. Antes o replay
    // devolvia qualquer arquivo da chave e dizia que era versao deste pai.
    if (existing.revision_of_file_id !== parent.id) {
      throw new FileError('conflict:idempotency', 'idempotency_key belongs to a version of a different file');
    }
    return _summarize(existing, { reused: true, revision_of_file_id: parent.id });
  }

  const bin = Uint8Array.from(atob(input.content_base64), c => c.charCodeAt(0));
  if (bin.byteLength > LIMITS.inlineMaxBytes) {
    throw new FileError(
      'file:too_large',
      `A versão tem ${(bin.byteLength / 1048576).toFixed(1)} MB e o envio inline vai até ${Math.round(LIMITS.inlineMaxBytes / 1048576)} MB. ${passoAPassoAssinado(input.mime_type, `, revision_of_file_id=${parent.id}`)}`,
    );
  }
  const sha = await sha256Hex(bin);

  const newVersion = (parent.version ?? 1) + 1;
  const newId = crypto.randomUUID();
  const fileName = input.file_name ?? parent.file_name;
  const path = storagePath(parent.client_id, newId, newVersion, fileName);

  const { error: upErr } = await db().storage.from(LIMITS.bucket)
    .upload(path, bin, { contentType: input.mime_type, upsert: false });
  if (upErr) throw new FileError('validation:invalid_request', `storage: ${upErr.message}`);

  const { data: inserted, error: insErr } = await db().from('files').insert({
    id: newId,
    client_id: parent.client_id, project_id: parent.project_id,
    uploaded_by: parent.uploaded_by, parent_file_id: null,
    revision_of_file_id: parent.id,
    file_name: fileName, file_url: `mcp-files://${path}`,
    file_type: parent.file_type, folder: parent.folder,
    approval_status: 'none',
    agency_approval_status: 'not_requested',
    description: input.version_notes ?? parent.description, version: newVersion,
    mime_type: input.mime_type, extension: extFromName(fileName),
    size_bytes: bin.byteLength, sha256: sha,
    storage_bucket: LIMITS.bucket, storage_path: path,
    tags: parent.tags, visibility: 'internal', sensitivity: parent.sensitivity,
    requires_approval: false,
    status: 'ready', extraction_status: 'pending',
    source: ctx.origin ?? 'mcp', idempotency_key: scopedIdempotencyKey(ctx, input.idempotency_key),
  }).select('*').single();
  if (insErr) {
    const cleanupError = await cleanupUploadedObject(path);
    throw new FileError(
      'validation:invalid_request',
      cleanupError
        ? `${insErr.message}; storage compensation failed: ${cleanupError}`
        : insErr.message,
    );
  }

  const warnings: string[] = [];
  const { data: vJob, error: vJobError } = await db().from('file_processing_jobs')
    .insert({ file_id: newId, job_type: 'extract', payload: { mime_type: input.mime_type } })
    .select('id').single();
  if (vJobError || !vJob?.id) {
    warnings.push(await markExtractionEnqueueFailed(newId, vJobError?.message ?? 'job unavailable'));
    inserted.extraction_status = 'failed';
  } else {
    kickWorker(vJob.id);
  }
  if (ctx.resultRefHolder) ctx.resultRefHolder.value = newId;
  return _summarize(inserted, { revision_of_file_id: parent.id, ...(warnings.length > 0 ? { warnings } : {}) });
}

// ─── Write: archive/restore ───────────────────────────────────
export async function archiveFile(input: z.infer<typeof archiveSchema>, ctx: FileCtx) {
  ensureWriteAllowed(ctx);
  const { data: f } = await db().from('files').select('*').eq('id', input.file_id).maybeSingle();
  if (!f) throw new FileError('resource:not_found', 'file not found');
  if (f.folder === 'contratos' && f.sensitivity === 'restricted') {
    throw new FileError('write:forbidden', 'signed contract cannot be archived via MCP');
  }
  const { data, error } = await db().from('files')
    .update({ status: 'archived', archived_at: new Date().toISOString(),
      description: input.reason ? `${f.description ?? ''}\n[archived] ${input.reason}` : f.description })
    .eq('id', f.id).select('*').single();
  if (error) throw new FileError('validation:invalid_request', error.message);
  if (ctx.resultRefHolder) ctx.resultRefHolder.value = f.id;
  return _summarize(data);
}
export async function restoreFile(input: z.infer<typeof restoreSchema>, ctx: FileCtx) {
  ensureWriteAllowed(ctx);
  const { data: f } = await db().from('files').select('*').eq('id', input.file_id).maybeSingle();
  if (!f) throw new FileError('resource:not_found', 'file not found');
  // Restaurar so desfaz um arquivamento. Antes qualquer status virava
  // 'ready', inclusive 'quarantined' (checksum errado) e 'uploading'
  // (objeto nunca validado), o que reabria arquivo que nunca foi aceito.
  if (f.status !== 'archived') {
    throw new FileError('write:forbidden', `only archived files can be restored (status: ${f.status})`);
  }
  const { data, error } = await db().from('files')
    .update({ status: 'ready', archived_at: null })
    .eq('id', f.id)
    .eq('status', 'archived')
    .select('*').maybeSingle();
  if (error) throw new FileError('validation:invalid_request', error.message);
  if (!data) throw new FileError('write:forbidden', 'file is no longer archived');
  if (ctx.resultRefHolder) ctx.resultRefHolder.value = f.id;
  return _summarize(data);
}

// ─── Read: processing status ──────────────────────────────────
export async function getProcessingStatus(input: z.infer<typeof processingStatusSchema>) {
  if (input.processing_job_id) {
    const { data: j } = await db().from('file_processing_jobs').select('*').eq('id', input.processing_job_id).maybeSingle();
    if (!j) throw new FileError('resource:not_found', 'job not found');
    const { data: f } = await db().from('files').select('id,status,extraction_status,page_count,sheet_count,slide_count').eq('id', j.file_id).maybeSingle();
    return {
      job_id: j.id, file_id: j.file_id,
      upload_status: f?.status ?? null, extraction_status: f?.extraction_status ?? null,
      progress_percent: j.progress, warnings: [],
      error_code: j.last_error ? 'file:extraction_failed' : null,
      updated_at: j.updated_at,
      page_count: f?.page_count ?? null, sheet_count: f?.sheet_count ?? null, slide_count: f?.slide_count ?? null,
    };
  }
  const { data: f } = await db().from('files').select('id,status,extraction_status,page_count,sheet_count,slide_count').eq('id', input.file_id!).maybeSingle();
  if (!f) throw new FileError('resource:not_found', 'file not found');
  const { data: j } = await db().from('file_processing_jobs').select('id,progress,last_error,updated_at').eq('file_id', f.id).order('created_at', { ascending: false }).limit(1).maybeSingle();
  return {
    job_id: j?.id ?? null, file_id: f.id,
    upload_status: f.status, extraction_status: f.extraction_status,
    progress_percent: j?.progress ?? (f.extraction_status === 'completed' ? 100 : 0),
    warnings: [], error_code: j?.last_error ? 'file:extraction_failed' : null,
    updated_at: j?.updated_at ?? null,
    page_count: f.page_count, sheet_count: f.sheet_count, slide_count: f.slide_count,
  };
}
