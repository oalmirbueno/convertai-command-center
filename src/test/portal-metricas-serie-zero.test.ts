import { describe, expect, it } from "vitest";
import { colunasDaSerie, estatisticaDaColuna, valorDaDica } from "@/lib/metricasSemDado";
import { buildGrowthSeries, buildGrowthSeriesPortal, totalPortal } from "@/lib/reportGrowth";
import { SEM_DADO } from "@/lib/semDado";

describe("ReportDetail: série com zero verdadeiro", () => {
  it("coluna só com zeros reais entra; coluna só ausente não", () => {
    const rows = [{ label: "a", leads: 0 }, { label: "b", leads: 0, reach: null }];
    expect(colunasDaSerie(rows)).toEqual(["leads"]);
  });

  it("une colunas que só aparecem em linhas posteriores", () => {
    const rows = [{ label: "a", leads: 2 }, { label: "b", leads: 3, reach: 100 }];
    expect(colunasDaSerie(rows)).toEqual(["leads", "reach"]);
  });

  it("pico zero real é 0; ausência é ignorada, não vira 0", () => {
    expect(estatisticaDaColuna([0, 0]).pico).toBe(0);
    const e = estatisticaDaColuna([null, 4, undefined, 2]);
    expect(e).toMatchObject({ total: 6, media: 3, pico: 4, minimo: 2 });
    expect(estatisticaDaColuna([null, undefined]).pico).toBeNull();
  });

  it("dica: null vira sem dado, 0 fica 0", () => {
    expect(valorDaDica(null)).toBe(SEM_DADO);
    expect(valorDaDica(undefined)).toBe(SEM_DADO);
    expect(valorDaDica(0)).toBe("0");
  });
});

describe("ClientJourneyUpdates: crescimento do portal", () => {
  const reports = [
    { period_end: "2026-10-31", metrics: { investimento_brl: 500 } },
    { period_end: "2026-11-30", metrics: { investimento_brl: 700, conversas: 0, alcance: 1200 } },
  ];

  it("só investimento → contatos e alcance null (antes 0 falso)", () => {
    const s = buildGrowthSeriesPortal(reports);
    expect(s[0]).toMatchObject({ spend: 500, contacts: null, reach: null, revenue: null });
    expect(s[1]).toMatchObject({ contacts: 0, reach: 1200 });
  });

  it("total incompleto é null; completo soma", () => {
    const s = buildGrowthSeriesPortal(reports);
    expect(totalPortal(s, "contacts")).toBeNull();
    expect(totalPortal(s, "spend")).toBe(1200);
  });

  it("consumidor antigo segue igual (0 nas lacunas)", () => {
    expect(buildGrowthSeries(reports)[0]).toMatchObject({ contacts: 0, reach: 0, spend: 500 });
  });

  it("relatório sem nenhum número não vira ponto", () => {
    expect(buildGrowthSeriesPortal([{ period_end: "2026-12-01", metrics: { conversas: null } }])).toEqual([]);
  });
});
