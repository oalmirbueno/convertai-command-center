import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Proposta (docs/preview, não migration) para carrossel interno com aprovação
 * dispensada. O comportamento é testado em PGlite, simulando as funções após 20261208124643:
 *   supabase/testes/carrossel_interno_dispensado_runner.mjs
 */
const ler = (p: string) => readFileSync(resolve(__dirname, "../..", p), "utf8");
const proposta = ler("docs/preview/20261216_carrossel_interno_dispensado.sql");
const m124643 = ler("supabase/migrations/20261208124643_approval_waiver_carousel.sql");

describe("proposta carrossel interno dispensado", () => {
  it("fica fora de supabase/migrations", () => {
    const nomes = readdirSync(resolve(__dirname, "../../supabase/migrations"));
    expect(nomes.some((n) => n.includes("carrossel_interno_dispensado"))).toBe(false);
    expect(existsSync(resolve(__dirname, "../../supabase/testes/carrossel_interno_dispensado_runner.mjs"))).toBe(true);
  });

  it("depende de 20261208124643 e recusa reaplicação", () => {
    expect(proposta).toContain("08/12/2026: lâmina sem trava");
    expect(proposta).toContain("já aplicada (forward-only)");
  });

  it("âncoras existem uma vez no texto de 20261208124643", () => {
    const conta = (s: string) => m124643.split(s).length - 1;
    expect(conta("OR child.visibility NOT IN ('approval', 'client_shared')")).toBe(1);
    expect(conta("AND child.visibility = ''approval''")).toBe(1);
  });

  it("exige dispensa ao vivo, raiz interna e Lupa; não grava em dados", () => {
    expect(proposta).toContain("editorial_file_client_approval_waived(root.id, _client_id, _project_id)");
    expect(proposta).toContain("root.visibility = ''internal''");
    expect(proposta).toContain("c.agency_approval_status IS DISTINCT FROM 'approved'");
    expect(proposta).not.toMatch(/\b(UPDATE|DELETE FROM)\s+public\./i);
    expect(proposta).not.toMatch(/INSERT INTO public\./i);
  });
});
