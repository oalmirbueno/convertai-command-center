import { createClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  listAdsCampaigns,
  listAdsCreatives,
  listAdsPerformance,
} from "../../supabase/functions/mcp-server/modulos/aceleriq-metrics-services.ts";

/**
 * Incidente 30/11/2026: conta Meta Ads inativada em external_accounts seguia
 * aparecendo nos relatórios correntes do MCP. Aqui roda o módulo real com o
 * supabase-js real; só o fetch é falso. O teste confere o que vai na URL e,
 * com um cliente que tem uma conta ativa e outra inativa, o que sai. A
 * semântica do !inner no PostgREST é provada no Preview, não aqui.
 */

const estado = vi.hoisted(() => ({ cliente: null as unknown }));
vi.mock("../../supabase/functions/mcp-server/modulos/aceleriq-read-services.ts", () => ({
  db: () => estado.cliente,
  isUuid: (v: unknown) => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v),
  READ_LIMITS: { maxPageSize: 200 },
}));

type Row = Record<string, unknown>;
const CLIENTE = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ATIVA = "11111111-1111-4111-8111-111111111111";
const INATIVA = "22222222-2222-4222-8222-222222222222";
const EMBED = "external_accounts!external_account_id!inner()";
const hoje = new Date().toISOString().slice(0, 10);

const contas: Row[] = [
  { id: ATIVA, client_id: CLIENTE, platform: "meta_ads", status: "active", external_id: "111", display_name: "Ativa" },
  { id: INATIVA, client_id: CLIENTE, platform: "meta_ads", status: "inactive", external_id: "222", display_name: "Fora" },
];
const tabelas: Record<string, Row[]> = {
  external_accounts: contas,
  ads_account_snapshot: [],
  ads_campaigns: [
    { client_id: CLIENTE, external_account_id: INATIVA, campaign_id: "c-fora", name: "Fora", effective_status: "ACTIVE" },
    { client_id: CLIENTE, external_account_id: ATIVA, campaign_id: "c-ativa", name: "Ativa", effective_status: "ACTIVE" },
    { client_id: CLIENTE, external_account_id: ATIVA, campaign_id: "c-pausada", name: "Pausada", effective_status: "PAUSED" },
  ],
  ads_campaign_daily: [
    { client_id: CLIENTE, external_account_id: INATIVA, campaign_id: "c-fora", day: hoje, spend: 900, impressions: 9000, reach: 900, link_clicks: 90, actions: [] },
    { client_id: CLIENTE, external_account_id: ATIVA, campaign_id: "c-ativa", day: hoje, spend: 100, impressions: 1000, reach: 100, link_clicks: 10, actions: [] },
  ],
  ads_sales: [
    { client_id: CLIENTE, sold_at: hoje, campaign_id: "c-fora", channel: "whatsapp", quantity: 1, value: 50 },
    { client_id: CLIENTE, sold_at: hoje, campaign_id: null, channel: "balcao", quantity: 1, value: 30 },
  ],
  ads_creatives: [
    { client_id: CLIENTE, external_account_id: INATIVA, ad_id: "ad-fora", ad_name: "Peça fora", campaign_id: "c-fora" },
    { client_id: CLIENTE, external_account_id: ATIVA, ad_id: "ad-ativa", ad_name: "Peça ativa", campaign_id: "c-ativa" },
  ],
  ads_creative_daily: [
    { client_id: CLIENTE, external_account_id: INATIVA, ad_id: "ad-fora", day: hoje, spend: 700, impressions: 7000, clicks: 70, link_clicks: 7, reach: 700 },
    { client_id: CLIENTE, external_account_id: ATIVA, ad_id: "ad-ativa", day: hoje, spend: 40, impressions: 400, clicks: 4, link_clicks: 2, reach: 40 },
  ],
};

let pedidos: URL[] = [];
let fetchAtual: (...args: Parameters<typeof fetch>) => Promise<Response>;
const pedidoDe = (tabela: string) => pedidos.find((u) => u.pathname.endsWith(`/rest/v1/${tabela}`))!;

/**
 * Só os filtros eq.* (colunas da linha ou da conta embutida); ordem, limite e
 * datas ficam com o banco real. As linhas não trazem chave da conta: embed vazio.
 */
