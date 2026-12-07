import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

/**
 * INF-22 (07/12/2026): registros da garantia, trava de aprovação e motor em sombra.
 * O comportamento é testado em PGlite (supabase/testes/inf22_garantia_runner.mjs);
 * aqui ficam as garantias de texto que não podem regredir.
 */
const ler = (nome: string) => readFileSync(`supabase/migrations/${nome}`, "utf8");
const semComentario = (sql: string) => sql.replace(/--[^\n]*/g, "");

const EVENTOS = ler("20261207110000_inf22_garantia_eventos.sql");
const TRAVA = ler("20261207110100_inf22_trava_aprovacao_anuncio.sql");
const SOMBRA = ler("20261207110200_inf22_motor_credito_sombra.sql");
const TUDO = semComentario([EVENTOS, TRAVA, SOMBRA].join("\n"));

describe("INF-22: migrations da garantia", () => {
  it("a trava nasce DESLIGADA e nenhuma migration a liga", () => {
    expect(EVENTOS).toMatch(/trava_ligada\s+boolean\s+NOT NULL DEFAULT false/);
    expect(TUDO).not.toMatch(/trava_ligada\s*=\s*true/i);
    expect(TUDO).not.toMatch(/"trava_ligada"\s*:\s*true/i);
  });

  it("não toca em fatura nem em financeiro", () => {
    expect(TUDO).not.toMatch(/\bbilling\b/i);
    expect(TUDO).not.toMatch(/\bfinancial_/i);
    expect(TUDO).not.toMatch(/payment_installments|project_payments/i);
  });

  it("não chama a Meta nem mexe em anúncio, verba ou rotina", () => {
    expect(TUDO).not.toMatch(/graph\.facebook|net\.http|http_post|pg_net/i);
    expect(TUDO).not.toMatch(/\b(UPDATE|DELETE FROM|INSERT INTO)\s+public\.(ads_rotina|ads_campaigns|ads_creatives|ads_criativos|ads_rotina_acoes|profiles)\b/i);
  });

  it("toda tabela de registro é append-only (UPDATE, DELETE e TRUNCATE barrados)", () => {
    for (const tabela of ["garantia_eventos", "ads_aprovacoes", "ads_trava_decisoes", "garantia_config_historico"]) {
      const re = new RegExp(`BEFORE UPDATE OR DELETE ON public\\.${tabela}\\s+FOR EACH ROW EXECUTE FUNCTION public\\.garantia_bloquear_alteracao`);
      expect(TUDO, tabela).toMatch(re);
      expect(TUDO, tabela).toMatch(new RegExp(`BEFORE TRUNCATE ON public\\.${tabela}`));
    }
  });

  it("os carimbos de registro vêm do servidor", () => {
    expect(TUDO).toMatch(/NEW\.registrado_em := now\(\)/);
    expect(TUDO).toMatch(/NEW\.decidido_em := now\(\)/);
  });

  it("o motor em sombra é só leitura (STABLE) e marca cobrado = false", () => {
    expect(SOMBRA).toMatch(/FUNCTION public\.garantia_sombra_cliente[\s\S]*?LANGUAGE plpgsql STABLE/);
    expect(SOMBRA).toMatch(/FUNCTION public\.garantia_sombra_mes[\s\S]*?LANGUAGE plpgsql STABLE/);
    expect(SOMBRA).toMatch(/'cobrado', false/);
  });

  it("anon não executa nenhuma RPC nova e só admin muda a config", () => {
    for (const fn of ["garantia_registrar_evento", "garantia_anular_evento", "garantia_config_alterar",
      "ads_registrar_aprovacao", "ads_revogar_aprovacao", "ads_trava_verificar", "garantia_sombra_cliente", "garantia_sombra_mes"]) {
      expect(TUDO, fn).toMatch(new RegExp(`REVOKE ALL ON FUNCTION public\\.${fn}\\([^)]*\\) FROM PUBLIC, anon`));
    }
    expect(EVENTOS).toMatch(/has_role\(auth\.uid\(\), 'admin'::public\.app_role\)/);
  });
});
