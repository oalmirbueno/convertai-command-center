import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: null }) }));

import { avisoDaSemana, semanaEmAndamento, weekDeltaPct, type SocialMetricsWeek } from "@/hooks/useSocialMetrics";

/** A variação semanal do painel, com datas fixas e dados fictícios. */

// Quinta, 03/12/2026. Encerradas: 23/11 e 16/11.
const AGORA = new Date("2026-12-03T15:00:00Z");
const semana = (week_start: string, week_end: string, extra: Partial<SocialMetricsWeek> = {}): SocialMetricsWeek => ({
  id: week_start, client_id: "cliente", external_account_id: "a", platform: "instagram", week_start, week_end,
  captured_at: "2026-12-01T00:00:00Z", followers: 300, media_count: 1, reach: 100, profile_views: 1,
  accounts_engaged: 1, total_interactions: 10, ...extra,
});
const ATUAL = semana("2026-11-23", "2026-11-29", { followers: 400 });
const BASE = semana("2026-11-16", "2026-11-22");
const VELHA = semana("2026-11-09", "2026-11-15");

describe("variação semanal no painel", () => {
  it("compara as duas encerradas e preserva a precisão", () => {
    expect(weekDeltaPct([semana("2026-11-30", "2026-12-06"), ATUAL, BASE], "followers", AGORA)).toBeCloseTo(33.3333, 4);
  });

  it("campo ou semana ausente não é trocado por valor mais antigo", () => {
    expect(weekDeltaPct([{ ...ATUAL, reach: null }, BASE, VELHA], "reach", AGORA)).toBeNull();
    expect(weekDeltaPct([ATUAL, VELHA], "followers", AGORA)).toBeNull();
    expect(weekDeltaPct([], "followers", AGORA)).toBeNull();
  });

  it("não mistura contas", () => {
    expect(weekDeltaPct([ATUAL, { ...BASE, external_account_id: "b" }], "followers", AGORA)).toBeNull();
  });

  it("zero é zero e base zero não tem percentual", () => {
    expect(weekDeltaPct([{ ...ATUAL, reach: 0 }, BASE], "reach", AGORA)).toBe(-100);
    expect(weekDeltaPct([ATUAL, { ...BASE, reach: 0 }], "reach", AGORA)).toBeNull();
  });

  it("retrato capturado no domingo é parcial; às 03:00Z de segunda já não é", () => {
    const domingo = { ...ATUAL, captured_at: "2026-11-30T02:59:59Z" };
    const segunda = { ...ATUAL, captured_at: "2026-11-30T03:00:00Z" };
    expect(avisoDaSemana(domingo, AGORA)).toBe(" (números parciais)");
    expect(weekDeltaPct([domingo, BASE], "followers", AGORA)).toBeNull();
    expect(avisoDaSemana(segunda, AGORA)).toBe("");
    expect(weekDeltaPct([segunda, BASE], "followers", AGORA)).not.toBeNull();
  });

  it("a semana fecha no horário de Brasília", () => {
    expect(semanaEmAndamento(ATUAL, new Date("2026-11-30T02:59:59Z"))).toBe(true);
    expect(semanaEmAndamento(ATUAL, new Date("2026-11-30T03:00:00Z"))).toBe(false);
  });
});
