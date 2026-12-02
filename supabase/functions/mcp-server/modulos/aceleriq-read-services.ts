// Aceleriq OS — Read-only service layer for MCP (Round 3).
// Consults existing tables directly. Does NOT create tables, mirrors, caches,
// duplicate IDs or alter any record. Does NOT touch api-gateway.
//
// Every function:
//   - selects explicit fields (no `select *`);
//   - applies a hard row cap and a per-query timeout;
//   - filters `deleted_at IS NULL` where the column exists;
//   - never returns sensitive fields (portal_password, first_access_token,
//     services_config, internal_notes, sync_error, etc.).

// O dossiê usa as leituras de métricas. Os dois arquivos se importam, e
// isso é seguro aqui: cada lado só chama o outro DENTRO de função, nunca
// no carregamento do módulo, então o ciclo se resolve em tempo de chamada.
import { listAdsPerformance, listSocialMetrics, listSocialPosts } from './aceleriq-metrics-services.ts';
import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { assertClientAccess, type AuthContext } from '../../_shared/mcp-auth.ts';

// ─── Config ───────────────────────────────────────────────────
export const READ_LIMITS = {
  defaultPageSize: 25,
  maxPageSize: 500,
  searchMaxPerEntity: 10,
  contextRecentFiles: 20,
  contextRecentRequests: 20,
  contextOpenTasks: 100,
  queryTimeoutMs: 8000,
} as const;

// Keep UUID filters below conservative proxy/request-line limits. Supporting
// a larger client set requires a versioned RPC/view rather than a giant URL.
const MAX_CLIENT_IDS_PER_POSTGREST_FILTER = 100;

function enrichFile<T extends Record<string, any>>(f: T): T & {
  approval_state: 'approved' | 'pending' | 'rejected' | 'not_required';
  requires_approval: boolean;
  is_internal_document: boolean;
} {
  const visibility = String(f?.visibility ?? 'internal');
  const requires = visibility === 'approval' && f?.requires_approval === true;
  const raw = String(f?.approval_status ?? 'none');
  const state: 'approved' | 'pending' | 'rejected' | 'not_required' =
    requires && (raw === 'approved' || raw === 'pending' || raw === 'rejected')
      ? raw
      : 'not_required';
  return {
    ...f,
    approval_state: state,
    requires_approval: requires,
    is_internal_document: visibility === 'internal',
  };
}

export function pageMeta(count: number | null | undefined, limit: number, offset: number) {
  const total = count ?? 0;
  const returned = Math.max(0, Math.min(limit, Math.max(0, total - offset)));
  const has_more = offset + returned < total;
  return {
    total,
    limit,
    offset,
    has_more,
    next_offset: has_more ? offset + limit : null,
  };
}

export const ALLOWED_ENTITY_TYPES = [
  'client',
  'project',
  'task',
  'briefing',
  'report',
  'workspace_node',
  'file',
  'client_request',
  'milestone',
] as const;
export type EntityType = (typeof ALLOWED_ENTITY_TYPES)[number];

// ─── Supabase (service role, read-only usage) ─────────────────
let cached: SupabaseClient | null = null;
// Exportado para as leituras de métricas, que moram em arquivo próprio: uma
// conexão só, com o mesmo cabeçalho de auditoria, em vez de duas.
export function db(): SupabaseClient {
  if (cached) return cached;
  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) throw new Error('SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not configured');
  cached = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { 'x-mcp-read': '1' } },
  });
  return cached;
}

async function withTimeout<T>(p: PromiseLike<T>, ms = READ_LIMITS.queryTimeoutMs): Promise<T> {
  return await Promise.race([
    Promise.resolve(p),
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error(`Query timeout after ${ms}ms`)), ms),
    ),
  ]);
}

function clampLimit(n: unknown, def: number = READ_LIMITS.defaultPageSize): number {
  const v = Number(n);
  if (!Number.isFinite(v) || v <= 0) return def;
  return Math.min(Math.floor(v), READ_LIMITS.maxPageSize);
}

function clampOffset(n: unknown): number {
  const v = Number(n);
  if (!Number.isFinite(v) || v < 0) return 0;
  return Math.floor(v);
}

function esc(term: string): string {
  // Escape PostgREST ilike wildcards inside a user string.
  return term.replace(/[%_,()]/g, ' ').trim();
}

export function isUuid(s: unknown): s is string {
  return typeof s === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
}

// Whitelisted field selections — kept narrow on purpose.
const F = {
  client:
    'id, full_name, company_name, email, phone, avatar_url, plan_name, plan_status, plan_value, plan_renewal_date, client_type, brand, onboarding_done, created_at, updated_at',
  clientPublic:
    'id, full_name, company_name, email, avatar_url, plan_name, plan_status, client_type, brand, created_at',
  project:
    'id, client_id, name, description, project_type, status, progress, start_date, deadline, brand, billing_mode, total_value, created_at, updated_at',
  task:
    'id, project_id, milestone_id, title, description, status, kanban_status, priority, assigned_to, due_date, progress, task_order, workstream, delivery_type, source, created_at, updated_at',
  taskLite:
    'id, project_id, title, status, kanban_status, priority, due_date, workstream, delivery_type, source, updated_at',
  briefing:
    'id, client_id, project_id, submitted, required, responses, created_at',
  briefingLite: 'id, client_id, project_id, submitted, required, created_at',
  report:
    'id, project_id, client_id, title, period_start, period_end, summary, highlights, next_steps, status, metrics, chart_type, chart_data, images, file_url, created_at',
  reportLite:
    'id, project_id, client_id, title, period_start, period_end, status, created_at',
  workspaceNode:
    'id, parent_id, scope, client_id, kind, name, mime, size_bytes, duration_sec, storage_path, thumb_path, sort_index, created_at, updated_at',
  file:
    'id, project_id, client_id, file_name, file_type, folder, approval_status, agency_approval_status, visibility, requires_approval, status, archived_at, approval_requested_at, feedback, version, parent_file_id, revision_of_file_id, locked_at, caption, description, created_at',
  fileLite:
    'id, project_id, client_id, file_name, file_type, folder, approval_status, agency_approval_status, visibility, requires_approval, status, archived_at, created_at',
  request:
    'id, client_id, project_id, title, description, priority, status, created_at, updated_at',
  milestone:
    'id, project_id, title, description, status, target_date, milestone_order, created_at',
} as const;

// ─── list_clients ────────────────────────────────────────────
/**
 * O funil comercial da casa, somente leitura.
 *
 * Área INTERNA: chave restrita a clientes não enxerga NADA daqui — o funil
 * de vendas não é assunto de cliente nenhum. Campo vazio volta como
 * "nao_confirmado", nunca zero nem "não existe": não perguntado e
 * respondido com "nada" são coisas diferentes.
 */
export async function listOpportunities(
  opts: {
    classe?: string;
    etapa?: string;
    incluir_fechadas?: boolean;
    limit?: number;
    offset?: number;
  },
  ctx: AuthContext,
) {
  const limit = clampLimit(opts.limit);
  const offset = clampOffset(opts.offset);
  if (!ctx.dataScope.unrestricted) {
    return { items: [], ...pageMeta(0, limit, offset) };
  }

  let qb = db()
    .from('commercial_leads')
    .select(
      'id, name, company, stage, classe, origin, monthly_value, one_off_value, owner_id, next_action, next_action_at, expected_close_date, qualificacao, created_at',
      { count: 'exact' },
    )
    .is('archived_at', null)
    .order('created_at', { ascending: false });
  if (!opts.incluir_fechadas) qb = qb.not('stage', 'in', '("ganho","perdido")');
  if (opts.etapa) qb = qb.eq('stage', opts.etapa);
  if (opts.classe === 'sem_classe') qb = qb.is('classe', null);
  else if (opts.classe) qb = qb.eq('classe', opts.classe);

  const { data, error, count } = await withTimeout(qb.range(offset, offset + limit - 1));
  if (error) throw new Error(`commercial_leads: ${error.message}`);

  const ownerIds = [...new Set((data ?? []).map((r) => r.owner_id).filter(isUuid))];
  const nomes = new Map<string, string>();
  if (ownerIds.length > 0) {
    const { data: owners, error: ownersError } = await withTimeout(
      db().from('profiles').select('id, full_name').in('id', ownerIds),
    );
    if (!ownersError) {
      for (const o of owners ?? []) nomes.set(String(o.id), String(o.full_name ?? ''));
    }
  }

  const items = (data ?? []).map((r) => ({
    id: r.id,
    nome: r.name,
    empresa: r.company ?? null,
    etapa: r.stage,
    classe: r.classe ?? 'nao_confirmado',
    origem: r.origin,
    responsavel: r.owner_id
      ? { id: r.owner_id, nome: nomes.get(String(r.owner_id)) || null }
      : null,
    proxima_acao: r.next_action ?? null,
    prazo: r.next_action_at ?? r.expected_close_date ?? null,
    mensalidade_proposta: Number(r.monthly_value) || 0,
    entrada_proposta: Number(r.one_off_value) || 0,
    qualificacao: r.qualificacao && typeof r.qualificacao === 'object' ? r.qualificacao : {},
    criado_em: r.created_at,
  }));
  return { items, ...pageMeta(count ?? items.length, limit, offset) };
}

export async function listClients(
  opts: { query?: string; limit?: number; offset?: number },
  ctx: AuthContext,
) {
  const limit = clampLimit(opts.limit);
  const offset = clampOffset(opts.offset);
  const q = opts.query ? esc(opts.query) : '';

  if (!ctx.dataScope.unrestricted && ctx.dataScope.clientIds.length === 0) {
    return { items: [], ...pageMeta(0, limit, offset) };
  }

  // profiles.id and user_roles.user_id both reference auth.users(id), but
  // there is no direct FK between the two public tables. PostgREST therefore
  // cannot embed user_roles from profiles. Resolve the role gate explicitly
  // and page through every role row so the API row ceiling cannot truncate it.
  const clientIdSet = new Set<string>();
  let roleOffset = 0;
  while (true) {
    let rolesQb = db()
      .from('user_roles')
      .select('user_id', { count: 'exact' })
      .eq('role', 'client')
      .order('user_id', { ascending: true });
    if (!ctx.dataScope.unrestricted) {
      rolesQb = rolesQb.in('user_id', ctx.dataScope.clientIds);
    }

    const { data: roleRows, error: roleError, count: roleCount } = await withTimeout(
      rolesQb.range(roleOffset, roleOffset + READ_LIMITS.maxPageSize - 1),
    );
    if (roleError) throw new Error(`user_roles: ${roleError.message}`);

    for (const row of roleRows ?? []) {
      if (isUuid(row.user_id)) clientIdSet.add(row.user_id);
    }
    const returned = roleRows?.length ?? 0;
    roleOffset += returned;
    if (returned < READ_LIMITS.maxPageSize || (roleCount !== null && roleOffset >= roleCount)) {
      break;
    }
  }

  const clientIds = [...clientIdSet];
  if (clientIds.length === 0) {
    return { items: [], ...pageMeta(0, limit, offset) };
  }

  const filtroDeBusca = q
    ? `full_name.ilike.%${q}%,company_name.ilike.%${q}%,email.ilike.%${q}%`
    : null;

  // Acima do teto seguro do filtro .in() do PostgREST (a URL estoura e a
  // chamada falha), a lista e montada em lotes: cada lote traz os perfis
  // que cabem, tudo e ordenado aqui e a pagina e recortada em memoria.
  // Antes isto lancava erro e o principal sem restricao ficava sem lista
  // assim que a casa passou de 100 clientes.
  if (clientIds.length > MAX_CLIENT_IDS_PER_POSTGREST_FILTER) {
    const perfis: Array<Record<string, unknown>> = [];
    for (let i = 0; i < clientIds.length; i += MAX_CLIENT_IDS_PER_POSTGREST_FILTER) {
      const lote = clientIds.slice(i, i + MAX_CLIENT_IDS_PER_POSTGREST_FILTER);
      let loteQb = db()
        .from('profiles')
        .select(F.client)
        .in('id', lote)
        .is('deleted_at', null);
      if (filtroDeBusca) loteQb = loteQb.or(filtroDeBusca);
      const { data: parte, error: parteErro } = await withTimeout(loteQb);
      if (parteErro) throw new Error(`profiles: ${parteErro.message}`);
      for (const p of parte ?? []) perfis.push(p as Record<string, unknown>);
    }
    const nomeDaEmpresa = (p: Record<string, unknown>) => {
      const v = p.company_name;
      return typeof v === 'string' && v.trim() ? v : null;
    };
    perfis.sort((a, b) => {
      const ea = nomeDaEmpresa(a);
      const eb = nomeDaEmpresa(b);
      if (ea === null && eb === null) return 0;
      if (ea === null) return 1;
      if (eb === null) return -1;
      return ea.localeCompare(eb, 'pt-BR', { sensitivity: 'base' });
    });
    const pagina = perfis.slice(offset, offset + limit);
    return { items: pagina, ...pageMeta(perfis.length, limit, offset) };
  }

  let qb = db()
    .from('profiles')
    .select(F.client, { count: 'exact' })
    .in('id', clientIds)
    .is('deleted_at', null);

  if (filtroDeBusca) qb = qb.or(filtroDeBusca);

  const { data, error, count } = await withTimeout(
    qb.order('company_name', { ascending: true, nullsFirst: false })
      .range(offset, offset + limit - 1),
  );
  if (error) throw new Error(`profiles: ${error.message}`);
  return { items: data ?? [], ...pageMeta(count, limit, offset) };
}

