import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { custoPorResultadoOuNulo, exigirConsultasSemErro, gastoSemDado } from "@/lib/metricasSemDado";

const fonte = (p: string) => readFileSync(resolve(__dirname, "..", p), "utf8");

describe("Onde Estamos: consultas do retrato", () => {
  it("qualquer consulta com erro lança (não vira lista vazia nem indicador 0)", () => {
    expect(() => exigirConsultasSemErro([{ error: null }, { error: { message: "x" } }])).toThrow();
  });
  it("todas sem erro passam, inclusive listas vazias válidas", () => {
    expect(() => exigirConsultasSemErro([{ error: null }, {}])).not.toThrow();
  });
  it("a página checa as 7 consultas antes de montar o retrato e mantém Tentar de novo", () => {
    const src = fonte("pages/ClientJourneyUpdates.tsx");
    expect(src).toMatch(/exigirConsultasSemErro\(\[projects, tasks, milestones, approvals, allFiles, publications, reports\]\)/);
    expect(src).toContain("Tentar de novo");
  });
});

describe("Detalhe do relatório: Evolução", () => {
  it("não fabrica série por pesos quando não há chart_data", () => {
    const src = fonte("pages/ReportDetail.tsx");
    expect(src).not.toMatch(/const weight = 0\.6/);
    expect(src).toContain("evolucaoSemDado");
    expect(src).toContain('data-testid="evolucao-sem-dado"');
  });
});

describe("Campanhas ao vivo: gasto", () => {
  it("erro de leitura é sem dado", () => {
    expect(gastoSemDado(new Error("falha"), [])).toBe(true);
  });
  it("todos os gastos nulos é sem dado", () => {
    expect(gastoSemDado(null, [null, undefined, ""])).toBe(true);
  });
  it("vazio válido e gasto 0 real não são sem dado (ficam ocultos)", () => {
    expect(gastoSemDado(null, [])).toBe(false);
    expect(gastoSemDado(null, [0, 0])).toBe(false);
  });
  it("custo por resultado só com gasto completo", () => {
    expect(custoPorResultadoOuNulo([10, null], 2)).toBeNull();
    expect(custoPorResultadoOuNulo([10, 10], 0)).toBeNull();
    expect(custoPorResultadoOuNulo([10, 10], 4)).toBe(5);
  });
  it("componente anula o custo por resultado quando o gasto é incompleto", () => {
    const src = fonte("components/reports/ClientLiveCampaigns.tsx");
    expect(src).toContain("custoPorResultado: null");
    expect(src).toContain('data-testid="anuncios-sem-dado"');
  });
});
