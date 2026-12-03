import { createElement as h } from "react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { ModuleKind, ScriptTarget, transpileModule } from "typescript";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dataEmBrasilia, semConfirmacao } from "@/lib/leituraDeAnuncios";

/** Só dados inventados. A regra em si é provada no pgTAP; aqui, quem lê as views. */
const A = "00000000-0000-4000-8000-00000000000a";
const C1 = "00000000-0000-4000-8000-0000000000c1";
const C2 = "00000000-0000-4000-8000-0000000000c2";
const ler = (caminho: string) => readFileSync(resolve(__dirname, "../..", caminho), "utf8");

type Linha = Record<string, any>;
type Pedido = { tabela: string; passos: Array<[string, unknown[]]> };

/** Banco falso que aplica eq, neq, in, gte, order e limit de verdade. */
function bancoFalso(tabelas: Record<string, Linha[]>, pedidos: Pedido[] = []) {
  return {
    from(tabela: string) {
      let linhas = [...(tabelas[tabela] ?? [])];
      const pedido: Pedido = { tabela, passos: [] };
      pedidos.push(pedido);
      let ordem: { campo: string; asc: boolean } | null = null;
      let teto = Infinity;
      const q: any = {};
      const passo = (nome: string, f: (...a: any[]) => void) => {
        q[nome] = (...a: any[]) => { pedido.passos.push([nome, a]); f(...a); return q; };
      };
      passo("select", () => {});
      passo("eq", (c, v) => { linhas = linhas.filter((l) => l[c] === v); });
      passo("neq", (c, v) => { linhas = linhas.filter((l) => l[c] !== v); });
      passo("in", (c, v) => { linhas = linhas.filter((l) => v.includes(l[c])); });
      passo("gte", (c, v) => { linhas = linhas.filter((l) => l[c] >= v); });
      passo("order", (c, o) => { ordem = ordem ?? { campo: c, asc: o?.ascending !== false }; });
      passo("limit", (n) => { teto = n; });
      q.then = (ok: any, erro: any) => {
        const o = ordem;
        if (o) linhas.sort((x, y) => (x[o.campo] > y[o.campo] ? 1 : -1) * (o.asc ? 1 : -1));
        return Promise.resolve({ data: linhas.slice(0, teto), error: null }).then(ok, erro);
      };
      return q;
    },
    rpc: async () => ({ data: null, error: null }),
  };
}

function mcp(tabelas: Record<string, Linha[]>, pedidos: Pedido[] = []) {
  const js = transpileModule(ler("supabase/functions/mcp-server/modulos/aceleriq-metrics-services.ts"), {
    compilerOptions: { module: ModuleKind.CommonJS, target: ScriptTarget.ES2022 },
  }).outputText;
  const exp: Record<string, any> = {};
  new Function("exports", "require", js)(exp, () => ({ db: () => bancoFalso(tabelas, pedidos), isUuid: () => true, READ_LIMITS: { maxPageSize: 1 } }));
  return exp;
}