function responder(url: URL): Row[] {
  let linhas = tabelas[url.pathname.split("/").pop()!] ?? [];
  for (const [chave, valor] of url.searchParams) {
    if (!valor.startsWith("eq.")) continue;
    const esperado = valor.slice(3);
    linhas = linhas.filter((l) => {
      const alvo = chave.startsWith("external_accounts.")
        ? contas.find((c) => c.id === l.external_account_id)?.[chave.split(".")[1]]
        : l[chave];
      return String(alvo) === esperado;
    });
  }
  return linhas;
}

beforeEach(() => {
  pedidos = [];
  fetchAtual = vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    pedidos.push(url);
    return new Response(JSON.stringify(responder(url)), { status: 200, headers: { "Content-Type": "application/json" } });
  });
  // Um cliente só no arquivo (evita o aviso de vários GoTrueClient); o fetch de cada teste vem de fetchAtual.
  estado.cliente ??= createClient("https://teste.supabase.co", "anon-teste", {
    global: { fetch: (...args: Parameters<typeof fetch>) => fetchAtual(...args) },
    auth: { persistSession: false, autoRefreshToken: false },
  });
});

function exigeContaAtivaAntesDoLimite(url: URL) {
  expect(url.searchParams.get("select")).toContain(EMBED);
  expect(url.searchParams.get("external_accounts.platform")).toBe("eq.meta_ads");
  expect(url.searchParams.get("external_accounts.status")).toBe("eq.active");
  expect(url.searchParams.get("client_id")).toBe(`eq.${CLIENTE}`);
  expect(url.searchParams.get("limit")).toBe("200");
}

describe("MCP Meta Ads: só a conta ativa entra no relatório corrente", () => {
  it("campanhas: filtro da conta na URL, a inativa do mesmo cliente fica de fora", async () => {
    const r = await listAdsCampaigns({ client_id: CLIENTE });
    exigeContaAtivaAntesDoLimite(pedidoDe("ads_campaigns"));
    expect(pedidoDe("ads_campaigns").searchParams.get("order")).toBe("updated_at.desc");
    const campanhas = r.campaigns as Row[];
    expect(campanhas.map((c) => c.campaign_id)).toEqual(["c-ativa", "c-pausada"]);
    expect(Object.keys(campanhas[0])).not.toContain("external_accounts");
    expect(((r.coleta as Row).contas as Row[]).map((c) => c.conta)).toEqual(["111"]);
  });

  it("only_active continua sendo o effective_status da campanha", async () => {
    const r = await listAdsCampaigns({ client_id: CLIENTE, only_active: true });
    expect(pedidoDe("ads_campaigns").searchParams.get("effective_status")).toBe("eq.ACTIVE");
    expect((r.campaigns as Row[]).map((c) => c.campaign_id)).toEqual(["c-ativa"]);
  });

  it("desempenho: dia e totais só da conta ativa; vendas manuais sem filtro de conta", async () => {
    const r = await listAdsPerformance({ client_id: CLIENTE, days: 30 });
    exigeContaAtivaAntesDoLimite(pedidoDe("ads_campaign_daily"));
    const vendas = pedidoDe("ads_sales");
    expect(vendas.searchParams.get("select")).not.toContain("external_accounts");
    expect(vendas.searchParams.has("external_accounts.status")).toBe(false);

    expect((r.daily as Row[]).map((d) => d.campaign_id)).toEqual(["c-ativa"]);
    expect((r.by_campaign as Row[]).map((c) => c.campaign_id)).toEqual(["c-ativa"]);
    expect((r.totals as Row).spend).toBe(100);
    const sales = r.sales as Row;
    expect(sales.registered).toBe(2);
    expect((sales.items as Row[]).length).toBe(2);
    expect(sales.revenue).toBe(80);
  });

  it("criativos: ficha e números passam pelo mesmo filtro da conta", async () => {
    const r = await listAdsCreatives({ client_id: CLIENTE, days: 30 });
    exigeContaAtivaAntesDoLimite(pedidoDe("ads_creatives"));
    exigeContaAtivaAntesDoLimite(pedidoDe("ads_creative_daily"));
    expect((r.pecas as Row[]).map((p) => p.ad_id)).toEqual(["ad-ativa"]);
    expect(r.total_de_pecas).toBe(1);
    expect((r.pecas as Row[])[0]).toMatchObject({ gasto: 40, dias_com_dado: 1 });
    expect((r.maiores_gastos as Row[]).map((p) => p.ad_id)).toEqual(["ad-ativa"]);
  });
});
