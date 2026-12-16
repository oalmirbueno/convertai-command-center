import { CI_E2E_API_ORIGIN } from "../../config/ci-e2e-environment";

const iso = (value: unknown): value is string => typeof value === "string"
  && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;

// The reviewed STABLE RPC only reads the customer's public activity. Keep
// internal history, mutations and nonlocal URLs blocked.
export function isClientHistoryRead(method: string, raw: string, body: string | null): boolean {
  try {
    const url = new URL(raw);
    if (method !== "POST" || url.origin !== CI_E2E_API_ORIGIN || url.username || url.password
      || url.pathname !== "/rest/v1/rpc/movimentos_do_cliente" || url.search || url.hash || !body) return false;
    const value: unknown = JSON.parse(body);
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    const args = value as Record<string, unknown>;
    if (Object.keys(args).sort().join(",") !== "_ate,_client_id,_desde,_somente_visiveis"
      || typeof args._client_id !== "string"
      || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(args._client_id)
      || args._somente_visiveis !== true || !iso(args._desde) || !iso(args._ate)) return false;
    const duration = Date.parse(args._ate) - Date.parse(args._desde);
    return duration >= 0 && duration <= 366 * 86_400_000;
  } catch {
    return false;
  }
}

// editorial_publication_realized(uuid) is STABLE SECURITY DEFINER, admin-only,
// and returns only { publication_id, realizado, motivo } (see
// docs/preview/2026-12-16-realizado-da-publicacao.sql). Accept exactly the body
// supabase-js serializes for one UUID argument; nothing else, no query string.
export function isPublicationRealizedRead(method: string, raw: string, body: string | null): boolean {
  try {
    if (method !== "POST" || raw !== `${CI_E2E_API_ORIGIN}/rest/v1/rpc/editorial_publication_realized` || !body) return false;
    const value: unknown = JSON.parse(body);
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    const args = value as Record<string, unknown>;
    return Object.keys(args).join(",") === "_publication_id"
      && typeof args._publication_id === "string"
      && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(args._publication_id)
      && body === JSON.stringify({ _publication_id: args._publication_id });
  } catch {
    return false;
  }
}

// produto_estado() is STABLE, takes no arguments and reads the signed-in
// caller's product state. The client dashboard uses it for the CRM shortcut.
export function isProductStateRead(method: string, raw: string, body: string | null): boolean {
  return method === "POST"
    && raw === `${CI_E2E_API_ORIGIN}/rest/v1/rpc/produto_estado`
    && body === "{}";
}

// editorial_client_task_links() — the client Agenda (/calendario) index of
// task -> content ids (useEditorialClientTaskLinks). Reviewed SQL, the only
// definition in supabase/migrations/20261101230000_cliente_ve_vinculo_tarefa_conteudo.sql:
// LANGUAGE sql STABLE SECURITY DEFINER, search_path '', no arguments, one
// SELECT of post_id/task_id/revision_of_post_id from editorial_post_internal
// JOIN editorial_posts, scoped to auth.uid() with the client role; no
// INSERT/UPDATE/DELETE/DML and no volatile call. EXECUTE only for
// authenticated. Accept exactly the SDK's no-argument POST on the fixed
// loopback endpoint: no query string, no hash, no credentials, body "{}".
export function isClientTaskLinksRead(method: string, raw: string, body: string | null): boolean {
  return method === "POST"
    && raw === `${CI_E2E_API_ORIGIN}/rest/v1/rpc/editorial_client_task_links`
    && body === "{}";
}

// tempo_de_trabalho_total(uuid, timestamptz, uuid) — the top-bar timer's month
// total (lerTotalDoMes in src/lib/cronometro/envio.ts), fired by the admin
// Realizado screen. Reviewed SQL in
// supabase/migrations/20260928090000_tempo_de_trabalho.sql: LANGUAGE sql
// STABLE SECURITY INVOKER, search_path '', one SELECT sum(segundos) from
// tempo_de_trabalho scoped to auth.uid() (RLS applies); no DML, no volatile
// call. EXECUTE only for authenticated/service_role. Accept exactly the body
// supabase-js serializes: { _client_id: uuid, _desde: toISOString(),
// _excluir: uuid | null }, in that key order, on the fixed loopback endpoint
// with no query string, hash or credentials.
const lowerUuid = (value: unknown): value is string => typeof value === "string"
  && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);

export function isWorkTimeTotalRead(method: string, raw: string, body: string | null): boolean {
  try {
    if (method !== "POST" || raw !== `${CI_E2E_API_ORIGIN}/rest/v1/rpc/tempo_de_trabalho_total` || !body) return false;
    const value: unknown = JSON.parse(body);
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    const args = value as Record<string, unknown>;
    return Object.keys(args).join(",") === "_client_id,_desde,_excluir"
      && lowerUuid(args._client_id)
      && iso(args._desde)
      && (args._excluir === null || lowerUuid(args._excluir))
      && body === JSON.stringify({ _client_id: args._client_id, _desde: args._desde, _excluir: args._excluir });
  } catch {
    return false;
  }
}

// Financeiro admin (/financeiro, AdminFinanceiro): no read RPC is called on
// load. financial_overview_v2, financial_cash_flow_v2 and
// financial_client_summaries_v2 belong to components/finance/FinanceV2.tsx,
// which no route mounts (Clients.tsx is not one of the captured screens), and
// the remaining finance RPCs are writes (expense_pagar, extra_salvar,
// financial_record_settlement...). Nothing is allowed for it: every RPC under
// /rest/v1/rpc/ not listed above stays blocked by network.ts.
