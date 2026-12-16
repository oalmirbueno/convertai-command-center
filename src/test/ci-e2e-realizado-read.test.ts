// @vitest-environment node
import { describe, expect, it } from "vitest";
import { createClient } from "@supabase/supabase-js";
import {
  isClientHistoryRead, isClientTaskLinksRead, isProductStateRead, isPublicationRealizedRead,
  isWorkTimeTotalRead,
} from "../../e2e/support/read-contract";

const origin = "http://127.0.0.1:54321";
const endpoint = `${origin}/rest/v1/rpc/editorial_publication_realized`;
// Lowercase hex letters on purpose: an all-digit UUID is unchanged by
// toUpperCase(), so the uppercase-rejection case would test nothing.
const publicationId = "2a4b6c8d-0e1f-4a2b-8c3d-4e5f6a7b8c9d";
const body = JSON.stringify({ _publication_id: publicationId });

type Contract = (method: string, raw: string, body: string | null) => boolean;

// Records what the SDK really sends, then answers like PostgREST would.
function recordingClient(contract: Contract, answer: unknown) {
  const requests: boolean[] = [];
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    requests.push(contract(request.method, request.url, request.method === "GET" ? null : await request.text()));
    return Response.json(answer);
  };
  return { requests, client: createClient(origin, "synthetic-test-key", { global: { fetch } }) };
}

describe("the isolated browser's exact publication-realized read contract", () => {
  it("uses an id that really changes under toUpperCase", () => {
    expect(publicationId.toUpperCase()).not.toBe(publicationId);
  });

  it("permits the reviewed single-UUID read on the exact local endpoint", () => {
    expect(isPublicationRealizedRead("POST", endpoint, body)).toBe(true);
  });

  it("permits the SDK's actual one-argument read", async () => {
    const { requests, client } = recordingClient(isPublicationRealizedRead,
      { publication_id: publicationId, realizado: null, motivo: "sem_dados" });

    const { error } = await client.rpc("editorial_publication_realized", { _publication_id: publicationId });

    expect(error).toBeNull();
    expect(requests).toEqual([true]);
  });

  it.each([
    "https://remote.supabase.co/rest/v1/rpc/editorial_publication_realized",
    "http://localhost:54321/rest/v1/rpc/editorial_publication_realized",
    "http://127.0.0.1:54322/rest/v1/rpc/editorial_publication_realized",
    "http://user:pass@127.0.0.1:54321/rest/v1/rpc/editorial_publication_realized",
    `${origin}/rest/v1/rpc/editorial_publication_set_realized`,
    `${origin}/rest/v1/rpc/decide_file_approval`,
    `${origin}/rest/v1/editorial_publications`,
    `${origin}/rest/v1/rpc/Editorial_Publication_Realized`,
    `${endpoint}/`,
    `${endpoint}?select=*`,
    `${endpoint}?_publication_id=eq.${publicationId}`,
    `${endpoint}#fragment`,
  ])("blocks different destination %s", (target) => {
    expect(isPublicationRealizedRead("POST", target, body)).toBe(false);
  });

  it.each(["GET", "PATCH", "DELETE", "PUT", "HEAD", "post"])("blocks method %s", (method) => {
    expect(isPublicationRealizedRead(method, endpoint, body)).toBe(false);
  });

  it.each([
    { _publication_id: publicationId, action: "write" },
    { _publication_id: publicationId, realizado: true },
    { _publication_id: publicationId.toUpperCase() },
    { _publication_id: "invalid" },
    { _publication_id: `${publicationId}'; delete from editorial_publications; --` },
    { _publication_id: null },
    { _publication_id: 1 },
    { _publication_id: [publicationId] },
    { _publication_id: { id: publicationId } },
    { publication_id: publicationId },
    {},
    [publicationId],
    [],
    null,
    publicationId,
  ])("rejects malformed or widened payload %#", (payload) => {
    expect(isPublicationRealizedRead("POST", endpoint, JSON.stringify(payload))).toBe(false);
  });

  it.each([
    `{ "_publication_id": "${publicationId}" }`,
    `{"_publication_id":"${publicationId}"}\n`,
    `{"_publication_id":"00000000-0000-4000-8000-000000000000","_publication_id":"${publicationId}"}`,
  ])("rejects a body that is not byte-for-byte the SDK serialization %#", (raw) => {
    expect(isPublicationRealizedRead("POST", endpoint, raw)).toBe(false);
  });

  it("rejects a missing, empty or invalid JSON body", () => {
    expect(isPublicationRealizedRead("POST", endpoint, null)).toBe(false);
    expect(isPublicationRealizedRead("POST", endpoint, "")).toBe(false);
    expect(isPublicationRealizedRead("POST", endpoint, "{")).toBe(false);
  });
});