// ─── get_client_context ──────────────────────────────────────
export async function getClientContext(opts: { client_id: string }, ctx: AuthContext) {
  if (!isUuid(opts.client_id)) throw new Error('client_id must be a UUID');
  const id = opts.client_id;
  assertClientAccess(ctx, id);

  const role = await withTimeout(
    db().from('user_roles').select('role').eq('user_id', id).eq('role', 'client').maybeSingle(),
  );
  if (role.error) throw new Error(`user_roles: ${role.error.message}`);
  if (!role.data) throw new Error('Not a client');

  const [profile, projects, briefings, reports, files, requests] = await Promise.all([
    withTimeout(db().from('profiles').select(F.client).eq('id', id).is('deleted_at', null).maybeSingle()),
    withTimeout(db().from('projects').select(F.project).eq('client_id', id).is('deleted_at', null)
      .order('updated_at', { ascending: false }).limit(50)),
    withTimeout(db().from('briefings').select(F.briefingLite).eq('client_id', id)
      .order('created_at', { ascending: false }).limit(20)),
    withTimeout(db().from('reports').select(F.reportLite).eq('client_id', id)
      .order('created_at', { ascending: false }).limit(20)),
    withTimeout(db().from('files').select(F.fileLite).eq('client_id', id)
      .order('created_at', { ascending: false }).limit(READ_LIMITS.contextRecentFiles)),
    withTimeout(db().from('client_requests').select(F.request).eq('client_id', id)
      .order('created_at', { ascending: false }).limit(READ_LIMITS.contextRecentRequests)),
  ]);

  for (const r of [profile, projects, briefings, reports, files, requests]) {
    if (r.error) throw new Error(`context: ${r.error.message}`);
  }

  const projectIds = (projects.data ?? []).map(p => p.id);
  let openTasks: unknown[] = [];
  let upcomingMilestones: unknown[] = [];

  if (projectIds.length > 0) {
    const [tasksRes, msRes] = await Promise.all([
      withTimeout(
        db().from('tasks').select(F.taskLite)
          .in('project_id', projectIds)
          .is('deleted_at', null)
          .not('status', 'in', '("done","archived","cancelled")')
          .order('due_date', { ascending: true, nullsFirst: false })
          .limit(READ_LIMITS.contextOpenTasks),
      ),
      withTimeout(
        db().from('milestones').select(F.milestone)
          .in('project_id', projectIds)
          .is('deleted_at', null)
          .not('status', 'eq', 'completed')
          .order('target_date', { ascending: true, nullsFirst: false })
          .limit(50),
      ),
    ]);
    if (tasksRes.error) throw new Error(`tasks: ${tasksRes.error.message}`);
    if (msRes.error) throw new Error(`milestones: ${msRes.error.message}`);
    openTasks = tasksRes.data ?? [];
    upcomingMilestones = msRes.data ?? [];
  }

  return {
    client_id: id,
    profile: profile.data ?? null,
    projects: projects.data ?? [],
    open_tasks: openTasks,
    upcoming_milestones: upcomingMilestones,
    briefings: briefings.data ?? [],
    reports: reports.data ?? [],
    recent_files: files.data ?? [],
    requests: requests.data ?? [],
    counters: {
      projects: (projects.data ?? []).length,
      open_tasks: openTasks.length,
      briefings: (briefings.data ?? []).length,
      reports: (reports.data ?? []).length,
      recent_files: (files.data ?? []).length,
      requests: (requests.data ?? []).length,
    },
  };
}

// ─── list_projects ───────────────────────────────────────────
export async function listProjects(opts: {
  client_id?: string; status?: string; query?: string; limit?: number; offset?: number;
}, ctx: AuthContext) {
  const limit = clampLimit(opts.limit);
  const offset = clampOffset(opts.offset);
  let qb = db().from('projects').select(F.project, { count: 'exact' }).is('deleted_at', null);
  if (opts.client_id) {
    if (!isUuid(opts.client_id)) throw new Error('client_id must be a UUID');
    assertClientAccess(ctx, opts.client_id);
    qb = qb.eq('client_id', opts.client_id);
  } else if (!ctx.dataScope.unrestricted) {
    if (ctx.dataScope.clientIds.length === 0) {
      return { items: [], ...pageMeta(0, limit, offset) };
    }
    qb = qb.in('client_id', ctx.dataScope.clientIds);
  }
  if (opts.status) qb = qb.eq('status', opts.status);
  if (opts.query) {
    const q = esc(opts.query);
    qb = qb.or(`name.ilike.%${q}%,description.ilike.%${q}%`);
  }
  const { data, error, count } = await withTimeout(
    qb.order('updated_at', { ascending: false }).range(offset, offset + limit - 1),
  );
  if (error) throw new Error(`projects: ${error.message}`);
  return { items: data ?? [], ...pageMeta(count, limit, offset) };
}

// ─── get_project ─────────────────────────────────────────────
export async function getProject(opts: { project_id: string }, ctx: AuthContext) {
  if (!isUuid(opts.project_id)) throw new Error('project_id must be a UUID');
  const id = opts.project_id;

  // Resolve and authorize the parent client before issuing any child query.
  // The service-role client must never fetch another client's related rows and
  // only then decide whether the caller was allowed to see them.
  const project = await withTimeout(
    db().from('projects').select(`${F.project},scope`).eq('id', id).is('deleted_at', null).maybeSingle(),
  );
  if (project.error) throw new Error(`get_project: ${project.error.message}`);
  if (!project.data) throw new Error('Project not found');
  assertClientAccess(ctx, String(project.data.client_id));

  const [milestones, tasks, files, reports] = await Promise.all([
    withTimeout(db().from('milestones').select(F.milestone).eq('project_id', id)
      .is('deleted_at', null).order('milestone_order', { ascending: true }).limit(50)),
    withTimeout(db().from('tasks').select(F.task).eq('project_id', id)
      .is('deleted_at', null).order('updated_at', { ascending: false }).limit(100)),
    withTimeout(db().from('files').select(F.fileLite).eq('project_id', id)
      .order('created_at', { ascending: false }).limit(30)),
    withTimeout(db().from('reports').select(F.reportLite).eq('project_id', id)
      .order('created_at', { ascending: false }).limit(10)),
  ]);
  for (const r of [milestones, tasks, files, reports]) {
    if (r.error) throw new Error(`get_project: ${r.error.message}`);
  }

  return {
    project: project.data,
    milestones: milestones.data ?? [],
    tasks: tasks.data ?? [],
    files: files.data ?? [],
    reports: reports.data ?? [],
  };
}

// ─── list_tasks ──────────────────────────────────────────────
export async function listTasks(opts: {
  project_id?: string; client_id?: string; status?: string; assigned_to?: string;
  delivery_type?: string; workstream?: string;
  only_open?: boolean; include_archived_projects?: boolean; limit?: number; offset?: number;
}, ctx: AuthContext) {
  const limit = clampLimit(opts.limit);
  const offset = clampOffset(opts.offset);

  let scopedClientId: string | null = null;

  if (opts.client_id && !isUuid(opts.client_id)) throw new Error('client_id must be a UUID');
  if (opts.project_id && !isUuid(opts.project_id)) throw new Error('project_id must be a UUID');

  if (opts.project_id) {
    let projectQuery = db().from('projects').select('id, client_id, deleted_at').eq('id', opts.project_id);
    if (!opts.include_archived_projects) projectQuery = projectQuery.is('deleted_at', null);
    const project = await withTimeout(
      projectQuery.maybeSingle(),
    );
    if (project.error) throw new Error(`projects: ${project.error.message}`);
    if (!project.data) throw new Error('project_id not found or unavailable');
    scopedClientId = String(project.data.client_id);
    assertClientAccess(ctx, scopedClientId);
    if (opts.client_id && opts.client_id !== scopedClientId) {
      throw new Error('project_id does not belong to client_id');
    }
  } else if (opts.client_id) {
    assertClientAccess(ctx, opts.client_id);
    scopedClientId = opts.client_id;
  } else if (!ctx.dataScope.unrestricted) {
    if (ctx.dataScope.clientIds.length === 0) {
      return { items: [], ...pageMeta(0, limit, offset) };
    }
  }

  // Join the parent project in the paginated query. This keeps client scope,
  // exact count and page boundaries in PostgREST instead of first collecting
  // project IDs through a separate request that could hit a row ceiling.
  let qb = db().from('tasks')
    .select(`${F.task}, projects!inner(client_id, deleted_at)`, { count: 'exact' })
    .is('deleted_at', null);
  if (!opts.include_archived_projects) qb = qb.is('projects.deleted_at', null);
  if (opts.project_id) qb = qb.eq('project_id', opts.project_id);
  if (opts.client_id) qb = qb.eq('projects.client_id', opts.client_id);
  else if (!ctx.dataScope.unrestricted) {
    qb = qb.in('projects.client_id', ctx.dataScope.clientIds);
  }
  if (opts.status) qb = qb.eq('status', opts.status);
  if (opts.delivery_type) qb = qb.eq('delivery_type', opts.delivery_type);
  if (opts.workstream) qb = qb.eq('workstream', opts.workstream);
  if (opts.assigned_to) {
    if (!isUuid(opts.assigned_to)) throw new Error('assigned_to must be a UUID');
    qb = qb.eq('assigned_to', opts.assigned_to);
  }
  if (opts.only_open) qb = qb.not('status', 'in', '("done","archived","cancelled")');

  const { data, error, count } = await withTimeout(
    qb.order('updated_at', { ascending: false }).range(offset, offset + limit - 1),
  );
  if (error) throw new Error(`tasks: ${error.message}`);

  return {
    items: (data ?? []).map((row: any) => {
      const { projects, ...task } = row;
      const project = Array.isArray(projects) ? projects[0] : projects;
      return { ...task, client_id: project?.client_id ?? scopedClientId, project_archived: Boolean(project?.deleted_at) };
    }),
    ...pageMeta(count, limit, offset),
  };
}

// ─── list_editorial_calendar ─────────────────────────────────
// The calendar builds one deterministic page from active editorial posts plus
// publishable tasks that do not yet have an active post. The post is canonical
// when both exist. Accounts and media are attached only after pagination and
// never expose credentials, storage paths, signed URLs or internal notes.
export const PUBLISHABLE_DELIVERY_TYPES = [
  'design', 'static', 'carousel', 'reel', 'story',
  'video', 'short', 'article', 'google_post',
] as const;

const EDITORIAL_TASK_STATUSES = ['backlog', 'todo', 'doing', 'review', 'approved', 'blocked'] as const;

function carouselOrderFromName(value: string | null | undefined): number | null {
  if (!value) return null;
  const fraction = value.match(/\((\d+)\s*\/\s*\d+\)/);
  if (fraction) return Number(fraction[1]);
  const labelled = value.match(/(?:card|slide|p[aá]gina|page)[\s._-]*(\d+)/i);
  if (labelled) return Number(labelled[1]);
  const leading = value.match(/^(\d+)(?=[\s._-])/);
  return leading ? Number(leading[1]) : null;
}

