/**
 * Última conferência antes do Resend (14/12/2026).
 *
 * Entre o check-renewals pôr o lembrete na fila e o despachante entregar
 * podem passar minutos (ou horas, nos retries): o cliente paga, o admin
 * perdoa o saldo, o título é trocado, a cobrança é pausada, o e-mail do
 * perfil muda. Por isso o `billing-reminder` é conferido de novo AQUI, a
 * cada tentativa, logo antes de sendResendEmail:
 * - sem vínculo (fila antiga): nunca sai, vai para a DLQ;
 * - vínculo que não vale mais: DLQ, sem marcar enviado;
 * - leitura do banco falhou: tenta de novo depois.
 * Os demais e-mails passam direto, como sempre.
 *
 * Puro: o supabase e o envio entram por parâmetro (testável no Vitest).
 */

import { type ClienteSupabase, revalidarVinculo } from "../../check-renewals/modulos/titulo-renovacao.ts";

export const TEMPLATE_DE_COBRANCA = "billing-reminder";

export type Resultado =
  | { resultado: "enviado" }
  | { resultado: "dlq"; motivo: string }
  | { resultado: "tentar_depois"; motivo: string };

export async function decidirEnvio(
  supabase: ClienteSupabase,
  payload: Record<string, unknown> | null | undefined,
): Promise<{ acao: "enviar" } | { acao: "dlq"; motivo: string } | { acao: "tentar_depois"; motivo: string }> {
  if (!payload || payload.label !== TEMPLATE_DE_COBRANCA) return { acao: "enviar" };
  if (payload.vinculo == null) return { acao: "dlq", motivo: "billing-reminder legado sem vínculo de título" };
  const r = await revalidarVinculo(supabase, payload.vinculo, typeof payload.to === "string" ? payload.to : "");
  if (r.ok === true) return { acao: "enviar" };
  return r.temporario
    ? { acao: "tentar_depois", motivo: `billing-reminder: ${r.motivo}` }
    : { acao: "dlq", motivo: `billing-reminder: ${r.motivo}` };
}

/** Confere e só então envia. Erro do envio sobe para o chamador (429, 403, retry). */
export async function enviarComRevalidacao(
  supabase: ClienteSupabase,
  payload: Record<string, unknown>,
  enviar: () => Promise<unknown>,
): Promise<Resultado> {
  const decisao = await decidirEnvio(supabase, payload);
  if (decisao.acao !== "enviar") return { resultado: decisao.acao, motivo: decisao.motivo };
  await enviar();
  return { resultado: "enviado" };
}