// Client Agenda (/calendario as clientA): editorial_client_task_links(), a
// reviewed no-argument STABLE SELECT (see e2e/support/read-contract.ts).
describe("the isolated browser's exact client task-links read contract", () => {
  const links = `${origin}/rest/v1/rpc/editorial_client_task_links`;

  it("permits the reviewed no-argument read on the exact local endpoint", () => {
    expect(isClientTaskLinksRead("POST", links, "{}")).toBe(true);
  });

  it("permits the SDK's actual no-argument read (useEditorialClientTaskLinks)", async () => {
    const { requests, client } = recordingClient(isClientTaskLinksRead, []);

    const { error } = await client.rpc("editorial_client_task_links");

    expect(error).toBeNull();
    expect(requests).toEqual([true]);
  });

  it("blocks the SDK sending arguments or switching to GET", async () => {
    const withArgs = recordingClient(isClientTaskLinksRead, []);
    await withArgs.client.rpc("editorial_client_task_links", { _client_id: publicationId });
    expect(withArgs.requests).toEqual([false]);

    const viaGet = recordingClient(isClientTaskLinksRead, []);
    await viaGet.client.rpc("editorial_client_task_links", {}, { get: true });
    expect(viaGet.requests).toEqual([false]);
  });

  it.each([
    "https://remote.supabase.co/rest/v1/rpc/editorial_client_task_links",
    "http://localhost:54321/rest/v1/rpc/editorial_client_task_links",
    "http://[::1]:54321/rest/v1/rpc/editorial_client_task_links",
    "http://127.0.0.1:54322/rest/v1/rpc/editorial_client_task_links",
    "http://127.0.0.1:4173/rest/v1/rpc/editorial_client_task_links",
    "https://127.0.0.1:54321/rest/v1/rpc/editorial_client_task_links",
    "http://user:pass@127.0.0.1:54321/rest/v1/rpc/editorial_client_task_links",
    `${origin}/rest/v1/rpc/Editorial_Client_Task_Links`,
    `${origin}/rest/v1/rpc/editorial_client_task_links_v2`,
    `${origin}/rest/v1/rpc/editorial_post_internal`,
    `${origin}/rest/v1/editorial_post_internal`,
    `${origin}/rest/v1/rpc/editorial_client_task_links/`,
    `${origin}/rest/v1/rpc/editorial_client_task_links?select=*`,
    `${origin}/rest/v1/rpc/editorial_client_task_links?post_id=eq.${publicationId}`,
    `${origin}/rest/v1/rpc/editorial_client_task_links#fragment`,
    `${origin}/rest/v1/rpc/../rpc/editorial_client_task_links`,
    `${origin}/rest/v1/rpc/editorial_client_task_links%00`,
  ])("blocks different destination %s", (target) => {
    expect(isClientTaskLinksRead("POST", target, "{}")).toBe(false);
  });

  it.each(["GET", "HEAD", "PATCH", "DELETE", "PUT", "OPTIONS", "post"])("blocks method %s", (method) => {
    expect(isClientTaskLinksRead(method, links, "{}")).toBe(false);
  });

  it.each([
    null, "", "{ }", "{}\n", " {}", "[]", "null", "{",
    JSON.stringify({ _client_id: publicationId }),
    JSON.stringify({ post_id: publicationId }),
    JSON.stringify({ task_id: publicationId, delete: true }),
  ])("rejects any body other than the SDK's empty object %#", (raw) => {
    expect(isClientTaskLinksRead("POST", links, raw)).toBe(false);
  });

  it("does not open the other reviewed endpoints, and they do not open it", () => {
    expect(isClientTaskLinksRead("POST", `${origin}/rest/v1/rpc/produto_estado`, "{}")).toBe(false);
    expect(isClientTaskLinksRead("POST", endpoint, "{}")).toBe(false);
    expect(isProductStateRead("POST", links, "{}")).toBe(false);
    expect(isPublicationRealizedRead("POST", links, body)).toBe(false);
    expect(isClientHistoryRead("POST", links, "{}")).toBe(false);
  });
});

