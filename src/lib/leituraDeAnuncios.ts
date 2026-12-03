/**
 * Como foi a última leitura de cada conta de anúncios.
 *
 * O estado e a confirmação vêm prontos do banco (views ads_contas_leitura e
 * ads_campaigns_leitura). Aqui só se traduz para texto: nenhuma tela decide
 * sozinha se uma campanha está ativa. O erro cru da Meta não chega até aqui.
 */

export type EstadoDaLeitura = "coleta_desligada" | "leitura_recusada" | "sem_coleta" | "atrasada" | "valida";

export interface ContaLida {
  external_account_id: string;
  client_id: string;
  display_name: string | null;
  estado: EstadoDaLeitura;
  ultima_coleta_em: string | null;
}

export interface CampanhaLida {
  campaign_id: string;
  client_id: string;
  external_account_id: string;
  name: string | null;
  effective_status: string | null;
  updated_at: string | null;
  stop_time?: string | null;
  ativa_confirmada?: boolean | null;
}

const ROTULO: Record<EstadoDaLeitura, string> = {
  coleta_desligada: "Coleta desligada",
  leitura_recusada: "Coleta com falha",
  sem_coleta: "Sem coleta",
  atrasada: "Coleta atrasada",
  valida: "Leitura válida",
};

const MOTIVO: Record<EstadoDaLeitura, string> = {
  coleta_desligada: "Esta conta está desligada no painel e não é lida.",
  leitura_recusada: "A última tentativa de coleta falhou.",
  sem_coleta: "Ainda não há leitura válida desta conta.",
  atrasada: "A última leitura tem mais de 40 minutos.",
  valida: "A conta foi lida nos últimos 40 minutos.",
};

export const rotuloDaLeitura = (e: string): string => ROTULO[e as EstadoDaLeitura] ?? "Sem coleta";
export const motivoDaLeitura = (e: string): string => MOTIVO[e as EstadoDaLeitura] ?? MOTIVO.sem_coleta;

/** Data e hora em Brasília, qualquer que seja o fuso do aparelho. */
export function dataEmBrasilia(iso: string | null | undefined): string | null {
  const t = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(t)) return null;
  const partes = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(t));
  const parte = (tipo: string) => (partes.find((p) => p.type === tipo) || { value: "" }).value;
  return `${parte("day")}/${parte("month")}/${parte("year")} às ${parte("hour")}:${parte("minute")}`;
}

/** Cliente + conta + campanha: a mesma campanha em duas contas não se mistura. */
export const chaveDaCampanha = (c: { client_id: string; external_account_id: string; campaign_id: string }): string =>
  `${c.client_id}:${c.external_account_id}:${c.campaign_id}`;

/** Campanhas vistas como ativas cuja confirmação se perdeu (as terminadas não entram). */
export function semConfirmacao<T extends CampanhaLida>(campanhas: readonly T[], agora: number): T[] {
  return campanhas.filter((c) => {
    if (c.ativa_confirmada === true || String(c.effective_status || "").toUpperCase() !== "ACTIVE") return false;
    const fim = c.stop_time ? Date.parse(c.stop_time) : NaN;
    return !(Number.isFinite(fim) && fim <= agora);
  });
}
