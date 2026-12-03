import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Contrato das métricas do MCP, executado com dados fictícios: cada conta com a
 * própria série, semana corrente fora da comparação, alcance sem invenção.
 */

type Linha = Record<string, unknown>;
const banco: Record<string, Linha[]> = {};

function consulta(tabela: string) {
  const filtros: Array<(l: Linha) => boolean> = [];
  const ordens: Array<{ col: string; asc: boolean }> = [];
  let de = 0;
  let ate = Infinity;
  const b = {
    select: () => b,
    eq(c: string, v: unknown) { filtros.push((l) => l[c] === v); return b; },
    in(c: string, vs: unknown[]) { filtros.push((l) => vs.includes(l[c])); return b; },
    gte(c: string, v: string) { filtros.push((l) => String(l[c]) >= v); return b; },
    lte(c: string, v: string) { filtros.push((l) => String(l[c]) <= v); return b; },
    order(col: string, o?: { ascending?: boolean }) { ordens.push({ col, asc: o?.ascending !== false }); return b; },
    limit(n: number) { de = 0; ate = n - 1; return b; },
    range(x: number, y: number) { de = x; ate = y; return b; },
    then(ok: (r: { data: Linha[]; error: null }) => unknown, falha?: (e: unknown) => unknown) {
      const linhas = (banco[tabela] ?? []).filter((l) => filtros.every((f) => f(l))).sort((x, y) => {
        for (const { col, asc } of ordens) {
          const c = String(x[col]).localeCompare(String(y[col]));
          if (c) return asc ? c : -c;
        }
        return 0;
      });
      return Promise.resolve({ data: linhas.slice(de, ate + 1), error: null }).then(ok, falha);
    },
  };
  return b;
}

vi.mock("../../supabase/functions/mcp-server/modulos/aceleriq-read-services.ts", () => ({
  db: () => ({ from: consulta, rpc: async () => ({ data: null, error: null }) }),
  isUuid: (v: unknown) => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v),
  READ_LIMITS: { maxPageSize: 500 },
}));

import { listAdsPerformance, listSocialMetrics, MAX_LINHAS_SEMANAIS } from "../../supabase/functions/mcp-server/modulos/aceleriq-metrics-services";
import { segundaCorrente, somarDias } from "../../supabase/functions/_shared/semana-brasilia";

const CLIENTE = "00000000-0000-4000-8000-000000000001";
const OUTRO = "00000000-0000-4000-8000-000000000002";
// Quinta, 03/12/2026. Semana corrente: 30/11. Encerradas: 23/11 e 16/11.
const AGORA = new Date("2026-12-03T15:00:00Z");

const semana = (conta: string, inicio: string, extra: Linha = {}): Linha => ({
  client_id: CLIENTE, platform: "instagram", external_account_id: conta,
  week_start: inicio, week_end: somarDias(inicio, 6), captured_at: "2026-12-01T00:00:00Z",
  followers: 100, media_count: 1, reach: 100, profile_views: 1, accounts_engaged: 1, total_interactions: 10, ...extra,
});
const ler = (linhas: Linha[], opts: { client_id?: string; weeks?: number } = { client_id: CLIENTE }, agora = AGORA) => {
  banco.social_metrics_weekly = linhas;
  return listSocialMetrics(opts, agora);
};

beforeEach(() => { for (const k of Object.keys(banco)) delete banco[k]; });
afterEach(() => { vi.useRealTimers(); });