function isRealCalendarDate(value: string): boolean {
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function safeMediaGroup(rootId: string | null, files: any[]) {
  if (!rootId) return null;
  const root = files.find(file => file.id === rootId);
  if (!root) return null;
  const children = files
    .filter(file => file.parent_file_id === rootId && !file.archived_at)
    .sort((left, right) => {
      const a = carouselOrderFromName(left.file_name);
      const b = carouselOrderFromName(right.file_name);
      if (a !== null && b !== null && a !== b) return a - b;
      if (a !== null && b === null) return -1;
      if (a === null && b !== null) return 1;
      return String(left.created_at ?? '').localeCompare(String(right.created_at ?? ''))
        || String(left.id).localeCompare(String(right.id));
    });

  const safe = (file: any, position: number) => ({
    id: file.id,
    position,
    parent_file_id: file.parent_file_id,
    file_name: file.file_name,
    file_type: file.file_type,
    mime_type: file.mime_type,
    extension: file.extension,
    size_bytes: file.size_bytes,
    caption: file.caption,
    carousel_text: file.carousel_text,
    description: file.description,
    agency_approval_status: file.agency_approval_status,
    approval_status: file.approval_status,
    visibility: file.visibility,
    status: file.status,
    version: file.version,
    created_at: file.created_at,
  });

  return {
    root_file_id: rootId,
    count: 1 + children.length,
    files: [safe(root, 1), ...children.map((file, index) => safe(file, index + 2))],
  };
}

// MCP 2.51 (02/12/2026): client approval of the post root file, as stored in
// files.approval_status. Used by the optional `approval_status` filter and by
// the compact view; legacy calls never load or return it.
export const ROOT_APPROVAL_STATUSES = ['pending', 'approved', 'rejected'] as const;
export type RootApprovalStatus = typeof ROOT_APPROVAL_STATUSES[number];

/**
 * Approval status of a post root file. A missing, archived or non-root file
 * has no status (null): it is never reported as pending. Values outside the
 * client approval flow ('none') are also null.
 */
export function rootFileApprovalStatus(
  file: { parent_file_id?: unknown; archived_at?: unknown; approval_status?: unknown } | null | undefined,
): RootApprovalStatus | null {
  if (!file || file.archived_at || file.parent_file_id) return null;
  const raw = String(file.approval_status ?? '');
  return (ROOT_APPROVAL_STATUSES as readonly string[]).includes(raw) ? raw as RootApprovalStatus : null;
}

export type CompactPublication = {
  id: string;
  status: string;
  scheduled_at: string | null;
  published_at: string | null;
};

/** The compact publication shape shared by the editorial reads: id, status and dates only. */
export function compactPublication(publication: {
  id: unknown; status: unknown; scheduled_at?: unknown; published_at?: unknown;
}): CompactPublication {
  return {
    id: String(publication.id),
    status: String(publication.status),
    scheduled_at: publication.scheduled_at ? String(publication.scheduled_at) : null,
    published_at: publication.published_at ? String(publication.published_at) : null,
  };
}

export async function listEditorialCalendar(opts: {
  client_id: string;
  project_id?: string;
  date_from?: string;
  date_to?: string;
  format?: typeof PUBLISHABLE_DELIVERY_TYPES[number];
  // Deprecated compatibility alias. `format` is the canonical MCP input.
  delivery_type?: typeof PUBLISHABLE_DELIVERY_TYPES[number];
  status?: typeof EDITORIAL_TASK_STATUSES[number];
  production_status?: 'draft' | 'production' | 'ready';
  publication_status?: 'planned' | 'scheduled' | 'published' | 'failed' | 'cancelled';
  include_unscheduled?: boolean;
  // MCP 2.51: optional. Absent = the legacy response, unchanged.
  approval_status?: RootApprovalStatus;
  detalhe?: 'enxuto' | 'completo';
  limit?: number;
  offset?: number;
}, ctx: AuthContext) {
  if (!isUuid(opts.client_id)) throw new Error('client_id must be a UUID');
  assertClientAccess(ctx, opts.client_id);
  if (opts.project_id && !isUuid(opts.project_id)) throw new Error('project_id must be a UUID');
  if (opts.date_from && !isRealCalendarDate(opts.date_from)) {
    throw new Error('date_from must be a real calendar date');
  }
  if (opts.date_to && !isRealCalendarDate(opts.date_to)) {
    throw new Error('date_to must be a real calendar date');
  }
  if (opts.date_from && opts.date_to && opts.date_to < opts.date_from) {
    throw new Error('date_to must be on or after date_from');
  }
  if (opts.format && opts.delivery_type && opts.format !== opts.delivery_type) {
    throw new Error('format and delivery_type cannot conflict');
  }

  const requestedFormat = opts.format ?? opts.delivery_type ?? null;
  // MCP 2.51: both are opt-in. When neither is sent, no extra query runs and
  // no extra key is returned, so existing callers see the same response.
  const approvalFilter = opts.approval_status ?? null;
  const compact = opts.detalhe === 'enxuto';
  const optInFilters = approvalFilter || opts.detalhe
    ? { approval_status: approvalFilter, detalhe: compact ? 'enxuto' : 'completo' }
    : {};
  const hasPeriodFilter = Boolean(opts.date_from || opts.date_to);
  const includeUnscheduled = opts.include_unscheduled ?? !hasPeriodFilter;
  const periodStart = opts.date_from ? `${opts.date_from}T00:00:00-03:00` : null;
  const periodEnd = opts.date_to ? `${opts.date_to}T23:59:59.999-03:00` : null;
  const fromTime = periodStart ? Date.parse(periodStart) : Number.NEGATIVE_INFINITY;
  const toTime = periodEnd ? Date.parse(periodEnd) : Number.POSITIVE_INFINITY;
  const inPeriod = (scheduledAt: string | null) => {
    if (!scheduledAt) return false;
    const value = Date.parse(scheduledAt);
    return Number.isFinite(value) && value >= fromTime && value <= toTime;
  };

  const limit = clampLimit(opts.limit);
  const offset = clampOffset(opts.offset);
  const FETCH_PAGE = 500;
  const MAX_CANDIDATES = 10_000;
  const collect = async (
    label: string,
    fetchPage: (from: number, to: number) => PromiseLike<any>,
  ): Promise<any[]> => {
    const rows: any[] = [];
    for (let from = 0; ; from += FETCH_PAGE) {
      const response = await withTimeout(fetchPage(from, from + FETCH_PAGE - 1));
      if (response.error) throw new Error(`${label}: ${response.error.message}`);
      const page = response.data ?? [];
      rows.push(...page);
      if (rows.length > MAX_CANDIDATES) {
        throw new Error(`${label} exceeds ${MAX_CANDIDATES} candidates; filter by project or period`);
      }
      if (page.length < FETCH_PAGE) break;
    }
    return rows;
  };
  const collectInChunks = async (
    label: string,
    values: string[],
    fetchChunk: (chunk: string[], from: number, to: number) => PromiseLike<any>,
  ): Promise<any[]> => {
    const rows: any[] = [];
    for (let index = 0; index < values.length; index += 100) {
      const chunk = values.slice(index, index + 100);
      rows.push(...await collect(label, (from, to) => fetchChunk(chunk, from, to)));
      if (rows.length > MAX_CANDIDATES) {
        throw new Error(`${label} exceeds ${MAX_CANDIDATES} rows; use a smaller page`);
      }
    }
    return rows;
  };

  const projectRows = await collect('projects', (from, to) => {
    let query = db().from('projects').select('id, client_id, name, status')
      .eq('client_id', opts.client_id).is('deleted_at', null);
    if (opts.project_id) query = query.eq('id', opts.project_id);
    return query.order('id', { ascending: true }).range(from, to);
  });
  if (opts.project_id && projectRows.length === 0) {
    throw new Error('project_id does not belong to client_id or is unavailable');
  }
  const projectIds = projectRows.map(project => String(project.id));
  if (projectIds.length === 0) {
    return {
      items: [],
      ...pageMeta(0, limit, offset),
      filters: {
        client_id: opts.client_id,
        project_id: opts.project_id ?? null,
        date_from: opts.date_from ?? null,
        date_to: opts.date_to ?? null,
        format: requestedFormat,
        status: opts.status ?? null,
        production_status: opts.production_status ?? null,
        publication_status: opts.publication_status ?? null,
        include_unscheduled: includeUnscheduled,
        ...optInFilters,
      },
    };
  }

  const tasks = await collect('editorial tasks', (from, to) => {
    let query = db().from('tasks').select(F.task)
      .in('project_id', projectIds)
      .in('delivery_type', [...PUBLISHABLE_DELIVERY_TYPES])
      .or('source.is.null,and(source.not.ilike.client_request,source.not.ilike.client_request:*)')
      .not('status', 'in', '("done","archived","cancelled")')
      .is('deleted_at', null);
    if (requestedFormat === 'design' || requestedFormat === 'static') {
      query = query.in('delivery_type', ['design', 'static']);
    } else if (requestedFormat) {
      query = query.eq('delivery_type', requestedFormat);
    }
    if (opts.status) query = query.eq('status', opts.status);
    if (opts.date_from) query = query.gte('due_date', opts.date_from);
    if (opts.date_to) query = query.lte('due_date', opts.date_to);
    return query.order('due_date', { ascending: true, nullsFirst: false })
      .order('id', { ascending: true }).range(from, to);
  });

  // All active posts are loaded for this one client/project scope so linked
  // tasks can be de-duplicated before pagination. This mirrors the UI rule:
  // an active editorial post is canonical and its task is nested, not counted
  // as a second calendar item.
  const rawActivePosts = await collect('editorial posts', (from, to) => {
    let query = db().from('editorial_posts')
      .select('id, client_id, project_id, primary_file_id, title, content_type, objective, default_caption, production_status, version, archived_at, created_at, updated_at, publication_counts:editorial_publications(count)')
      .eq('client_id', opts.client_id)
      .is('archived_at', null)
      .in('content_type', ['static', 'carousel', 'reel', 'story', 'video', 'short', 'article', 'google_post'])
      .in('production_status', ['draft', 'production', 'ready']);
    if (opts.project_id) query = query.eq('project_id', opts.project_id);
    return query.order('created_at', { ascending: false }).order('id', { ascending: true }).range(from, to);
  });
  const publicationCountByPost = new Map<string, number>();
  const allActivePosts = rawActivePosts.map((row: any) => {
    const { publication_counts: counts, ...post } = row;
    const countRow = Array.isArray(counts) ? counts[0] : counts;
    publicationCountByPost.set(String(post.id), Number(countRow?.count ?? 0));
    return post;
  });
  const allPostIds = allActivePosts.map(post => String(post.id));

  const publications = await collectInChunks(
    'editorial publications',
    allPostIds,
    (postIds, from, to) => {
    let query = db().from('editorial_publications')
      .select('id, post_id, client_id, project_id, external_account_id, file_id, platform, caption, first_comment, alt_text, scheduled_at, scheduled_timezone, status, published_at, permalink, version, delivery_mode, created_at, updated_at')
      .eq('client_id', opts.client_id)
      .in('post_id', postIds);
    if (opts.project_id) query = query.eq('project_id', opts.project_id);
    if (opts.publication_status) query = query.eq('status', opts.publication_status);
    if (hasPeriodFilter) {
      if (includeUnscheduled) {
        const filters = ['scheduled_at.is.null'];
        const periodParts: string[] = [];
        if (periodStart) periodParts.push(`scheduled_at.gte.${periodStart}`);
        if (periodEnd) periodParts.push(`scheduled_at.lte.${periodEnd}`);
        if (periodParts.length > 0) filters.push(`and(${periodParts.join(',')})`);
        query = query.or(filters.join(','));
      } else {
        if (periodStart) query = query.gte('scheduled_at', periodStart);
        if (periodEnd) query = query.lte('scheduled_at', periodEnd);
      }
    }
    return query.order('scheduled_at', { ascending: true, nullsFirst: false })
      .order('id', { ascending: true }).range(from, to);
    },
  );

  const linkRows: any[] = [];
  for (let index = 0; index < allPostIds.length; index += 200) {
    const ids = allPostIds.slice(index, index + 200);
    const links = await withTimeout(
      db().from('editorial_post_internal').select('task_id, post_id').in('post_id', ids),
    );
    if (links.error) throw new Error(`editorial links: ${links.error.message}`);
    linkRows.push(...(links.data ?? []));
  }

  const publicationsByPost = new Map<string, any[]>();
  for (const publication of publications) {
    const key = String(publication.post_id);
    const current = publicationsByPost.get(key) ?? [];
    current.push(publication);
    publicationsByPost.set(key, current);
  }
  const taskIdByPost = new Map<string, string>();
  const linkedTaskIds = new Set<string>();
  for (const link of linkRows) {
    if (!link.task_id) continue;
    taskIdByPost.set(String(link.post_id), String(link.task_id));
    linkedTaskIds.add(String(link.task_id));
  }

  const contentType = requestedFormat === 'design'
    ? 'static'
    : requestedFormat ?? null;
  const postCandidates = allActivePosts.filter((post: any) => {
    if (contentType && post.content_type !== contentType) return false;
    if (opts.production_status && post.production_status !== opts.production_status) return false;
    const allPublications = publicationsByPost.get(String(post.id)) ?? [];
    const statusPublications = opts.publication_status
      ? allPublications.filter(publication => publication.status === opts.publication_status)
      : allPublications;
    if (opts.publication_status && statusPublications.length === 0) return false;
    if (!hasPeriodFilter) return true;
    // With a period, scheduled plans must match publications.scheduled_at.
    // Unscheduled backlog only enters when include_unscheduled=true.
    return statusPublications.some(publication => inPeriod(publication.scheduled_at))
      || (
        includeUnscheduled
        && (
          publicationCountByPost.get(String(post.id)) === 0
          || statusPublications.some(publication => !publication.scheduled_at)
        )
      );
  });

  // Root-file approval (files.approval_status of post.primary_file_id). Only
  // the root rows are read, never the carousel slides. With the filter it is
  // resolved for every candidate BEFORE pagination, so total/has_more describe
  // the filtered calendar; in the compact view without the filter, only the
  // files of the returned page are read.
  const rootApprovalByFile = new Map<string, RootApprovalStatus | null>();
  const loadRootApprovals = async (fileIds: string[]) => {
    const pending = [...new Set(fileIds)].filter(id => !rootApprovalByFile.has(id));
    if (pending.length === 0) return;
    const rows = await collectInChunks(
      'editorial root approvals',
      pending,
      (chunk, from, to) => db().from('files')
        .select('id, parent_file_id, approval_status, archived_at')
        .in('id', chunk).eq('client_id', opts.client_id)
        .order('id', { ascending: true }).range(from, to),
    );
    const rowById = new Map(rows.map((row: any) => [String(row.id), row]));
    for (const id of pending) rootApprovalByFile.set(id, rootFileApprovalStatus(rowById.get(id)));
  };
  const rootApprovalOf = (post: any): RootApprovalStatus | null => (
    post.primary_file_id ? rootApprovalByFile.get(String(post.primary_file_id)) ?? null : null
  );
  const rootFileIdsOf = (posts: any[]) => posts.map(post => post.primary_file_id).filter(Boolean).map(String);

  let approvedCandidates = postCandidates;
  if (approvalFilter) {
    await loadRootApprovals(rootFileIdsOf(postCandidates));
    // A post without a root file, or whose root is archived or missing, has
    // no approval status and therefore matches no filter value.
    approvedCandidates = postCandidates.filter((post: any) => rootApprovalOf(post) === approvalFilter);
  }

  const candidates = [
    ...approvedCandidates.map((post: any) => {
      const postPublications = publicationsByPost.get(String(post.id)) ?? [];
      const matchingSchedule = postPublications
        .filter(publication => (!opts.publication_status || publication.status === opts.publication_status))
        .filter(publication => !hasPeriodFilter || inPeriod(publication.scheduled_at))
        .map(publication => publication.scheduled_at)
        .filter(Boolean)
        .sort()[0] ?? null;
      return {
        key: `post:${post.id}`,
        kind: 'editorial_post' as const,
        calendar_date: matchingSchedule,
        updated_at: post.updated_at,
        post,
      };
    }),
    // A task without a post has no root file: any approval filter drops it.
    ...(!opts.publication_status && !opts.production_status && !approvalFilter ? tasks : [])
      .filter((task: any) => !linkedTaskIds.has(String(task.id)))
      .map((task: any) => ({
        key: `task:${task.id}`,
        kind: 'editorial_task' as const,
        calendar_date: task.due_date,
        updated_at: task.updated_at,
        task,
      })),
  ].sort((left, right) => {
    const leftDate = left.calendar_date
      ? Date.parse(left.calendar_date.length === 10 ? `${left.calendar_date}T12:00:00-03:00` : left.calendar_date)
      : Number.POSITIVE_INFINITY;
    const rightDate = right.calendar_date
      ? Date.parse(right.calendar_date.length === 10 ? `${right.calendar_date}T12:00:00-03:00` : right.calendar_date)
      : Number.POSITIVE_INFINITY;
    return leftDate - rightDate
      || String(right.updated_at ?? '').localeCompare(String(left.updated_at ?? ''))
      || left.key.localeCompare(right.key);
  });

  const pageCandidates = candidates.slice(offset, offset + limit);
  const approvalSemantics = 'files.approval_status of post.primary_file_id (pending, approved or rejected); null when the post has no root file or the root is archived, missing or outside the client approval flow. The filter runs before pagination and drops tasks without a post.';

  // Compact view (detalhe=enxuto): post id, title, root approval and the
  // publications with id, status and dates. It stops here on purpose: no
  // linked task, no social account and no media or carousel slide is read.
  if (compact) {
    await loadRootApprovals(rootFileIdsOf(
      pageCandidates.filter(item => item.kind === 'editorial_post').map((item: any) => item.post),
    ));
    const compactItems = pageCandidates.map((candidate: any) => {
      if (candidate.kind === 'editorial_task') {
        return {
          kind: 'editorial_task',
          calendar_date: candidate.calendar_date,
          post_id: null,
          task_id: candidate.task.id,
          title: candidate.task.title,
          approval_status: null,
          publications: [],
        };
      }
      const post = candidate.post;
      return {
        kind: 'editorial_post',
        calendar_date: candidate.calendar_date,
        post_id: post.id,
        title: post.title,
        approval_status: rootApprovalOf(post),
        publications: (publicationsByPost.get(String(post.id)) ?? [])
          .slice()
          .sort((a: any, b: any) => String(a.scheduled_at ?? '').localeCompare(String(b.scheduled_at ?? '')))
          .map(compactPublication),
      };
    });
    return {
      items: compactItems,
      ...pageMeta(candidates.length, limit, offset),
      filters: {
        client_id: opts.client_id,
        project_id: opts.project_id ?? null,
        date_from: opts.date_from ?? null,
        date_to: opts.date_to ?? null,
        format: requestedFormat,
        status: opts.status ?? null,
        production_status: opts.production_status ?? null,
        publication_status: opts.publication_status ?? null,
        include_unscheduled: includeUnscheduled,
        ...optInFilters,
      },
      semantics: {
        primary_source: 'active_editorial_posts_plus_unlinked_publishable_tasks',
        view: 'compact',
        date_fields: {
          editorial_task: 'tasks.due_date',
          editorial_post: 'editorial_publications.scheduled_at',
        },
        deduplication: 'active_editorial_post_wins_over_linked_task',
        unscheduled_posts_within_period_filter: includeUnscheduled
          ? 'included_with_calendar_date_null'
          : 'excluded',
        approval_status: approvalSemantics,
        excludes: ['client_request:*', 'non_publishable_delivery_types'],
        media: 'none',
        writes: 'none',
      },
    };
  }

  const pagePostIds = pageCandidates
    .filter(item => item.kind === 'editorial_post')
    .map(item => String((item as any).post.id));
  const pageTaskIds = [...new Set(pagePostIds.map(postId => taskIdByPost.get(postId)).filter(Boolean) as string[])];
  const linkedTasks = pageTaskIds.length > 0
    ? await withTimeout(
      db().from('tasks').select(F.task)
        .in('id', pageTaskIds)
        .in('project_id', projectIds)
        .is('deleted_at', null),
    )
    : { data: [], error: null };
  if (linkedTasks.error) throw new Error(`editorial linked tasks: ${linkedTasks.error.message}`);
  const taskById = new Map((linkedTasks.data ?? []).map((task: any) => [String(task.id), task]));

  const pagePublications = publications.filter(publication => pagePostIds.includes(String(publication.post_id)));
  const accountIds = [...new Set(pagePublications.map((publication: any) => String(publication.external_account_id)))];
  const accountRows = await collectInChunks(
    'external accounts',
    accountIds,
    (chunk, from, to) => db().from('external_accounts')
        .select('id, client_id, display_name, handle, platform, status, created_at, updated_at')
        .in('id', chunk).eq('client_id', opts.client_id)
        .order('id', { ascending: true }).range(from, to),
  );

  const rootFileIds = [...new Set([
    ...pageCandidates.filter(item => item.kind === 'editorial_post').map((item: any) => item.post.primary_file_id),
    ...pagePublications.map((publication: any) => publication.file_id),
  ].filter(Boolean).map(String))];
  const safeFileFields = 'id, parent_file_id, client_id, project_id, file_name, file_type, mime_type, extension, size_bytes, caption, carousel_text, description, created_at, agency_approval_status, approval_status, visibility, status, archived_at, version';
  const rootRows = await collectInChunks(
    'editorial media',
    rootFileIds,
    (chunk, from, to) => {
      let query = db().from('files')
        .select(safeFileFields)
        .in('id', chunk).eq('client_id', opts.client_id).is('archived_at', null);
      if (opts.project_id) query = query.eq('project_id', opts.project_id);
      return query.order('id', { ascending: true }).range(from, to);
    },
  );
  const childRows = await collectInChunks(
    'editorial carousel media',
    rootFileIds,
    (chunk, from, to) => {
      let query = db().from('files')
        .select(safeFileFields)
        .in('parent_file_id', chunk).eq('client_id', opts.client_id)
        .is('archived_at', null);
      if (opts.project_id) query = query.eq('project_id', opts.project_id);
      return query.order('created_at', { ascending: true })
        .order('id', { ascending: true }).range(from, to);
    },
  );

  const projectsById = new Map(projectRows.map((project: any) => [String(project.id), project]));
  const accountsById = new Map(accountRows.map((account: any) => [String(account.id), account]));
  const files = [...rootRows, ...childRows];
  const items = pageCandidates.map((candidate: any) => {
    if (candidate.kind === 'editorial_task') {
      return {
        kind: 'editorial_task',
        calendar_date: candidate.calendar_date,
        client_id: opts.client_id,
        project: projectsById.get(String(candidate.task.project_id)) ?? null,
        task: { ...candidate.task, client_id: opts.client_id },
        post: null,
      };
    }

    const post = candidate.post;
    const linkedTaskId = taskIdByPost.get(String(post.id)) ?? null;
    const taskId = linkedTaskId && taskById.has(linkedTaskId) ? linkedTaskId : null;
    const allPostPublications = publicationsByPost.get(String(post.id)) ?? [];
    return {
      kind: 'editorial_post',
      calendar_date: candidate.calendar_date,
      period_match: candidate.calendar_date ? 'scheduled' : 'unscheduled',
      client_id: opts.client_id,
      project: projectsById.get(String(post.project_id)) ?? null,
      task_id: taskId,
      task: taskId && taskById.has(taskId)
        ? { ...taskById.get(taskId), client_id: opts.client_id }
        : null,
      // Only present when the caller filtered by it (legacy items are unchanged).
      ...(approvalFilter ? { approval_status: rootApprovalOf(post) } : {}),
      post: {
        ...post,
        media: safeMediaGroup(post.primary_file_id, files),
        publications: allPostPublications
          .sort((a: any, b: any) => String(a.scheduled_at ?? '').localeCompare(String(b.scheduled_at ?? '')))
          .map((publication: any) => ({
            ...publication,
            in_requested_period: hasPeriodFilter ? inPeriod(publication.scheduled_at) : true,
            account: accountsById.get(String(publication.external_account_id)) ?? null,
            media: safeMediaGroup(publication.file_id, files),
          })),
      },
    };
  });

  return {
    items,
    ...pageMeta(candidates.length, limit, offset),
    filters: {
      client_id: opts.client_id,
      project_id: opts.project_id ?? null,
      date_from: opts.date_from ?? null,
      date_to: opts.date_to ?? null,
      format: requestedFormat,
      status: opts.status ?? null,
      production_status: opts.production_status ?? null,
      publication_status: opts.publication_status ?? null,
      include_unscheduled: includeUnscheduled,
      ...optInFilters,
    },
    semantics: {
      primary_source: 'active_editorial_posts_plus_unlinked_publishable_tasks',
      date_fields: {
        editorial_task: 'tasks.due_date',
        editorial_post: 'editorial_publications.scheduled_at',
      },
      deduplication: 'active_editorial_post_wins_over_linked_task',
      unscheduled_posts_within_period_filter: includeUnscheduled
        ? 'included_with_calendar_date_null'
        : 'excluded',
      ...(approvalFilter ? { approval_status: approvalSemantics } : {}),
      excludes: ['client_request:*', 'non_publishable_delivery_types'],
      media: 'safe_metadata_only',
      writes: 'none',
    },
  };
}

// ─── list_reports / get_report ───────────────────────────────
export async function listReports(opts: {
  client_id?: string; project_id?: string; limit?: number; offset?: number;
}) {
  const limit = clampLimit(opts.limit);
  const offset = clampOffset(opts.offset);
  let qb = db().from('reports').select(F.reportLite, { count: 'exact' });
  if (opts.client_id) {
    if (!isUuid(opts.client_id)) throw new Error('client_id must be a UUID');
    qb = qb.eq('client_id', opts.client_id);
  }
  if (opts.project_id) {
    if (!isUuid(opts.project_id)) throw new Error('project_id must be a UUID');
    qb = qb.eq('project_id', opts.project_id);
  }
  const { data, error, count } = await withTimeout(
    qb.order('created_at', { ascending: false }).range(offset, offset + limit - 1),
  );
  if (error) throw new Error(`reports: ${error.message}`);
  return { items: data ?? [], ...pageMeta(count, limit, offset) };
}

export async function getReport(opts: { report_id: string }) {
  if (!isUuid(opts.report_id)) throw new Error('report_id must be a UUID');
  const { data, error } = await withTimeout(
    db().from('reports').select(F.report).eq('id', opts.report_id).maybeSingle(),
  );
  if (error) throw new Error(`reports: ${error.message}`);
  if (!data) throw new Error('Report not found');
  return { report: data };
}

// ─── list_briefings / get_briefing ───────────────────────────
export async function listBriefings(opts: {
  client_id?: string; project_id?: string; submitted?: boolean;
  limit?: number; offset?: number;
}) {
  const limit = clampLimit(opts.limit);
  const offset = clampOffset(opts.offset);
  let qb = db().from('briefings').select(F.briefingLite, { count: 'exact' });
  if (opts.client_id) {
    if (!isUuid(opts.client_id)) throw new Error('client_id must be a UUID');
    qb = qb.eq('client_id', opts.client_id);
  }
  if (opts.project_id) {
    if (!isUuid(opts.project_id)) throw new Error('project_id must be a UUID');
    qb = qb.eq('project_id', opts.project_id);
  }
  if (typeof opts.submitted === 'boolean') qb = qb.eq('submitted', opts.submitted);

  const { data, error, count } = await withTimeout(
    qb.order('created_at', { ascending: false }).range(offset, offset + limit - 1),
  );
  if (error) throw new Error(`briefings: ${error.message}`);
  return { items: data ?? [], ...pageMeta(count, limit, offset) };
}

export async function getBriefing(opts: { briefing_id: string }) {
  if (!isUuid(opts.briefing_id)) throw new Error('briefing_id must be a UUID');
  const { data, error } = await withTimeout(
    db().from('briefings').select(F.briefing).eq('id', opts.briefing_id).maybeSingle(),
  );
  if (error) throw new Error(`briefings: ${error.message}`);
  if (!data) throw new Error('Briefing not found');
  return { briefing: data };
}

// ─── list_workspace_nodes / get_workspace_node ───────────────
export async function listWorkspaceNodes(opts: {
  parent_id?: string | null; client_id?: string; scope?: string; kind?: string;
  limit?: number; offset?: number;
}) {
  const limit = clampLimit(opts.limit);
  const offset = clampOffset(opts.offset);
  let qb = db().from('workspace_nodes').select(F.workspaceNode, { count: 'exact' });
  if (opts.parent_id === null) qb = qb.is('parent_id', null);
  else if (opts.parent_id) {
    if (!isUuid(opts.parent_id)) throw new Error('parent_id must be a UUID');
    qb = qb.eq('parent_id', opts.parent_id);
  }
  if (opts.client_id) {
    if (!isUuid(opts.client_id)) throw new Error('client_id must be a UUID');
    qb = qb.eq('client_id', opts.client_id);
  }
  if (opts.scope) qb = qb.eq('scope', opts.scope);
  if (opts.kind) qb = qb.eq('kind', opts.kind);

  const { data, error, count } = await withTimeout(
    qb.order('sort_index', { ascending: true, nullsFirst: false })
      .order('name', { ascending: true })
      .range(offset, offset + limit - 1),
  );
  if (error) throw new Error(`workspace_nodes: ${error.message}`);
  return { items: data ?? [], ...pageMeta(count, limit, offset) };
}

export async function getWorkspaceNode(opts: { node_id: string }) {
  if (!isUuid(opts.node_id)) throw new Error('node_id must be a UUID');
  const { data, error } = await withTimeout(
    db().from('workspace_nodes').select(F.workspaceNode).eq('id', opts.node_id).maybeSingle(),
  );
  if (error) throw new Error(`workspace_nodes: ${error.message}`);
  if (!data) throw new Error('Workspace node not found');
  return { node: data };
}

// ─── list_files / get_file ───────────────────────────────────
export async function listFiles(opts: {
  client_id?: string; project_id?: string; folder?: string; approval_status?: string;
  limit?: number; offset?: number;
}) {
  const limit = clampLimit(opts.limit);
  const offset = clampOffset(opts.offset);
  let qb = db().from('files').select(F.file, { count: 'exact' });
  if (opts.client_id) {
    if (!isUuid(opts.client_id)) throw new Error('client_id must be a UUID');
    qb = qb.eq('client_id', opts.client_id);
  }
  if (opts.project_id) {
    if (!isUuid(opts.project_id)) throw new Error('project_id must be a UUID');
    qb = qb.eq('project_id', opts.project_id);
  }
  if (opts.folder) qb = qb.eq('folder', opts.folder);
  if (opts.approval_status) qb = qb.eq('approval_status', opts.approval_status);
  const { data, error, count } = await withTimeout(
    qb.order('created_at', { ascending: false }).range(offset, offset + limit - 1),
  );
  if (error) throw new Error(`files: ${error.message}`);
  const items = (data ?? []).map(enrichFile);
  return { items, ...pageMeta(count, limit, offset) };
}

export async function getFile(opts: { file_id: string }) {
  if (!isUuid(opts.file_id)) throw new Error('file_id must be a UUID');
  const { data, error } = await withTimeout(
    db().from('files').select(F.file).eq('id', opts.file_id).maybeSingle(),
  );
  if (error) throw new Error(`files: ${error.message}`);
  if (!data) throw new Error('File not found');
  // Revisions are separate from carousel children.
  const { data: versions } = await withTimeout(
    db().from('files').select(F.file).eq('revision_of_file_id', opts.file_id)
      .order('created_at', { ascending: false }).limit(50),
  );
  return {
    file: enrichFile(data),
    versions: (versions ?? []).map(enrichFile),
  };
}

// ─── search ──────────────────────────────────────────────────
export async function search(opts: {
  query: string;
  entities?: EntityType[];
  limit_per_entity?: number;
}) {
  const q = esc(opts.query ?? '');
  if (!q) return { query: '', results: {} };
  const per = Math.min(clampLimit(opts.limit_per_entity, READ_LIMITS.searchMaxPerEntity),
    READ_LIMITS.searchMaxPerEntity);
  const wanted: EntityType[] = (opts.entities && opts.entities.length > 0)
    ? opts.entities.filter(e => ALLOWED_ENTITY_TYPES.includes(e))
    : [...ALLOWED_ENTITY_TYPES];

  const results: Record<string, unknown[]> = {};
  const jobs: Promise<void>[] = [];

  if (wanted.includes('client')) {
    jobs.push((async () => {
      const roles = await withTimeout(db().from('user_roles').select('user_id').eq('role', 'client'));
      const ids = (roles.data ?? []).map(r => r.user_id);
      if (ids.length === 0) { results.client = []; return; }
      const r = await withTimeout(
        db().from('profiles').select(F.clientPublic).in('id', ids).is('deleted_at', null)
          .or(`full_name.ilike.%${q}%,company_name.ilike.%${q}%,email.ilike.%${q}%`)
          .limit(per),
      );
      results.client = r.data ?? [];
    })());
  }
  if (wanted.includes('project')) {
    jobs.push((async () => {
      const r = await withTimeout(
        db().from('projects').select(F.project).is('deleted_at', null)
          .or(`name.ilike.%${q}%,description.ilike.%${q}%`).limit(per),
      );
      results.project = r.data ?? [];
    })());
  }
  if (wanted.includes('task')) {
    jobs.push((async () => {
      const r = await withTimeout(
        db().from('tasks').select(F.taskLite).is('deleted_at', null)
          .or(`title.ilike.%${q}%,description.ilike.%${q}%`).limit(per),
      );
      results.task = r.data ?? [];
    })());
  }
  if (wanted.includes('report')) {
    jobs.push((async () => {
      const r = await withTimeout(
        db().from('reports').select(F.reportLite)
          .or(`title.ilike.%${q}%,summary.ilike.%${q}%`).limit(per),
      );
      results.report = r.data ?? [];
    })());
  }
  if (wanted.includes('workspace_node')) {
    jobs.push((async () => {
      const r = await withTimeout(
        db().from('workspace_nodes').select(F.workspaceNode).ilike('name', `%${q}%`).limit(per),
      );
      results.workspace_node = r.data ?? [];
    })());
  }
  if (wanted.includes('file')) {
    jobs.push((async () => {
      const r = await withTimeout(
        db().from('files').select(F.fileLite)
          .or(`file_name.ilike.%${q}%,caption.ilike.%${q}%,description.ilike.%${q}%`).limit(per),
      );
      results.file = r.data ?? [];
    })());
  }
  if (wanted.includes('client_request')) {
    jobs.push((async () => {
      const r = await withTimeout(
        db().from('client_requests').select(F.request)
          .or(`title.ilike.%${q}%,description.ilike.%${q}%`).limit(per),
      );
      results.client_request = r.data ?? [];
    })());
  }
  if (wanted.includes('milestone')) {
    jobs.push((async () => {
      const r = await withTimeout(
        db().from('milestones').select(F.milestone).is('deleted_at', null)
          .or(`title.ilike.%${q}%,description.ilike.%${q}%`).limit(per),
      );
      results.milestone = r.data ?? [];
    })());
  }
  if (wanted.includes('briefing')) {
    // Briefings have no free-text title column — skip full-text; return recent submitted ones.
    jobs.push((async () => {
      const r = await withTimeout(
        db().from('briefings').select(F.briefingLite).order('created_at', { ascending: false }).limit(per),
      );
      results.briefing = r.data ?? [];
    })());
  }

  await Promise.all(jobs);
  return { query: opts.query, entities: wanted, limit_per_entity: per, results };
}

// ─── fetch ───────────────────────────────────────────────────
export async function fetchEntity(opts: { type: EntityType; id: string }) {
  if (!ALLOWED_ENTITY_TYPES.includes(opts.type)) {
    throw new Error(`Unsupported entity type: ${opts.type}`);
  }
  if (!isUuid(opts.id)) throw new Error('id must be a UUID');
  switch (opts.type) {
    case 'client': {
      const role = await withTimeout(
        db().from('user_roles').select('role').eq('user_id', opts.id).eq('role', 'client').maybeSingle(),
      );
      if (role.error) throw new Error(`user_roles: ${role.error.message}`);
      if (!role.data) throw new Error('Not a client');
      const { data, error } = await withTimeout(
        db().from('profiles').select(F.client).eq('id', opts.id).is('deleted_at', null).maybeSingle(),
      );
      if (error) throw new Error(`profiles: ${error.message}`);
      if (!data) throw new Error('Client not found');
      return { type: 'client', entity: data };
    }
    case 'project': {
      const { data, error } = await withTimeout(
        db().from('projects').select(F.project).eq('id', opts.id).is('deleted_at', null).maybeSingle(),
      );
      if (error) throw new Error(error.message);
      if (!data) throw new Error('Project not found');
      return { type: 'project', entity: data };
    }
    case 'task': {
      const { data, error } = await withTimeout(
        db().from('tasks').select(F.task).eq('id', opts.id).is('deleted_at', null).maybeSingle(),
      );
      if (error) throw new Error(error.message);
      if (!data) throw new Error('Task not found');
      return { type: 'task', entity: data };
    }
    case 'briefing': return { type: 'briefing', entity: (await getBriefing({ briefing_id: opts.id })).briefing };
    case 'report': return { type: 'report', entity: (await getReport({ report_id: opts.id })).report };
    case 'workspace_node': return { type: 'workspace_node', entity: (await getWorkspaceNode({ node_id: opts.id })).node };
    case 'file': {
      const { data, error } = await withTimeout(
        db().from('files').select(F.file).eq('id', opts.id).maybeSingle(),
      );
      if (error) throw new Error(error.message);
      if (!data) throw new Error('File not found');
      return { type: 'file', entity: data };
    }
    case 'client_request': {
      const { data, error } = await withTimeout(
        db().from('client_requests').select(F.request).eq('id', opts.id).maybeSingle(),
      );
      if (error) throw new Error(error.message);
      if (!data) throw new Error('Client request not found');
      return { type: 'client_request', entity: data };
    }
    case 'milestone': {
      const { data, error } = await withTimeout(
        db().from('milestones').select(F.milestone).eq('id', opts.id).is('deleted_at', null).maybeSingle(),
      );
      if (error) throw new Error(error.message);
      if (!data) throw new Error('Milestone not found');
      return { type: 'milestone', entity: data };
    }
  }
}

// ─── Ciclo semanal de operação ────────────────────────────────
/**
 * O bastidor por cliente: quais etapas do ciclo semanal foram concluídas em
 * cada semana, quando e por quem. É o que diferencia "a rotina rodou" de "a
 * gente acha que rodou", e o que dá continuidade real ao contexto de um
 * cliente entre uma conversa e outra.
 */
export async function listWeeklyCycle(opts: {
  client_id?: string;
  area?: 'social' | 'trafego';
  week_start?: string;
  weeks?: number;
}) {
  const semanas = Math.min(Math.max(opts.weeks ?? 1, 1), 12);

  // A tabela guarda a segunda-feira da semana; o cálculo acompanha em UTC.
  const base = opts.week_start
    ? new Date(`${opts.week_start}T00:00:00Z`)
    : (() => {
        const hoje = new Date();
        const d = new Date(Date.UTC(hoje.getUTCFullYear(), hoje.getUTCMonth(), hoje.getUTCDate()));
        d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
        return d;
      })();
  if (Number.isNaN(base.getTime())) throw new Error('week_start must be YYYY-MM-DD');
  const desde = new Date(base);
  desde.setUTCDate(desde.getUTCDate() - (semanas - 1) * 7);

  let qb = db()
    .from('weekly_cycle_progress')
    .select('client_id, area, week_start, step, done_at, done_by')
    .gte('week_start', desde.toISOString().slice(0, 10))
    .lte('week_start', base.toISOString().slice(0, 10))
    .order('week_start', { ascending: false })
    .order('step', { ascending: true })
    .limit(READ_LIMITS.maxPageSize);

  if (opts.client_id) {
    if (!isUuid(opts.client_id)) throw new Error('client_id must be a UUID');
    qb = qb.eq('client_id', opts.client_id);
  }
  if (opts.area) qb = qb.eq('area', opts.area);

  const { data, error } = await qb;
  if (error) throw new Error(error.message);

  // Agrupado por cliente, frente e semana: é como a informação é lida.
  const CICLO_TOTAL = 6;
  const grupos = new Map<string, {
    client_id: string; area: string; week_start: string;
    steps: number[]; last_done_at: string | null;
  }>();
  for (const row of data || []) {
    const chave = `${row.client_id}:${row.area}:${row.week_start}`;
    if (!grupos.has(chave)) {
      grupos.set(chave, {
        client_id: row.client_id, area: row.area, week_start: row.week_start,
        steps: [], last_done_at: null,
      });
    }
    const grupo = grupos.get(chave)!;
    grupo.steps.push(row.step);
    if (!grupo.last_done_at || String(row.done_at) > grupo.last_done_at) {
      grupo.last_done_at = row.done_at;
    }
  }

  // Trabalhos avulsos da semana: gravação na loja, reunião de alinhamento, o
  // ajuste que o cliente pediu no meio da semana. Sem eles, o agente lia a
  // semana só pelas 6 etapas fixas e concluía que houve menos trabalho do que
  // realmente houve — e é justamente o avulso que costuma explicar o resultado.
  const semanasLidas = [...new Set([...grupos.values()].map((g) => g.week_start))];
  const avulsosPorChave = new Map<string, Array<{ text: string; done: boolean }>>();
  if (semanasLidas.length > 0) {
    let avulsosQb = db()
      .from('project_memory')
      .select('client_id, title, metadata')
      .eq('kind', 'avulso')
      .in('metadata->>week_start', semanasLidas)
      .limit(READ_LIMITS.maxPageSize);
    if (opts.client_id) avulsosQb = avulsosQb.eq('client_id', opts.client_id);
    const { data: avulsos } = await avulsosQb;
    for (const linha of avulsos || []) {
      const meta = (linha as Record<string, unknown>).metadata as Record<string, unknown> | null;
      const chave = `${(linha as Record<string, unknown>).client_id}:${meta?.area}:${meta?.week_start}`;
      const lista = avulsosPorChave.get(chave) || [];
      lista.push({
        text: String((linha as Record<string, unknown>).title || ''),
        done: meta?.done === true,
      });
      avulsosPorChave.set(chave, lista);
    }
  }

  const items = [...grupos.values()].map((grupo) => {
    const doCiclo = grupo.steps.filter((step) => step <= CICLO_TOTAL);
    const avulsos = avulsosPorChave.get(
      `${grupo.client_id}:${grupo.area}:${grupo.week_start}`,
    ) || [];
    return {
      client_id: grupo.client_id,
      area: grupo.area,
      week_start: grupo.week_start,
      done_count: doCiclo.length,
      total: CICLO_TOTAL,
      closed: doCiclo.length >= CICLO_TOTAL,
      onboarding_steps: grupo.steps.filter((step) => step > CICLO_TOTAL),
      last_done_at: grupo.last_done_at,
      extras: avulsos,
      extras_done: avulsos.filter((item) => item.done).length,
    };
  });

  return { count: items.length, items };
}

// ─── Dossiê do cliente (tudo em uma chamada) ──────────────────
/**
 * O retrato completo de um cliente, pronto para virar contexto de IA.
 *
 * Antes, montar esse retrato exigia dez chamadas seguidas do agente externo,
 * cada uma com ida e volta de rede, e ele ainda precisava saber quais
 * perguntas fazer. Aqui o servidor faz o trabalho pesado uma vez: junta o
 * cadastro, as frentes, o bastidor do ciclo, o que está travado, o que já foi
 * prometido e a história registrada.
 *
 * Fatos, nunca interpretação: o que não existe volta como null ou lista
 * vazia, e quem lê decide o que fazer com isso. Ausência de registro aqui não
 * significa ausência de trabalho no mundo real.
 */
export async function getClientDossier(opts: { client_id: string }, ctx: AuthContext) {
  if (!isUuid(opts.client_id)) throw new Error('client_id must be a UUID');
  const id = opts.client_id;
  assertClientAccess(ctx, id);

  const agora = new Date();
  const seteDias = new Date(agora.getTime() - 7 * 86400000).toISOString();
  const segunda = (() => {
    const d = new Date(Date.UTC(agora.getUTCFullYear(), agora.getUTCMonth(), agora.getUTCDate()));
    d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
    return d;
  })();
  const seisSemanas = new Date(segunda);
  seisSemanas.setUTCDate(seisSemanas.getUTCDate() - 5 * 7);

  const [
    perfil, projetos, tarefas, ciclo, publicacoes, arquivos, relatorios,
    briefings, contratos, memoria, carteira,
  ] = await Promise.all([
    withTimeout(db().from('profiles').select(F.client).eq('id', id).is('deleted_at', null).maybeSingle()),
    withTimeout(db().from('projects').select(F.project).eq('client_id', id).is('deleted_at', null)
      .order('updated_at', { ascending: false }).limit(30)),
    // Tarefa NAO tem client_id: o vinculo passa pelo projeto, e e assim
    // que listTasks sempre fez. Aqui estava `.eq('client_id', id)` direto,
    // que o PostgREST rejeita — e o withTimeout engolia o erro, entao
    // tasks_open voltava SEMPRE VAZIO no dossie. Quem lia concluia que o
    // cliente nao tinha tarefa aberta nenhuma.
    withTimeout(db().from('tasks').select('id, title, status, priority, due_date, project_id, projects!inner(client_id)')
      .eq('projects.client_id', id).is('deleted_at', null)
      .order('updated_at', { ascending: false }).limit(40)),
    withTimeout(db().from('weekly_cycle_progress').select('area, week_start, step, done_at')
      .eq('client_id', id).gte('week_start', seisSemanas.toISOString().slice(0, 10))
      .order('week_start', { ascending: false }).limit(200)),
    withTimeout(db().from('editorial_publications').select('id, status, scheduled_at, published_at')
      .eq('client_id', id).order('scheduled_at', { ascending: false }).limit(60)),
    withTimeout(db().from('files').select('file_name, created_at, approval_status, visibility')
      .eq('client_id', id).is('archived_at', null).is('parent_file_id', null)
      .order('created_at', { ascending: false }).limit(30)),
    withTimeout(db().from('reports').select('id, title, status, summary, next_steps, created_at, metrics')
      .eq('client_id', id).order('created_at', { ascending: false }).limit(10)),
    withTimeout(db().from('briefings').select('responses, submitted, created_at')
      .eq('client_id', id).eq('submitted', true)
      .order('created_at', { ascending: false }).limit(3)),
    withTimeout(db().from('contracts').select('title, status, created_at, updated_at')
      .eq('client_id', id).order('updated_at', { ascending: false }).limit(5)),
    withTimeout(db().from('project_memory').select('kind, title, content, source, created_at')
      .eq('client_id', id).order('created_at', { ascending: false }).limit(15)),
    withTimeout(db().from('ads_wallet').select('platform, balance, last_recharge_date')
      .eq('client_id', id).limit(5)),
  ]);

  // O estado atual canônico — o MESMO registro que o card do painel exibe.
  // Vem fora do Promise.all para a tabela poder não existir ainda
  // (migração pendente) sem derrubar o dossiê inteiro.
  const dossieAtual = await withTimeout(db().from('client_dossiers')
    .select('dossier_type, version, content, summary, change_reason, source, effective_at, updated_at')
    .eq('client_id', id).eq('is_current', true).limit(10))
    .then((r) => r.data ?? [])
    .catch(() => []);

  const linhas = <T,>(res: { data: T[] | null }) => res.data ?? [];
  const cicloRows = linhas(ciclo) as Array<{ area: string; week_start: string; step: number }>;

  // Bastidor por semana e frente: prova de que a rotina rodou.
  const porSemana = new Map<string, { area: string; week_start: string; steps: number[] }>();
  for (const row of cicloRows) {
    const chave = `${row.area}:${row.week_start}`;
    if (!porSemana.has(chave)) {
      porSemana.set(chave, { area: row.area, week_start: row.week_start, steps: [] });
    }
    porSemana.get(chave)!.steps.push(row.step);
  }
  const cicloResumo = [...porSemana.values()].map((g) => ({
    area: g.area,
    week_start: g.week_start,
    done_count: g.steps.filter((s) => s <= 6).length,
    total: 6,
    closed: g.steps.filter((s) => s <= 6).length >= 6,
  }));

  const arquivosRows = linhas(arquivos) as Array<{
    file_name: string; created_at: string; approval_status: string | null; visibility: string | null;
  }>;
  const pubRows = linhas(publicacoes) as Array<{
    status: string; scheduled_at: string | null; published_at: string | null;
  }>;
  const diasDesde = (iso: string) =>
    Math.floor((agora.getTime() - new Date(iso).getTime()) / 86400000);

  const perfilData = (perfil.data ?? null) as Record<string, unknown> | null;
  const servicos = (perfilData?.services_config ?? {}) as Record<string, unknown>;
  // 12/10/2026: o Dia Prioritário oficial (cliente_dia_prioritario); detalhes em aceleriq_dia_prioritario.
  const diaQ = await db().from('cliente_dia_prioritario').select('dia, situacao, observacao').eq('client_id', id).maybeSingle();
  const diaRow = (diaQ.data ?? null) as { dia: number | null; situacao: string; observacao: string | null } | null;
  const NOMES_DIAS = ['', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira'];

  return {
    client: perfilData,
    dia_prioritario: diaRow ? { dia: diaRow.dia ? NOMES_DIAS[diaRow.dia] : null, situacao: diaRow.situacao, observacao: diaRow.observacao } : null,
    // O estado atual canônico do dossiê (client_dossiers, is_current=true) —
    // leia isto como "onde o cliente está"; a `memory` abaixo é a história.
    current_dossiers: dossieAtual,
    // Serviços contratados: o que o cliente paga, para a mensagem falar de
    // todas as frentes e não só da que teve movimento.
    contracted_services: Object.entries(servicos)
      .filter(([, v]) => v === true)
      .map(([k]) => k),
    projects: linhas(projetos),
    tasks_open: (linhas(tarefas) as Array<{ status: string }>).filter((t) => t.status !== 'done'),
    weekly_cycle: cicloResumo,
    publications: {
      published_last_7d: pubRows.filter(
        (p) => p.status === 'published' && p.published_at && p.published_at >= seteDias,
      ).length,
      scheduled_ahead: pubRows.filter(
        (p) => p.status === 'scheduled' && p.scheduled_at && new Date(p.scheduled_at) > agora,
      ).length,
      // Agendada cuja data passou sem publicar: janela perdida, não cobrança.
      missed: pubRows.filter(
        (p) => p.status === 'scheduled' && p.scheduled_at && new Date(p.scheduled_at) < agora,
      ).length,
    },
    deliveries_last_7d: arquivosRows.filter((f) => f.created_at >= seteDias).map((f) => f.file_name),
    pending_approvals: arquivosRows
      .filter((f) => f.approval_status === 'pending')
      .map((f) => ({ file_name: f.file_name, days_waiting: diasDesde(f.created_at) })),
    reports: linhas(relatorios),
    briefings: linhas(briefings),
    contracts: linhas(contratos),
    memory: linhas(memoria),
    ads_wallets: linhas(carteira),
    // RESULTADO, e não só trabalho. Sem estas três, o agente montava o dossiê
    // sabendo o que a equipe fez e sem saber se funcionou — e escrevia
    // proposta e mensagem no escuro. Vêm com a mesma janela das ferramentas
    // dedicadas, para as duas leituras nunca discordarem.
    instagram: await listSocialMetrics({ client_id: id, weeks: 8 }).catch(() => null),
    instagram_posts: await listSocialPosts({ client_id: id, limit: 10 })
      .then((r: { top_posts: unknown }) => r.top_posts)
      .catch(() => null),
    ads: await listAdsPerformance({ client_id: id, days: 30 })
      .then((r: { totals: unknown; by_campaign: unknown; period_days: number }) => ({ totals: r.totals, by_campaign: r.by_campaign, period_days: r.period_days }))
      .catch(() => null),
    // Onde este cliente está no método A.C.E.L.E.R.A. A leitura é da evolução
    // real: quem entrou agora precisa de diagnóstico, quem já tem rotina
    // fechando precisa de escala. Serve para o agente propor o passo certo
    // para o estágio, em vez de sugerir o mesmo para todo mundo.
    method_phase: (() => {
      const dias = perfilData?.created_at
        ? Math.floor((agora.getTime() - new Date(String(perfilData.created_at)).getTime()) / 86400000)
        : 0;
      const semanasFechadas = cicloResumo.filter((c) => c.closed).length;
      if (perfilData?.onboarding_done === false) return dias < 15 ? 'analisar' : 'clarear';
      if (dias < 30) return 'estruturar';
      if (dias < 60) return 'lancar';
      if (semanasFechadas >= 4 && dias > 120) return 'acelerar';
      if (dias > 90) return 'revisar';
      return 'executar';
    })(),
    generated_at: agora.toISOString(),
  };
}

// ─── Dossiê com estado atual canônico ──────────────────────────────────────
// A leitura par do upsert_current_dossier: devolve o registro is_current da
// chave pedida — nunca "o mais novo de uma lista de tipos", que era a
// heurística que exibia dossiê velho como atual. O histórico vem junto,
// enxuto (sem o corpo das versões antigas); o corpo de uma versão
// específica sai passando `version`.
const DOSSIER_ATUAL_SELECT =
  'id, client_id, project_id, dossier_type, version, content, summary, change_reason, actor, source, tags, correlation_id, effective_at, created_at, updated_at';
const DOSSIER_HISTORICO_SELECT =
  'id, version, summary, change_reason, actor, source, correlation_id, is_current, superseded_at, superseded_by, created_at';

export async function getCurrentDossier(
  opts: { client_id: string; project_id?: string; dossier_type?: string; version?: number },
  ctx: AuthContext,
) {
  if (!isUuid(opts.client_id)) throw new Error('client_id must be a UUID');
  assertClientAccess(ctx, opts.client_id);
  // A MESMA normalizacao da escrita (normalizarTipoDeDossie, em
  // mcp-write-services): quem escreveu "context" gravou em "contexto", e a
  // leitura precisa achar. Um teste de contrato mantem as duas listas
  // identicas — se divergirem, escrita e leitura passam a falar de baldes
  // diferentes e o dossie "some".
  const tipoBruto = (opts.dossier_type ?? 'contexto').trim().toLowerCase();
  const tipo = ['context', 'contexto geral', 'geral', 'general'].includes(tipoBruto)
    ? 'contexto'
    : tipoBruto;

  let qbAtual = db().from('client_dossiers').select(DOSSIER_ATUAL_SELECT)
    .eq('client_id', opts.client_id).eq('dossier_type', tipo).eq('is_current', true);
  qbAtual = opts.project_id ? qbAtual.eq('project_id', opts.project_id) : qbAtual.is('project_id', null);
  const atual = await withTimeout(qbAtual.maybeSingle());
  if (atual.error) throw new Error(atual.error.message);

  let qbHist = db().from('client_dossiers').select(DOSSIER_HISTORICO_SELECT)
    .eq('client_id', opts.client_id).eq('dossier_type', tipo)
    .order('version', { ascending: false }).limit(50);
  qbHist = opts.project_id ? qbHist.eq('project_id', opts.project_id) : qbHist.is('project_id', null);
  const historico = await withTimeout(qbHist);

  let versao_pedida: unknown = null;
  if (typeof opts.version === 'number') {
    let qbV = db().from('client_dossiers').select(DOSSIER_ATUAL_SELECT)
      .eq('client_id', opts.client_id).eq('dossier_type', tipo).eq('version', opts.version);
    qbV = opts.project_id ? qbV.eq('project_id', opts.project_id) : qbV.is('project_id', null);
    const v = await withTimeout(qbV.maybeSingle());
    versao_pedida = v.data ?? null;
  }

  // TODOS os dossies atuais do cliente, de qualquer tipo e projeto.
  //
  // O caso real que pediu isto: o dossie GERAL do Mirante Luz parou dois
  // dias atras enquanto os agentes atualizavam o dossie DO PROJETO todo
  // dia — cada balde tem o proprio "atual", e quem lia o geral via o velho
  // sem saber que o novo existia na porta ao lado. Ler um balde sem
  // enxergar os irmaos e responder "esta desatualizado" com o atualizado
  // invisivel.
  const irmaos = await withTimeout(
    db().from('client_dossiers')
      .select('id, dossier_type, project_id, version, summary, source, updated_at, project:projects(name)')
      .eq('client_id', opts.client_id)
      .eq('is_current', true)
      .order('updated_at', { ascending: false }),
  );
  const chavePedida = `${tipo}:${opts.project_id ?? 'geral'}`;
  const outros = ((irmaos.data ?? []) as Array<Record<string, unknown>>)
    .filter((d) => `${d.dossier_type}:${d.project_id ?? 'geral'}` !== chavePedida)
    .map((d) => ({
      dossier_type: d.dossier_type,
      project_id: d.project_id ?? null,
      project_name: (d.project as { name?: string } | null)?.name ?? null,
      version: d.version,
      summary: d.summary,
      source: d.source,
      updated_at: d.updated_at,
    }));

  const atualizadoEm = (atual.data as { updated_at?: string } | null)?.updated_at ?? null;
  const maisNovo = outros.find(
    (d) => typeof d.updated_at === 'string' && (!atualizadoEm || d.updated_at > atualizadoEm),
  );

  let aviso: string | null = null;
  if (!atual.data) {
    aviso = outros.length > 0
      ? `Sem dossie atual para esta chave (${tipo}, ${opts.project_id ? 'projeto' : 'geral'}), mas o cliente TEM ${outros.length} dossie(s) atual(is) em outra chave — veja outros_dossies_atuais antes de concluir que nao ha contexto. Para criar nesta chave: aceleriq_upsert_current_dossier (expected_version=0).`
      : 'Sem dossie atual para esta chave. Grave um com aceleriq_upsert_current_dossier (expected_version=0).';
  } else if (maisNovo) {
    aviso = `Este dossie (${tipo}, ${opts.project_id ? 'projeto' : 'geral'}) foi atualizado em ${String(atualizadoEm).slice(0, 10)}, mas existe um mais novo em outra chave: ${maisNovo.dossier_type}${maisNovo.project_name ? ` do projeto ${maisNovo.project_name}` : ' geral'}, de ${String(maisNovo.updated_at).slice(0, 10)}. Leia-o tambem — e, se este aqui ficou para tras, atualize-o.`;
  }

  return {
    current: atual.data ?? null,
    current_version: (atual.data as { version?: number } | null)?.version ?? 0,
    history: historico.data ?? [],
    requested_version: versao_pedida,
    outros_dossies_atuais: outros,
    aviso,
  };
}

// ─── Auditoria global de integridade ───────────────────────────────────────
// Uma varredura de TODOS os clientes, medindo o que dá para medir por
// consulta: estado atual duplicado ou ausente, vínculos quebrados, órfãos.
// É leitura pura — repara-se com as ferramentas de escrita, com auditoria
// própria, nunca por efeito colateral daqui.
export async function auditIntegrity(_opts: Record<string, never>, ctx: AuthContext) {
  if (!ctx.dataScope.unrestricted) {
    throw new Error('audit requires an unrestricted principal');
  }

  const problemas: Array<{
    verificacao: string;
    problema: string;
    gravidade: 'alta' | 'media' | 'baixa';
    quantidade: number;
    amostra: string[];
  }> = [];
  const anotar = (
    verificacao: string,
    problema: string,
    gravidade: 'alta' | 'media' | 'baixa',
    linhas: Array<{ id?: string | null }> | null,
  ) => {
    const lista = linhas ?? [];
    if (lista.length === 0) return;
    problemas.push({
      verificacao, problema, gravidade,
      quantidade: lista.length,
      amostra: lista.slice(0, 5).map((r) => String(r.id ?? '?')),
    });
  };

  const [duplicados, clientesSemDossie, tarefasOrfas, arquivosSemCliente, relatoriosSemCliente, projetosDeNaoCliente, referenciasOrfas] =
    await Promise.all([
      // Dois "atuais" na mesma chave: o índice único impede novos, mas a
      // auditoria confere que o mundo já gravado obedece.
      withTimeout(db().rpc('audit_dossies_duplicados')),
      withTimeout(db().from('profiles')
        .select('id, user_roles!inner(role)')
        .eq('user_roles.role', 'client')
        .is('deleted_at', null)),
      withTimeout(db().from('tasks')
        .select('id, project_id, projects!inner(deleted_at)')
        .is('deleted_at', null)
        .not('projects.deleted_at', 'is', null)
        .limit(200)),
      withTimeout(db().from('files')
        .select('id, client_id')
        .is('client_id', null)
        .is('archived_at', null)
        .limit(200)),
      withTimeout(db().from('reports')
        .select('id, client_id')
        .is('client_id', null)
        .limit(200)),
      withTimeout(db().from('projects')
        .select('id, client_id')
        .is('deleted_at', null)
        .limit(1000)),
      // Referencias orfas: client_id preenchido apontando para ninguem.
      // A verificacao antiga procurava `client_id IS NULL` numa coluna
      // NOT NULL — impossivel, passava sempre. Era uma verificacao morta,
      // e foi por ela que a memoria orfa da Verzelo nao apareceu.
      withTimeout(db().rpc('audit_referencias_orfas')),
    ]);

  anotar('dossie_atual_duplicado',
    'mais de um registro is_current na mesma chave (cliente, projeto, tipo)',
    'alta', (duplicados.data ?? null) as Array<{ id?: string }> | null);

  // Clientes vivos sem estado atual de dossiê: não é defeito de dado, é
  // trabalho pendente — gravidade baixa, mas listado para ninguém esquecer.
  if (!clientesSemDossie.error) {
    const ids = ((clientesSemDossie.data ?? []) as Array<{ id: string }>).map((c) => c.id);
    if (ids.length > 0) {
      const comDossie = await withTimeout(db().from('client_dossiers')
        .select('client_id').eq('is_current', true).in('client_id', ids));
      const tem = new Set(((comDossie.data ?? []) as Array<{ client_id: string }>).map((d) => d.client_id));
      anotar('cliente_sem_dossie_atual', 'cliente ativo sem dossie de contexto atual', 'baixa',
        ids.filter((id) => !tem.has(id)).map((id) => ({ id })));
    }
  }

  anotar('tarefa_de_projeto_apagado', 'tarefa viva apontando para projeto removido', 'alta',
    (tarefasOrfas.data ?? null) as Array<{ id: string }> | null);
  anotar('arquivo_sem_cliente', 'arquivo ativo sem cliente', 'media',
    (arquivosSemCliente.data ?? null) as Array<{ id: string }> | null);
  anotar('relatorio_sem_cliente', 'relatorio sem cliente', 'media',
    (relatoriosSemCliente.data ?? null) as Array<{ id: string }> | null);
  // Orfas por tabela, para o relatorio dizer ONDE está e nao so quantas.
  const orfas = (referenciasOrfas.data ?? []) as Array<{ tabela: string; id: string; client_id_orfao: string }>;
  for (const tabela of [...new Set(orfas.map((o) => o.tabela))]) {
    const doGrupo = orfas.filter((o) => o.tabela === tabela);
    anotar(
      `referencia_orfa_${tabela}`,
      `${tabela}: client_id preenchido que nao corresponde a nenhum cliente (ids orfaos: ${[...new Set(doGrupo.map((o) => o.client_id_orfao))].slice(0, 3).join(', ')})`,
      'alta',
      doGrupo,
    );
  }

  // Projeto pendurado em profile que não é cliente: aparece em lugar nenhum.
  if (!projetosDeNaoCliente.error) {
    const rows = (projetosDeNaoCliente.data ?? []) as Array<{ id: string; client_id: string }>;
    const clientIds = [...new Set(rows.map((r) => r.client_id))];
    if (clientIds.length > 0) {
      const papeis = await withTimeout(db().from('user_roles')
        .select('user_id').eq('role', 'client').in('user_id', clientIds));
      const ehCliente = new Set(((papeis.data ?? []) as Array<{ user_id: string }>).map((r) => r.user_id));
      anotar('projeto_sem_cliente_valido', 'projeto vivo cujo dono nao tem papel de cliente', 'alta',
        rows.filter((r) => !ehCliente.has(r.client_id)));
    }
  }

  return {
    gerado_em: new Date().toISOString(),
    verificacoes_executadas: 9,
    problemas,
    resumo: problemas.length === 0
      ? 'Nenhum problema encontrado nas verificacoes executadas.'
      : problemas.map((p) => `${p.verificacao}: ${p.quantidade}`).join('; '),
  };
}

// ─── Situação do ciclo (uma semana, uma frente, um cliente) ───────────────
// A leitura que o agente fazia em três chamadas (etapas, plano congelado,
// tarefas do ciclo) e ainda precisava cruzar sozinho. Aqui o servidor cruza
// e resume em uma ou duas frases — fatos, não julgamento.
const CICLO_ETAPAS_TOTAL = 6;

function hojeEmSaoPaulo(): string {
  // en-CA formata como AAAA-MM-DD; o fuso é o da operação, não o do servidor.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date());
}

function segundaDaSemana(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) throw new Error('week_start must be YYYY-MM-DD');
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

function ddmm(iso: string | null | undefined): string {
  if (!iso) return '?';
  const s = String(iso);
  return `${s.slice(8, 10)}/${s.slice(5, 7)}`;
}

export async function getCycleStatus(
  opts: { client_id: string; week_start?: string; area?: 'social' | 'trafego' },
  ctx: AuthContext,
) {
  if (!isUuid(opts.client_id)) throw new Error('client_id must be a UUID');
  assertClientAccess(ctx, opts.client_id);
  const area = opts.area ?? 'social';
  if (opts.week_start && !isRealCalendarDate(opts.week_start)) {
    throw new Error('week_start must be a real calendar date (YYYY-MM-DD)');
  }
  const weekStart = segundaDaSemana(opts.week_start ?? hojeEmSaoPaulo());

  const etapas = await withTimeout(
    db().from('weekly_cycle_progress')
      .select('step, done_at, done_by, auto, proof')
      .eq('client_id', opts.client_id)
      .eq('area', area)
      .eq('week_start', weekStart)
      .order('step', { ascending: true }),
  );
  if (etapas.error) throw new Error(etapas.error.message);

  const plano = await withTimeout(
    db().from('project_memory')
      .select('id, title, content, metadata, created_at')
      .eq('client_id', opts.client_id)
      .eq('kind', 'ciclo_semana')
      .eq('metadata->>week_start', weekStart)
      .eq('metadata->>area', area)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  );
  if (plano.error) throw new Error(plano.error.message);

  const projetos = await withTimeout(
    db().from('projects').select('id').eq('client_id', opts.client_id).is('deleted_at', null),
  );
  if (projetos.error) throw new Error(projetos.error.message);
  const projectIds = ((projetos.data ?? []) as Array<{ id: string }>).map((p) => p.id);

  let tarefas: Array<{ id: string; title: string; due_date: string | null; status: string; source: string | null; project_id: string }> = [];
  if (projectIds.length > 0) {
    const t = await withTimeout(
      db().from('tasks')
        .select('id, title, due_date, status, source, project_id')
        .in('project_id', projectIds)
        .like('source', 'ciclo:%')
        .neq('status', 'done')
        .is('deleted_at', null)
        .order('due_date', { ascending: true, nullsFirst: false })
        .limit(200),
    );
    if (t.error) throw new Error(t.error.message);
    tarefas = (t.data ?? []) as typeof tarefas;
  }

  const linhas = (etapas.data ?? []) as Array<{ step: number; done_at: string; done_by: string | null; auto: boolean | null; proof: string | null }>;
  const doCiclo = linhas.filter((l) => l.step <= CICLO_ETAPAS_TOTAL);
  const automaticas = doCiclo.filter((l) => l.auto === true).length;
  const hoje = hojeEmSaoPaulo();
  const atrasadas = tarefas.filter((t) => t.due_date && t.due_date < hoje).length;
  const metaPlano = (plano.data as { metadata?: Record<string, unknown> } | null)?.metadata ?? null;

  const frases: string[] = [];
  frases.push(
    `Semana de ${ddmm(weekStart)} (${area}): ${doCiclo.length} de ${CICLO_ETAPAS_TOTAL} etapas concluídas`
    + (automaticas > 0 ? ` (${automaticas} por prova automática do painel)` : '')
    + (doCiclo.length >= CICLO_ETAPAS_TOTAL ? ' — semana fechada.' : '.'),
  );
  frases.push(plano.data
    ? 'Há plano congelado para a semana.'
    : 'Sem plano congelado para a semana.');
  frases.push(tarefas.length === 0
    ? 'Nenhuma tarefa do ciclo aberta.'
    : `${tarefas.length} tarefa(s) do ciclo aberta(s)${atrasadas > 0 ? `, ${atrasadas} atrasada(s)` : ''}.`);

  return {
    client_id: opts.client_id,
    area,
    week_start: weekStart,
    steps: doCiclo.map((l) => ({ step: l.step, done_at: l.done_at, done_by: l.done_by, auto: l.auto === true, proof: l.proof ?? null })),
    onboarding_steps: linhas.filter((l) => l.step > CICLO_ETAPAS_TOTAL).map((l) => ({ step: l.step, done_at: l.done_at, done_by: l.done_by, auto: l.auto === true, proof: l.proof ?? null })),
    done_count: doCiclo.length,
    total: CICLO_ETAPAS_TOTAL,
    closed: doCiclo.length >= CICLO_ETAPAS_TOTAL,
    plan: plano.data
      ? {
        id: (plano.data as { id: string }).id,
        title: (plano.data as { title: string | null }).title,
        created_at: (plano.data as { created_at: string }).created_at,
        etapas: (metaPlano?.etapas as unknown) ?? null,
        metadata: metaPlano,
      }
      : null,
    open_tasks: tarefas.map((t) => ({ id: t.id, title: t.title, due_date: t.due_date, status: t.status, source: t.source, project_id: t.project_id })),
    summary: frases.join(' '),
  };
}

// ─── Situação da agenda editorial (um cliente) ────────────────────────────
// O que está marcado para sair, o que saiu, o que está pronto e parado, e o
// que ainda não tem arte. O diagnóstico é a leitura que o dono faz de cabeça
// quando abre o calendário — aqui ela vem escrita.
export async function getAgendaStatus(
  opts: { client_id: string; days?: number },
  ctx: AuthContext,
) {
  if (!isUuid(opts.client_id)) throw new Error('client_id must be a UUID');
  assertClientAccess(ctx, opts.client_id);
  const days = Math.min(Math.max(Math.floor(Number(opts.days ?? 14)) || 14, 1), 60);

  const agora = new Date();
  const horizonte = new Date(agora.getTime() + days * 86_400_000);
  const seteDiasAtras = new Date(agora.getTime() - 7 * 86_400_000);

  const [agendadas, publicadas, prontas, semArte] = await Promise.all([
    withTimeout(
      db().from('editorial_publications')
        .select('id, post_id, platform, scheduled_at, status')
        .eq('client_id', opts.client_id)
        .eq('status', 'scheduled')
        .gte('scheduled_at', agora.toISOString())
        .lte('scheduled_at', horizonte.toISOString())
        .order('scheduled_at', { ascending: true })
        .limit(READ_LIMITS.maxPageSize),
    ),
    withTimeout(
      db().from('editorial_publications')
        .select('id, post_id, platform, published_at, permalink')
        .eq('client_id', opts.client_id)
        .eq('status', 'published')
        .gte('published_at', seteDiasAtras.toISOString())
        .order('published_at', { ascending: false })
        .limit(READ_LIMITS.maxPageSize),
    ),
    withTimeout(
      db().from('editorial_posts')
        .select('id, title, content_type, updated_at')
        .eq('client_id', opts.client_id)
        .eq('production_status', 'ready')
        .is('archived_at', null)
        .order('updated_at', { ascending: false })
        .limit(READ_LIMITS.maxPageSize),
    ),
    withTimeout(
      db().from('editorial_posts')
        .select('id, title, production_status, content_type')
        .eq('client_id', opts.client_id)
        .is('archived_at', null)
        .is('primary_file_id', null)
        .order('updated_at', { ascending: false })
        .limit(READ_LIMITS.maxPageSize),
    ),
  ]);
  for (const r of [agendadas, publicadas, prontas, semArte]) {
    if (r.error) throw new Error(r.error.message);
  }

  type Pub = { id: string; post_id: string; platform: string; scheduled_at?: string | null; published_at?: string | null; permalink?: string | null };
  const listaAgendadas = (agendadas.data ?? []) as Pub[];
  const listaPublicadas = (publicadas.data ?? []) as Pub[];
  const listaProntas = (prontas.data ?? []) as Array<{ id: string; title: string; content_type: string; updated_at: string }>;
  const listaSemArte = (semArte.data ?? []) as Array<{ id: string; title: string; production_status: string; content_type: string }>;

  // Títulos das pautas por trás das publicações.
  const postIds = [...new Set([...listaAgendadas, ...listaPublicadas].map((p) => p.post_id))];
  const titulos = new Map<string, string>();
  if (postIds.length > 0) {
    const t = await withTimeout(
      db().from('editorial_posts').select('id, title').in('id', postIds.slice(0, MAX_CLIENT_IDS_PER_POSTGREST_FILTER * 5)),
    );
    for (const row of (t.data ?? []) as Array<{ id: string; title: string }>) titulos.set(row.id, row.title);
  }

  // Pauta pronta "na gaveta": ready, ativa e sem publicação agendada/no ar.
  let prontasSemData = listaProntas;
  if (listaProntas.length > 0) {
    const ocupadas = await withTimeout(
      db().from('editorial_publications')
        .select('post_id')
        .in('post_id', listaProntas.map((p) => p.id))
        .in('status', ['scheduled', 'published'])
        .limit(READ_LIMITS.maxPageSize),
    );
    if (ocupadas.error) throw new Error(ocupadas.error.message);
    const comAgenda = new Set(((ocupadas.data ?? []) as Array<{ post_id: string }>).map((r) => r.post_id));
    prontasSemData = listaProntas.filter((p) => !comAgenda.has(p.id));
  }

  const ultimaAgendada = listaAgendadas.length > 0
    ? listaAgendadas[listaAgendadas.length - 1].scheduled_at ?? null
    : null;

  let diagnosis: string;
  if (listaAgendadas.length === 0 && prontasSemData.length === 0) {
    diagnosis = `agenda vazia: nada agendado nos próximos ${days} dias e nenhuma pauta pronta esperando data.`;
  } else if (listaAgendadas.length === 0) {
    diagnosis = `conteúdo pronto na gaveta: ${prontasSemData.length} pauta(s) pronta(s) sem data e nada agendado nos próximos ${days} dias.`;
  } else {
    diagnosis = `agenda coberta até ${ddmm(ultimaAgendada)} (${listaAgendadas.length} publicação(ões) agendada(s) nos próximos ${days} dias)`
      + (prontasSemData.length > 0 ? `; ${prontasSemData.length} pauta(s) pronta(s) ainda sem data.` : '.');
  }
  if (listaSemArte.length > 0) diagnosis += ` ${listaSemArte.length} pauta(s) ainda sem arte.`;
  if (listaPublicadas.length > 0) diagnosis += ` ${listaPublicadas.length} publicada(s) nos últimos 7 dias.`;

  return {
    client_id: opts.client_id,
    days,
    scheduled: listaAgendadas.map((p) => ({
      publication_id: p.id, post_id: p.post_id, title: titulos.get(p.post_id) ?? null,
      platform: p.platform, scheduled_at: p.scheduled_at ?? null,
    })),
    published_last_7_days: listaPublicadas.map((p) => ({
      publication_id: p.id, post_id: p.post_id, title: titulos.get(p.post_id) ?? null,
      platform: p.platform, published_at: p.published_at ?? null, permalink: p.permalink ?? null,
    })),
    ready_without_date: prontasSemData.map((p) => ({ id: p.id, title: p.title, content_type: p.content_type })),
    without_art: listaSemArte.map((p) => ({ id: p.id, title: p.title, production_status: p.production_status, content_type: p.content_type })),
    covered_until: ultimaAgendada ? String(ultimaAgendada).slice(0, 10) : null,
    diagnosis,
  };
}