describe("MCP: campanhas e desempenho", () => {
  const agora = new Date().toISOString();
  const campanha = (extra: Linha) => ({ client_id: A, external_account_id: C1, effective_status: "ACTIVE", updated_at: agora, ...extra });

  it("only_active usa a confirmação do banco e filtra antes do limite", async () => {
    const pedidos: Pedido[] = [];
    const m = mcp({
      ads_campaigns_leitura: [
        // A mais recente não está confirmada: com o filtro depois do limite, sobraria zero.
        campanha({ campaign_id: "sintetica-recusada", updated_at: "2099-01-02", ativa_confirmada: false }),
        campanha({ campaign_id: "sintetica-boa", updated_at: "2099-01-01", ativa_confirmada: true }),
      ],
    }, pedidos);
    const r = await m.listAdsCampaigns({ client_id: A, only_active: true });
    expect(r.campaigns.map((c: Linha) => c.campaign_id)).toEqual(["sintetica-boa"]);
    const todas = await m.listAdsCampaigns({ client_id: A });
    expect(todas.campaigns[0]).toMatchObject({ campaign_id: "sintetica-recusada", effective_status: "ACTIVE" });
    expect(pedidos.map((p) => p.tabela)).not.toContain("ads_campaigns");
  });

  it("conta desligada avisa à parte e o erro recente aparece como recusa", async () => {
    const m = mcp({
      ads_contas_leitura: [
        { external_account_id: C1, client_id: A, external_id: "900001", display_name: "Conta 1", estado: "leitura_recusada", ultima_coleta_em: agora, ultima_tentativa_em: agora },
        { external_account_id: C2, client_id: A, external_id: "900002", display_name: "Conta 2", estado: "coleta_desligada", ultima_coleta_em: null },
      ],
      ads_account_snapshot: [{ external_account_id: C1, client_id: A, erro: "erro sintetico", saldo_disponivel: 1, currency: "BRL", account_status: 1 }],
    });
    const r = await m.coletaDasContas(A);
    expect(r.contas).toHaveLength(1);
    expect(r.contas[0]).toMatchObject({ conta: "900001", atrasada: false, estado: "leitura_recusada", erro: "erro sintetico", moeda: "BRL" });
    expect(r.contas[0]).not.toHaveProperty("external_account_id");
    expect(r.contas_desligadas).toEqual([{ client_id: A, estado: "coleta_desligada", coletado_em: null }]);
    expect(Object.keys(r)).toEqual(expect.arrayContaining(["cadencia", "contas", "alguma_atrasada"]));
  });

  it("a ficha de saldo de outro cliente não é usada", async () => {
    const m = mcp({
      ads_contas_leitura: [{ external_account_id: C1, client_id: A, estado: "sem_coleta", ultima_coleta_em: null }],
      ads_account_snapshot: [{ external_account_id: C1, client_id: "outro", erro: "x", saldo_disponivel: 9 }],
    });
    expect((await m.coletaDasContas(A)).contas[0]).toMatchObject({ saldo_disponivel: null, erro: null, atrasada: true });
  });

  it("agrupa por cliente e campanha: a venda manual entra uma vez e não cruza cliente", async () => {
    const js = ler("supabase/functions/mcp-server/modulos/aceleriq-metrics-services.ts");
    const hoje = new Date().toISOString().slice(0, 10);
    const exp: Record<string, any> = {};
    const saida = transpileModule(js, { compilerOptions: { module: ModuleKind.CommonJS, target: ScriptTarget.ES2022 } }).outputText;
    const tabelas = {
      ads_campaign_daily_leitura: [
        { client_id: A, external_account_id: C1, campaign_id: "sintetica", day: hoje, spend: 10, actions: [], action_values: [] },
        { client_id: A, external_account_id: C2, campaign_id: "sintetica", day: hoje, spend: 5, actions: [], action_values: [] },
        { client_id: "cliente-b", external_account_id: "conta-b", campaign_id: "sintetica", day: hoje, spend: 2, actions: [], action_values: [] },
      ],
      ads_sales: [{ client_id: A, campaign_id: "sintetica", sold_at: hoje, quantity: 1, value: 100 }],
    };
    new Function("exports", "require", saida)(exp, () => ({ db: () => bancoFalso(tabelas), isUuid: () => true, READ_LIMITS: { maxPageSize: 50 } }));
    const r = await exp.listAdsPerformance({ days: 7 });
    expect(r.by_campaign.map((c: Linha) => [c.client_id, c.spend, c.sales.registered])).toEqual([[A, 15, 1], ["cliente-b", 2, 0]]);
    expect(r.by_campaign[0]).not.toHaveProperty("external_account_id");
    expect(r.totals.spend).toBe(17);
    expect(r.sales).toMatchObject({ total: 1, revenue: 100 });
  });
});

describe("textos da leitura", () => {
  it("data em Brasília, qualquer que seja o fuso", () => {
    expect(dataEmBrasilia("2026-01-02T02:30:00Z")).toBe("01/01/2026 às 23:30");
    expect(dataEmBrasilia(null)).toBeNull();
    expect(dataEmBrasilia("sem data")).toBeNull();
  });

  it("só ACTIVE não terminada e sem confirmação entra no aviso", () => {
    const base = { campaign_id: "x", client_id: A, external_account_id: C1, name: "x", effective_status: "ACTIVE", updated_at: null };
    const lista = [base, { ...base, ativa_confirmada: true }, { ...base, effective_status: "PAUSED" }, { ...base, stop_time: "2020-01-01T00:00:00Z" }];
    expect(semConfirmacao(lista, Date.now())).toEqual([base]);
  });
});