describe("semanas do Instagram por conta", () => {
  it("uma conta: compara as duas encerradas e deixa a corrente de fora", async () => {
    const r = await ler([
      semana("a", "2026-11-30", { followers: 999, reach: 1 }),
      semana("a", "2026-11-23", { followers: 110, reach: 80 }),
      semana("a", "2026-11-16"),
    ]);
    expect(r.compared_weeks).toEqual({ current: "2026-11-23", previous: "2026-11-16" });
    expect(r.change_pct).toEqual({ followers: 10, reach: -20, total_interactions: 0 });
    expect(r.by_account[0].change_pct).toEqual(r.change_pct);
    expect(r.partial).toBe(true);
    expect(r.by_account[0].partial).toBe(true);
    expect(r.weeks.map((l) => l.partial)).toEqual([true, false, false]);
    expect(r.latest).toMatchObject({ week_start: "2026-11-30", partial: true });
  });

  it("várias contas na mesma semana não se misturam e o topo fica sem número global", async () => {
    const r = await ler([
      semana("a", "2026-11-23", { followers: 200 }), semana("a", "2026-11-16"),
      semana("b", "2026-11-23", { followers: 50 }), semana("b", "2026-11-16"),
    ]);
    expect(r.latest).toBeNull();
    expect(r.change_pct).toEqual({ followers: null, reach: null, total_interactions: null });
    const pct = Object.fromEntries(r.by_account.map((c) => [c.external_account_id, c.change_pct.followers]));
    expect(pct).toEqual({ a: 100, b: -50 });
    expect(r.by_account.every((c) => c.weeks.every((l) => l.external_account_id === c.external_account_id))).toBe(true);
  });

  it("weeks limita semanas por conta, sem deixar perfil de fora, e ainda compara", async () => {
    const linhas = ["a", "b", "c"].flatMap((c) => ["2026-11-30", "2026-11-23", "2026-11-16", "2026-11-09"].map((s) => semana(c, s)));
    const r = await ler(linhas, { client_id: CLIENTE, weeks: 1 });
    expect(r.weeks.map((l) => [l.external_account_id, l.week_start])).toEqual([["a", "2026-11-30"], ["b", "2026-11-30"], ["c", "2026-11-30"]]);
    expect(r.by_account.map((c) => c.change_pct.reach)).toEqual([0, 0, 0]);
    expect(r.limits).toEqual({ weeks_per_account: 1, max_rows: MAX_LINHAS_SEMANAIS, truncated: false });
  });

  it("respeita o cliente pedido; a mesma conta em dois clientes fica em dois grupos", async () => {
    const linhas = [semana("a", "2026-11-23"), semana("a", "2026-11-23", { client_id: OUTRO })];
    expect((await ler(linhas)).weeks.every((l) => l.client_id === CLIENTE)).toBe(true);
    expect((await ler(linhas, {})).by_account.map((c) => c.client_id).sort()).toEqual([CLIENTE, OUTRO]);
    await expect(ler([], { client_id: "x" })).rejects.toThrow("client_id must be a UUID");
  });

  it.each([
    ["falta a última encerrada", ["2026-11-16", "2026-11-09"]],
    ["falta a anterior", ["2026-11-23", "2026-11-09"]],
    ["só há semanas velhas", ["2026-11-09", "2026-11-02"]],
  ])("%s: não busca valor mais antigo", async (_nome, inicios) => {
    const r = await ler(inicios.map((s, i) => semana("a", s, { followers: 100 + i })));
    expect(r.change_pct).toEqual({ followers: null, reach: null, total_interactions: null });
  });

  it("datas adjacentes que não são segunda a domingo não entram na comparação", async () => {
    const r = await ler([
      semana("a", "2026-11-24"), semana("a", "2026-11-23", { week_end: "2026-11-28" }),
      semana("a", "2026-11-16"), semana("a", "2026-11-17"),
    ]);
    expect(r.change_pct.followers).toBeNull();
  });

  it("null e campo ausente continuam null, zero é zero, base zero não tem percentual", async () => {
    const atual = semana("a", "2026-11-23", { followers: null, reach: 0, total_interactions: 5 });
    delete atual.profile_views;
    const r = await ler([
      atual,
      semana("a", "2026-11-16", { total_interactions: 0 }),
      semana("a", "2026-11-09", { followers: 10, total_interactions: 10 }),
    ]);
    expect(r.latest).toMatchObject({ followers: null, reach: 0, profile_views: null });
    expect(r.change_pct).toEqual({ followers: null, reach: -100, total_interactions: null });
  });

  it("a virada da semana segue Brasília, não UTC", async () => {
    // 02:59Z de segunda ainda é domingo em Brasília; 03:00Z já é segunda.
    expect(segundaCorrente(new Date("2026-11-30T02:59:59Z"))).toBe("2026-11-23");
    expect(segundaCorrente(new Date("2026-11-30T03:00:00Z"))).toBe("2026-11-30");
    const linhas = [semana("a", "2026-11-23", { followers: 110 }), semana("a", "2026-11-16"), semana("a", "2026-11-09")];
    expect((await ler(linhas, undefined, new Date("2026-11-30T02:59:59Z"))).change_pct.followers).toBe(0);
    expect((await ler(linhas, undefined, new Date("2026-11-30T03:00:00Z"))).change_pct.followers).toBe(10);
  });

  it("o domingo fecha às 03:00Z: retrato capturado no domingo é parcial e não entra na comparação", async () => {
    const com = (captured_at: string) => ler([semana("a", "2026-11-23", { followers: 110, captured_at }), semana("a", "2026-11-16")]);
    const domingo = await com("2026-11-30T02:59:59Z");
    expect(domingo.weeks[0]).toMatchObject({ partial: true, coverage: "capturada_antes_do_fim", followers: 110 });
    expect(domingo.change_pct).toEqual({ followers: null, reach: null, total_interactions: null });
    expect(domingo.coverage_note).toContain("captured_at");
    const segunda = await com("2026-11-30T03:00:00Z");
    expect(segunda.weeks[0]).toMatchObject({ partial: false, coverage: "nao_confirmada" });
    expect(segunda.change_pct.followers).toBe(10);
  });

  it("lê mais de uma página e avisa quando chega ao teto", async () => {
    const contas = (n: number) => Array.from({ length: n }, (_, i) => semana(`c${String(i).padStart(4, "0")}`, "2026-11-23"));
    const r = await ler(contas(501), {});
    expect(r.weeks).toHaveLength(501);
    expect(r.limits.truncated).toBe(false);
    const cheio = await ler(contas(MAX_LINHAS_SEMANAIS + 1), {});
    expect(cheio.weeks).toHaveLength(MAX_LINHAS_SEMANAIS);
    expect(cheio.limits.truncated).toBe(true);
  });

  it("sem dado nenhum devolve vazio, sem zero inventado", async () => {
    const r = await ler([]);
    expect(r).toMatchObject({ weeks: [], latest: null, by_account: [], partial: false });
    expect(r.change_pct).toEqual({ followers: null, reach: null, total_interactions: null });
  });
});

