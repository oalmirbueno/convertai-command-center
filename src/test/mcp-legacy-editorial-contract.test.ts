import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");
const tools = read("supabase/functions/_shared/mcp-tools.ts");
const reads = read("supabase/functions/mcp-server/modulos/aceleriq-read-services.ts");
const writes = read("supabase/functions/_shared/mcp-write-services.ts");
const auth = read("supabase/functions/_shared/mcp-auth.ts");
const server = read("supabase/functions/mcp-server/index.ts");
const metadata = read("supabase/functions/mcp-oauth-metadata/index.ts");
const validator = read("integrations/codex-plugin/aceleriq-os/scripts/validate.mjs");

describe("legacy MCP editorial contract", () => {
  it("registers the scoped editorial tools and publishes one aligned version", () => {
    expect(tools).toContain("aceleriq_list_editorial_calendar");
    expect(tools).toContain("aceleriq_create_editorial_item");
    expect(tools).toContain("'editorial:read'");
    expect(tools).toContain("'editorial:write'");
    // O contrato aqui é o ALINHAMENTO, não um número fixo: as duas pontas do
    // MCP precisam anunciar a mesma versão, senão o cliente descobre um
    // catálogo e conversa com outro. Pinar o número fazia o teste quebrar a
    // cada atualização legítima do servidor, sem defeito nenhum por trás.
    expect(read('supabase/functions/_shared/mcp-release.ts')).toMatch(/export const MCP_VERSION = '\d+\.\d+\.\d+'/);
    expect(tools).toContain("import { MCP_VERSION } from './mcp-release.ts'");
    expect(metadata).toContain("import { MCP_VERSION } from '../_shared/mcp-release.ts'");
    expect(tools).toContain('version: MCP_VERSION');
    expect(metadata).toContain('version: MCP_VERSION');
    expect(server).toContain("listChanged: false");
  });

  it("publishes current ChatGPT OAuth discovery and reauthorization metadata", () => {
    expect(tools).toMatch(/annotations: t\.annotations,[\s\S]*?securitySchemes,[\s\S]*?_meta:/);
    expect(tools).toContain("securitySchemes,");
    expect(server).toMatch(/["']mcp\/www_authenticate["']:\s*\[WWW_AUTH_TOOL_HEADER\]/);
    expect(server).toContain('error="invalid_token"');
    expect(server).toContain('error_description="OAuth authorization required"');
    expect(server).toContain("shouldUseOAuthToolChallenge(");
    expect(server).toContain("status: toolChallengeOnly ? 200 : 401");
    expect(server).toContain("scopes_supported: OAUTH_SCOPES");
    expect(server).toContain("mcp_internal_scopes_supported: INTERNAL_MCP_SCOPES");
    expect(metadata).toContain("scopes_supported: OAUTH_SCOPES");
    expect(metadata).toContain("mcp_internal_scopes_supported: INTERNAL_MCP_SCOPES");
  });

  it("returns one deduplicated, client-scoped calendar with safe media", () => {
    expect(reads).toContain("active_editorial_post_wins_over_linked_task");
    expect(reads).toContain("source.not.ilike.client_request:*");
    expect(reads).toContain("source.not.ilike.client_request");
    expect(reads).toContain("format and delivery_type cannot conflict");
    expect(reads).toContain("include_unscheduled");
    expect(reads).toContain("editorial_publications.scheduled_at");
    expect(reads).toContain(".in('content_type', ['static', 'carousel', 'reel', 'story', 'video', 'short', 'article', 'google_post'])");
    expect(reads).toContain("query = query.gte('scheduled_at', periodStart)");
    expect(reads).toContain("query = query.lte('scheduled_at', periodEnd)");
    expect(reads).toContain("allPostIds");
    expect(reads).toContain(".in('post_id', postIds)");
    expect(reads).not.toContain("social_private.editorial_publication_assets");

    const safeMedia = reads.slice(
      reads.indexOf("function safeMediaGroup"),
      reads.indexOf("export async function listEditorialCalendar"),
    );
    for (const secretField of ["storage_path", "file_url", "sha256", "external_id", "access_token"]) {
      expect(safeMedia).not.toContain(secretField);
    }
  });

  it("filters by root-file approval before pagination and keeps the compact view away from media and slides", () => {
    const start = reads.indexOf("export async function listEditorialCalendar");
    const end = reads.indexOf("// ─── list_reports", start);
    const source = reads.slice(start, end);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);

    // The approval filter is applied to the candidates, and only then the page is cut.
    const filterAt = source.indexOf("approvedCandidates = postCandidates.filter((post: any) => rootApprovalOf(post) === approvalFilter)");
    const pageAt = source.indexOf("const pageCandidates = candidates.slice(offset, offset + limit)");
    expect(filterAt).toBeGreaterThan(-1);
    expect(pageAt).toBeGreaterThan(filterAt);
    expect(source).toContain("...pageMeta(candidates.length, limit, offset)");
    // Tasks without a post have no root file: any approval filter drops them.
    expect(source).toContain("...(!opts.publication_status && !opts.production_status && !approvalFilter ? tasks : [])");

    // Only the root rows are read for the approval, scoped to the client.
    expect(source).toContain(".select('id, parent_file_id, approval_status, archived_at')");
    expect(source).toContain("'editorial root approvals'");
    // Archived or missing root is never pending (the rule lives in one pure helper).
    expect(reads).toContain("if (!file || file.archived_at || file.parent_file_id) return null;");

    // The compact view returns before linked tasks, accounts, media and carousel slides are read.
    const compactAt = source.indexOf("view: 'compact'");
    expect(compactAt).toBeGreaterThan(pageAt);
    for (const laterQuery of ["editorial linked tasks", "'external accounts'", "'editorial media'", "'editorial carousel media'"]) {
      expect(source.indexOf(laterQuery), laterQuery).toBeGreaterThan(compactAt);
    }
    expect(source).toContain(".map(compactPublication)");
    expect(tools).toContain("return input.detalhe === 'enxuto' ? resultado : await comAudioEMusica(resultado);");

    // Legacy calls: no new key unless the caller opted in, and the same BRT window.
    expect(source).toContain("const optInFilters = approvalFilter || opts.detalhe");
    expect(source).toContain("...(approvalFilter ? { approval_status: rootApprovalOf(post) } : {})");
    expect(source).toContain("...(approvalFilter ? { approval_status: approvalSemantics } : {})");
    expect(source).toContain("const periodStart = opts.date_from ? `${opts.date_from}T00:00:00-03:00` : null;");
    expect(source).toContain("const periodEnd = opts.date_to ? `${opts.date_to}T23:59:59.999-03:00` : null;");
    expect(source).toContain("media: 'safe_metadata_only'");
  });

  it("registers the two editorial reads added in 2.51 as client-scoped, read-only tools", () => {
    const security = read("supabase/functions/_shared/mcp-security.ts");
    const bridge = read("supabase/functions/mcp-server/modulos/mcp-mesas-ponte.ts");
    for (const name of ["aceleriq_aprovacoes_recentes_por_post", "aceleriq_simulacao_grade"]) {
      expect(tools).toContain(`${name}: 'editorial:read',`);
      expect(security).toContain(`'${name}',`);
    }
    expect(tools).toContain("...FERRAMENTA_DAS_APROVACOES_RECENTES,");
    expect(tools).toContain("...FERRAMENTA_DA_SIMULACAO_DA_GRADE,");
    expect(bridge).toContain("'mesa-instagram': ['simulacao_grade'],");

    const approvals = read("supabase/functions/mcp-server/modulos/aprovacoes-recentes.ts");
    // Client boundary first; every query carries the client; nothing is written.
    expect(approvals.indexOf("assertClientAccess(ctx, d.client_id)")).toBeGreaterThan(-1);
    expect(approvals.indexOf("assertClientAccess(ctx, d.client_id)")).toBeLessThan(approvals.indexOf("await porta.eventos("));
    expect(approvals.match(/\.eq\('client_id', clientId\)/g)?.length).toBeGreaterThanOrEqual(6);
    for (const write of [".insert(", ".upsert(", ".update(", ".delete(", ".rpc(", "fetch("]) expect(approvals, write).not.toContain(write);
    // Private or internal columns are never selected.
    for (const privateColumn of ["feedback", "storage_path", "file_url", "file_name", "internal_notes", "actor_id", "metadata", "caption", "permalink"]) {
      for (const select of approvals.match(/\.select\('[^']*'\)/g) ?? []) expect(select, privateColumn).not.toContain(privateColumn);
    }
    expect(approvals).toContain("aprovadoPeloCliente");
    expect(approvals).toContain("'file_approval_events'");
    expect(approvals).toContain(".is('processado_em', null)");

    const simulation = read("supabase/functions/mcp-server/modulos/simulacao-da-grade.ts");
    expect(simulation).toContain("chamarMesa('mesa-instagram', 'simulacao_grade', corpo, ctx)");
    expect(simulation.indexOf("await porta.conferir(d.client_id, ctx)")).toBeLessThan(simulation.indexOf("await porta.ler(corpo, ctx)"));
    for (const write of [".insert(", ".upsert(", ".update(", ".delete(", ".rpc(", "fetch(", "createSignedUrl"]) expect(simulation, write).not.toContain(write);
  });

  it("creates only a publishable production task and never schedules or publishes", () => {
    const createStart = writes.indexOf("export async function createEditorialItem");
    const createEnd = writes.indexOf("// ─── update_task", createStart);
    const createSource = writes.slice(createStart, createEnd);
    expect(createSource).toContain('deterministicEditorialTaskId');
    expect(createSource).toContain('editorialPayloadFingerprint');
    expect(createSource).toContain('`mcp:editorial:${fingerprint}`');
    expect(createSource).toContain("id: taskId");
    expect(createSource).toContain("(error as any).code === '23505'");
    expect(createSource).toContain("workstreamForEditorialDelivery");
    expect(createSource).toContain("getWritableProject");
    expect(createSource).toContain("different editorial input");
    expect(createSource).toContain("scheduled: false");
    expect(createSource).toContain("published: false");
    expect(createSource).toContain("approved: false");
    expect(createSource).not.toContain(".from('editorial_posts')");
    expect(createSource).not.toContain(".from('editorial_publications')");
  });

  it("uses public initialize for the optional live plugin validation", () => {
    expect(validator).toContain('method: "POST"');
    expect(validator).toContain('method: "initialize"');
    expect(validator).toContain('listChanged === false');
    expect(validator).not.toContain('fetch(url, { headers:');
  });

  it("applies the same data scope to task/project/report write paths", () => {
    expect(auth).toContain("team_client_assignments");
    expect(auth).toContain("principalUserId: userId");
    expect(auth).toContain("principalUserId: null");
    expect(writes.match(/getWritableProject\(/g)?.length).toBeGreaterThanOrEqual(5);
    expect(writes).toContain("assertWriteClientScope(ctx");
  });

  it("scopes core discovery reads and blocks every unhardened private legacy tool", () => {
    expect(tools).toContain("(input, ctx) => listClients(input, ctx)");
    expect(tools).toContain("(input, ctx) => getClientContext(input, ctx)");
    expect(tools).toContain("(input, ctx) => listProjects(input, ctx)");
    expect(tools).toContain("(input, ctx) => getProject(input, ctx)");
    expect(server).toContain("canUseToolWithDataScope(ctx, tool)");
    expect(server).toMatch(/errorCode:\s*["']data_scope_denied["']/);

    const clientsSource = reads.slice(
      reads.indexOf("export async function listClients"),
      reads.indexOf("// ─── get_client_context"),
    );
    const clientContextSource = reads.slice(
      reads.indexOf("export async function getClientContext"),
      reads.indexOf("// ─── list_projects"),
    );
    const projectsSource = reads.slice(
      reads.indexOf("export async function listProjects"),
      reads.indexOf("// ─── get_project"),
    );
    const projectSource = reads.slice(
      reads.indexOf("export async function getProject"),
      reads.indexOf("// ─── list_tasks"),
    );

    expect(clientsSource).toContain("ctx.dataScope.unrestricted");
    expect(clientsSource).toContain(".from('user_roles')");
    expect(clientsSource).toContain(".select('user_id', { count: 'exact' })");
    expect(clientsSource).toContain("rolesQb.in('user_id', ctx.dataScope.clientIds)");
    expect(clientsSource).toContain("rolesQb.range(roleOffset, roleOffset + READ_LIMITS.maxPageSize - 1)");
    expect(clientsSource).toContain("clientIds.length > MAX_CLIENT_IDS_PER_POSTGREST_FILTER");
    expect(clientsSource).toContain(".in('id', clientIds)");
    expect(clientsSource).not.toContain("user_roles!inner");
    expect(clientContextSource).toContain("assertClientAccess(ctx, id)");
    expect(projectsSource).toContain("assertClientAccess(ctx, opts.client_id)");
    expect(projectsSource).toContain("qb.in('client_id', ctx.dataScope.clientIds)");
    expect(projectSource.indexOf("assertClientAccess(ctx")).toBeLessThan(
      projectSource.indexOf("Promise.all"),
    );
    expect(reads).toContain(".in('project_id', projectIds)");
  });
});