const mock = vi.hoisted(() => ({ tabelas: {} as Record<string, any[]> }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (t: string) => bancoFalso(mock.tabelas).from(t) } }));
vi.mock("@/components/admin/LogoDoCliente", () => ({ default: () => null, useIdentidadesDosClientes: () => ({ data: new Map() }) }));
import CampanhasAtivas from "@/components/ads/CampanhasAtivas";

describe("Campanhas ativas", () => {
  afterEach(() => cleanup());
  beforeEach(() => {
    mock.tabelas = {};
  });
  const montar = (props: Record<string, unknown>) => render(
    h(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) }, h(CampanhasAtivas, props as never)),
  );
  const campanha = (conta: string, id: string, confirmada: boolean) => ({
    client_id: A, external_account_id: conta, campaign_id: id, name: id, effective_status: "ACTIVE", objective: null,
    daily_budget: null, lifetime_budget: null, stop_time: null, updated_at: "2026-01-02T02:30:00Z", ativa_confirmada: confirmada,
  });

  it("conta só as confirmadas e mostra motivo, data e último status visto", async () => {
    mock.tabelas = {
      ads_campaigns_leitura: [campanha(C1, "sintetica-boa", true), campanha(C2, "sintetica-recusada", false)],
      ads_campaign_daily_leitura: [],
      ads_contas_leitura: [
        { external_account_id: C1, client_id: A, external_id: "1", display_name: "Conta 1", estado: "valida", ultima_coleta_em: "2026-01-02T02:30:00Z" },
        { external_account_id: C2, client_id: A, external_id: "2", display_name: "Conta 2", estado: "leitura_recusada", ultima_coleta_em: "2026-01-02T02:30:00Z", erro: "segredo cru" },
      ],
    };
    const { container } = montar({ clientId: A });
    await waitFor(() => expect(container.textContent).toContain("1 campanha ativa"));
    expect(container.textContent).toContain("Leitura válida");
    expect(container.textContent).toContain("A última tentativa de coleta falhou.");
    expect(container.textContent).not.toContain("A Meta recusou");
    expect(container.textContent).toContain("Última coleta válida em 01/01/2026 às 23:30 (Brasília).");
    expect(container.textContent).toContain("sintetica-recusada: último status visto Ativa em 01/01/2026 às 23:30 (Brasília).");
    expect(container.textContent).not.toContain("segredo cru");
  });

  it("conta desligada avisa mesmo sem nenhuma campanha", async () => {
    mock.tabelas = { ads_contas_leitura: [{ external_account_id: C1, client_id: A, external_id: "1", display_name: "Conta 1", estado: "coleta_desligada", ultima_coleta_em: null }] };
    const { container } = montar({ clientId: A });
    await waitFor(() => expect(container.textContent).toContain("Coleta desligada"));
    expect(container.textContent).toContain("0 campanhas ativas");
    expect(container.textContent).toContain("Nenhuma coleta válida registrada.");
    expect(container.textContent).toContain("Conta de anúncios desligada");
    expect(container.textContent).not.toContain("Conta 1");
  });

  it("a tela não busca o número externo da conta, e quem rotula status relê a cada 60 s", () => {
    expect(ler("src/components/ads/CampanhasAtivas.tsx")).not.toContain("external_id,");
    const hooks = ler("src/hooks/useAdsMetrics.ts");
    expect(hooks.slice(hooks.indexOf("function useAdsCampaigns"), hooks.indexOf("function useAdsDaily"))).toContain("refetchInterval: 60_000");
    const hoje = ler("src/pages/AnunciosHoje.tsx");
    expect(hoje.slice(hoje.indexOf("function useCampanhasDaMesaAds"), hoje.indexOf("function EsqueletoDosNumeros")).split("refetchInterval: 60_000")).toHaveLength(3);
  });
});

describe("a migration só cria a capacidade", () => {
  const sql = ler("supabase/migrations/20261203132531_ads_exclusao_e_frescor_leitura.sql").replace(/--[^\n]*/g, "");
  it("sem regra embutida, sem apagar nem alterar dado", () => {
    expect(sql).not.toMatch(/regexp_replace|pg_get_functiondef/i);
    expect(sql).not.toMatch(/insert\s+into/i);
    expect(sql).not.toMatch(/\b(drop|truncate)\b/i);
    expect(sql).not.toMatch(/delete\s+from/i);
    expect(sql).not.toMatch(/update\s+public\./i);
    expect(sql).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/i);
    expect(sql).not.toMatch(/\d{9,}/);
  });
});