describe("alcance do Meta Ads", () => {
  const dia = (campanha: string, day: string, extra: Linha = {}): Linha => ({
    client_id: CLIENTE, campaign_id: campanha, campaign_name: campanha, objective: "OUTCOME_LEADS", day,
    spend: 10, impressions: 100, reach: 50, link_clicks: 2,
    actions: [{ action_type: "lead", value: "1" }, { action_type: "purchase", value: "1" }],
    action_values: [{ action_type: "purchase", value: "30" }], ...extra,
  });
  const rodar = async (linhas: Linha[], days: number) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(AGORA);
    banco.ads_campaign_daily = linhas;
    return listAdsPerformance({ client_id: CLIENTE, days });
  };

  it("período de vários dias: reach null, pico à parte, dia original e totais preservados", async () => {
    const r = await rodar([dia("x", "2026-12-03", { reach: 70 }), dia("x", "2026-12-02")], 7);
    expect(r.by_campaign[0]).toMatchObject({
      reach: null, maior_alcance_em_um_dia: 70, spend: 20, impressions: 200, link_clicks: 4,
      results_by_type: { lead: 2, purchase: 2 },
      sales: { registered: 0, tracked: 2, total: 2, revenue: 60, cost_per_sale: 10 },
    });
    expect(r.daily.map((l) => l.reach)).toEqual([70, 50]);
    expect(r.totals).toEqual({ spend: 20, campaigns: 1 });
  });

  it("um dia só de dado num período maior não vira alcance do período", async () => {
    const r = await rodar([dia("x", "2026-12-03")], 7);
    expect(r.by_campaign[0]).toMatchObject({ reach: null, maior_alcance_em_um_dia: 50 });
  });

  it("um dia só também não tem total oficial; since segue a janela de days", async () => {
    const r = await rodar([dia("x", "2026-12-03", { reach: 0 }), dia("x", "2026-12-02")], 1);
    expect(r).toMatchObject({ since: "2026-12-03", period_days: 1 });
    expect(r.daily).toHaveLength(1);
    expect(r.by_campaign[0]).toMatchObject({ reach: null, maior_alcance_em_um_dia: 0 });
  });

  it("no teto de 500 linhas o pico some, os totais ficam e o corte é avisado", async () => {
    const linhas = (n: number) => Array.from({ length: n }, (_, i) => dia(`c${i}`, "2026-12-03"));
    const inteira = await rodar(linhas(499), 7);
    expect(inteira.limits).toEqual({ max_daily_rows: 500, daily_truncated: false });
    expect(inteira.by_campaign[0].maior_alcance_em_um_dia).toBe(50);
    const cortada = await rodar(linhas(501), 7);
    expect(cortada.limits.daily_truncated).toBe(true);
    expect(cortada.by_campaign.every((c) => c.maior_alcance_em_um_dia === null && c.spend === 10)).toBe(true);
  });

  it("a mesma campanha em dois vínculos no dia não tem métrica única", async () => {
    const r = await rodar([dia("x", "2026-12-03"), dia("x", "2026-12-03", { reach: 60 })], 1);
    expect(r.by_campaign[0].reach).toBeNull();
  });

  it("sem alcance fica null; zero continua zero", async () => {
    const r = await rodar([
      dia("sem", "2026-12-03", { reach: null }), dia("sem", "2026-12-02", { reach: null }),
      dia("zero", "2026-12-03", { reach: 0 }), dia("zero", "2026-12-02", { reach: 0 }),
      dia("falta", "2026-12-03", { reach: 70 }), dia("falta", "2026-12-02", { reach: null }),
    ], 7);
    const pico = Object.fromEntries(r.by_campaign.map((c) => [c.campaign_id, c.maior_alcance_em_um_dia]));
    expect(pico).toEqual({ sem: null, zero: 0, falta: null });
  });
});