// Admin Realizado mounts the top-bar timer: tempo_de_trabalho_total, a
// reviewed STABLE SECURITY INVOKER SELECT (see e2e/support/read-contract.ts).
describe("the isolated browser's exact work-time total read contract", () => {
  const total = `${origin}/rest/v1/rpc/tempo_de_trabalho_total`;
  const clientId = "3b5c7d9e-1f20-4a3b-9c4d-5e6f7a8b9c0d";
  const excluir = "4c6d8e0f-2a31-4b4c-8d5e-6f7a8b9c0d1e";
  const desde = new Date(Date.UTC(2026, 11, 1, 3)).toISOString();
  const ok = (ex: string | null) => JSON.stringify({ _client_id: clientId, _desde: desde, _excluir: ex });

  it("permits the reviewed read with an excluded segment or null", () => {
    expect(isWorkTimeTotalRead("POST", total, ok(excluir))).toBe(true);
    expect(isWorkTimeTotalRead("POST", total, ok(null))).toBe(true);
  });

  it("permits the SDK's actual call shape (lerTotalDoMes)", async () => {
    for (const ex of [excluir, null]) {
      const { requests, client } = recordingClient(isWorkTimeTotalRead, 0);
      const { error } = await client.rpc("tempo_de_trabalho_total", {
        _client_id: clientId,
        _desde: new Date(Date.parse(desde)).toISOString(),
        _excluir: ex,
      });
      expect(error).toBeNull();
      expect(requests).toEqual([true]);
    }
  });

  it("blocks the SDK switching to GET", async () => {
    const viaGet = recordingClient(isWorkTimeTotalRead, 0);
    await viaGet.client.rpc("tempo_de_trabalho_total",
      { _client_id: clientId, _desde: desde, _excluir: null }, { get: true });
    expect(viaGet.requests).toEqual([false]);
  });

  it.each([
    "https://remote.supabase.co/rest/v1/rpc/tempo_de_trabalho_total",
    "http://localhost:54321/rest/v1/rpc/tempo_de_trabalho_total",
    "http://127.0.0.1:54322/rest/v1/rpc/tempo_de_trabalho_total",
    "http://127.0.0.1:4173/rest/v1/rpc/tempo_de_trabalho_total",
    "http://user:pass@127.0.0.1:54321/rest/v1/rpc/tempo_de_trabalho_total",
    `${origin}/rest/v1/rpc/tempo_de_trabalho_registrar`,
    `${origin}/rest/v1/rpc/Tempo_De_Trabalho_Total`,
    `${origin}/rest/v1/tempo_de_trabalho`,
    `${total}/`,
    `${total}?select=*`,
    `${total}?_client_id=eq.${clientId}`,
    `${total}#fragment`,
    `${total}%00`,
  ])("blocks different destination %s", (target) => {
    expect(isWorkTimeTotalRead("POST", target, ok(null))).toBe(false);
  });

  it.each(["GET", "HEAD", "PATCH", "DELETE", "PUT", "OPTIONS", "post"])("blocks method %s", (method) => {
    expect(isWorkTimeTotalRead(method, total, ok(null))).toBe(false);
  });

  it.each([
    { _client_id: clientId, _desde: desde },
    { _client_id: clientId, _desde: desde, _excluir: null, segundos: 1 },
    { _desde: desde, _client_id: clientId, _excluir: null },
    { _client_id: clientId.toUpperCase(), _desde: desde, _excluir: null },
    { _client_id: "invalid", _desde: desde, _excluir: null },
    { _client_id: null, _desde: desde, _excluir: null },
    { _client_id: clientId, _desde: null, _excluir: null },
    { _client_id: clientId, _desde: "2026-12-01", _excluir: null },
    { _client_id: clientId, _desde: "2026-12-01T03:00:00Z", _excluir: null },
    { _client_id: clientId, _desde: "2026-12-01T03:00:00.000+00:00", _excluir: null },
    { _client_id: clientId, _desde: "2026-02-30T03:00:00.000Z", _excluir: null },
    { _client_id: clientId, _desde: 1764558000000, _excluir: null },
    { _client_id: clientId, _desde: desde, _excluir: "invalid" },
    { _client_id: clientId, _desde: desde, _excluir: excluir.toUpperCase() },
    { _client_id: clientId, _desde: desde, _excluir: "" },
    { _client_id: clientId, _desde: desde, _excluir: [excluir] },
    { _client_id: `${clientId}'; delete from tempo_de_trabalho; --`, _desde: desde, _excluir: null },
    {}, [], null,
  ])("rejects malformed or widened payload %#", (payload) => {
    expect(isWorkTimeTotalRead("POST", total, JSON.stringify(payload))).toBe(false);
  });

  it.each([
    null, "", "{", "{}",
    ok(null).replace(":", ": "),
    `${ok(null)}\n`,
    ` ${ok(null)}`,
  ])("rejects a body that is not byte-for-byte the SDK serialization %#", (raw) => {
    expect(isWorkTimeTotalRead("POST", total, raw)).toBe(false);
  });

  it("does not open the other reviewed endpoints, and they do not open it", () => {
    expect(isWorkTimeTotalRead("POST", endpoint, ok(null))).toBe(false);
    expect(isWorkTimeTotalRead("POST", `${origin}/rest/v1/rpc/produto_estado`, ok(null))).toBe(false);
    expect(isProductStateRead("POST", total, "{}")).toBe(false);
    expect(isClientTaskLinksRead("POST", total, "{}")).toBe(false);
    expect(isPublicationRealizedRead("POST", total, body)).toBe(false);
    expect(isClientHistoryRead("POST", total, ok(null))).toBe(false);
  });
});

// Financeiro admin calls no read RPC on load; nothing was unblocked for it.
describe("finance RPCs stay outside every read contract", () => {
  const contracts: Contract[] = [
    isClientHistoryRead, isClientTaskLinksRead, isProductStateRead, isPublicationRealizedRead,
    isWorkTimeTotalRead,
  ];

  it.each([
    "financial_overview_v2",
    "financial_cash_flow_v2",
    "financial_client_summaries_v2",
    "financial_generate_competence",
    "financial_record_settlement",
    "expense_pagar",
    "extra_salvar",
  ])("blocks %s for every reviewed contract", (rpc) => {
    const target = `${origin}/rest/v1/rpc/${rpc}`;
    for (const contract of contracts) {
      for (const raw of ["{}", JSON.stringify({ p_mode: "realizado", p_competence: "2026-12-01" })]) {
        expect(contract("POST", target, raw)).toBe(false);
      }
      expect(contract("GET", target, null)).toBe(false);
    }
  });
});
