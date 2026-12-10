import type { ColumnId, SlaTone } from "./types";

// sugestão, fácil de mudar; pos_venda_config só na Fase B.
// Fase A usa horas corridas (agora − melhor data disponível). Horário comercial
// depende de decisão do Almir. O SPEC não define vermelho para 3 nem 6.
export const SLA: Record<ColumnId, { target: number | null; yellow: number | null; red: number | null }> = {
  1: { target: 5, yellow: 15, red: 60 },
  2: { target: 10, yellow: 30, red: 120 },
  3: { target: 2, yellow: 10, red: null },
  4: { target: 120, yellow: 120, red: 240 },
  5: { target: 30, yellow: 60, red: 240 },
  6: { target: 48 * 60, yellow: 48 * 60, red: null },
  7: { target: null, yellow: null, red: null },
  8: { target: null, yellow: null, red: null },
};

/** Datas SQL sem hora representam o dia local, não meia-noite UTC. */
export function timestamp(value: string | null | undefined): number {
  return value ? Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00-03:00` : value) : NaN;
}

export function slaTone(column: ColumnId, since: string | null, now: number): SlaTone {
  const minutes = (now - timestamp(since)) / 60_000;
  if (!Number.isFinite(minutes)) return "neutro";
  const limits = SLA[column];
  if (limits.red !== null && minutes > limits.red) return "vermelho";
  if (limits.yellow !== null && minutes > limits.yellow) return "amarelo";
  return "neutro";
}

export function elapsed(since: string | null, now: number): string {
  const minutes = Math.max(0, Math.floor((now - timestamp(since)) / 60_000));
  if (!Number.isFinite(minutes)) return "tempo não registrado";
  if (minutes < 1) return "agora";
  if (minutes < 60) return `há ${minutes} min`;
  if (minutes < 1440) return `há ${Math.floor(minutes / 60)} h`;
  return `há ${Math.floor(minutes / 1440)} d`;
}

export function localDay(now: number): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const part = (name: string) => parts.find((p) => p.type === name)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export function dateLabel(value: string | null): string {
  if (!value || !Number.isFinite(timestamp(value))) return "não registrada";
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return `${value.split("-").reverse().join("/")} (hora não registrada)`;
  return new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(timestamp(value)).replace(",", "");
}
