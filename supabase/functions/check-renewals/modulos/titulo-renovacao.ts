/**
 * Qual título de renovação um lembrete de cobrança pode citar (14/12/2026).
 *
 * Antes o check-renewals cobrava pelo perfil (plan_value e plan_renewal_date),
 * sem olhar se havia mesmo um título em aberto: cliente que pagou, teve o
 * saldo perdoado ou estava com a cobrança pausada recebia lembrete, e a pausa
 * de projetos contava a partir do overdue_since, que pode ser de outra dívida.
 *
 * Regra única, usada por três pontas (check-renewals, send-transactional-email
 * e process-email-queue): o lembrete existe só para UM título `billing` do
 * tipo `renewal`, no mesmo ciclo (mês) do plan_renewal_date, pendente, sem
 * perdão, sem baixa, com saldo real positivo, em real, de um perfil ativo,
 * com cobrança não pausada, não apagado e que não é avulso. Dois títulos
 * cobráveis no mesmo ciclo são ambíguos: ninguém é cobrado até o admin
 * resolver.
 *
 * Puro: sem Deno e sem npm (o process-email-queue e o send-transactional-email
 * importam este arquivo por caminho relativo; não é módulo de _shared).
 */

export interface VinculoDaCobranca {
  billing_id: string;
  client_id: string;
  /** AAAA-MM-DD do título. */
  due_date: string;
  /** Saldo real do título em reais (amount - paid_amount). */
  amount: number;
}

export interface PerfilDaCobranca {
  id: string;
  email: string | null;
  full_name?: string | null;
  company_name?: string | null;
  plan_name?: string | null;
  plan_renewal_date: string | null;
  plan_status: string | null;
  client_type: string | null;
  cobranca_pausada: boolean | null;
  deleted_at: string | null;
  overdue_since?: string | null;
}

export const COLUNAS_PERFIL =
  "id, email, full_name, company_name, plan_name, plan_renewal_date, plan_status, client_type, cobranca_pausada, deleted_at, overdue_since";
export const COLUNAS_TITULO =
  "id, client_id, type, amount, paid_amount, status, due_date, paid_date, perdao_id, currency";

const DATA = /^\d{4}-\d{2}-\d{2}$/;
const num = (v: unknown): number => {
  const n = typeof v === "number" ? v : Number(v == null ? 0 : v);
  return isFinite(n) ? n : NaN;
};
export const emCentavos = (v: number): number => Math.round(v * 100);

/** Supabase mínimo que a regra usa (o real e o falso dos testes). */
// deno-lint-ignore no-explicit-any
export type ClienteSupabase = { from: (tabela: string) => any };

export type Revalidacao =
  | { ok: true; perfil: PerfilDaCobranca; vinculo: VinculoDaCobranca }
  | { ok: false; temporario: boolean; motivo: string };

export function perfilElegivel(p: Partial<PerfilDaCobranca> | null | undefined): p is PerfilDaCobranca {
  return Boolean(
    p &&
      p.plan_status === "active" &&
      p.cobranca_pausada === false &&
      p.deleted_at == null &&
      p.client_type !== "one_off",
  );
}

export function saldoDoTitulo(t: { amount?: unknown; paid_amount?: unknown }): number {
  const total = num(t.amount);
  const pago = num(t.paid_amount);
  if (!isFinite(total) || !isFinite(pago)) return 0;
  return emCentavos(total - pago) / 100;
}

export function tituloCobravel(t: Record<string, unknown> | null | undefined, clienteId: string): boolean {
  if (!t) return false;
  return (
    t.client_id === clienteId &&
    t.type === "renewal" &&
    t.status === "pending" &&
    t.perdao_id == null &&
    t.paid_date == null &&
    (t.currency == null || t.currency === "BRL") &&
    typeof t.due_date === "string" && DATA.test(t.due_date) &&
    saldoDoTitulo(t) > 0
  );
}

/** Primeiro e último dia do mês da data (o ciclo). */
export function limitesDoCiclo(data: string): [string, string] {
  const ano = Number(data.slice(0, 4));
  const mes = Number(data.slice(5, 7));
  const ultimo = new Date(Date.UTC(ano, mes, 0)).getUTCDate();
  const mm = String(mes).padStart(2, "0");
  return [`${ano}-${mm}-01`, `${ano}-${mm}-${String(ultimo).padStart(2, "0")}`];
}

export function vinculoValido(v: unknown): v is VinculoDaCobranca {
  if (!v || typeof v !== "object") return false;
  const x = v as Record<string, unknown>;
  return (
    typeof x.billing_id === "string" && x.billing_id.trim().length > 0 && x.billing_id.length <= 64 &&
    typeof x.client_id === "string" && x.client_id.trim().length > 0 && x.client_id.length <= 64 &&
    typeof x.due_date === "string" && DATA.test(x.due_date) &&
    typeof x.amount === "number" && isFinite(x.amount) && x.amount > 0
  );
}

/** Só os quatro campos: nada do perfil ou do template viaja junto. */
export function vinculoMinimo(v: VinculoDaCobranca): VinculoDaCobranca {
  return { billing_id: v.billing_id, client_id: v.client_id, due_date: v.due_date, amount: v.amount };
}

export type TituloDoCiclo =
  | { tipo: "ok"; vinculo: VinculoDaCobranca }
  | { tipo: "nenhum" }
  | { tipo: "data_divergente" }
  | { tipo: "ambiguo"; quantos: number }
  | { tipo: "erro"; motivo: string };

/** O título cobrável do ciclo do plano; dois ou mais = ambíguo. */
export async function tituloDoCiclo(
  supabase: ClienteSupabase,
  clienteId: string,
  ciclo: string | null | undefined,
): Promise<TituloDoCiclo> {
  if (!ciclo || !DATA.test(ciclo)) return { tipo: "nenhum" };
  const [inicio, fim] = limitesDoCiclo(ciclo);
  let resposta: { data: Record<string, unknown>[] | null; error: { message?: string } | null };
  try {
    resposta = await supabase
      .from("billing")
      .select(COLUNAS_TITULO)
      .eq("client_id", clienteId)
      .eq("type", "renewal")
      .gte("due_date", inicio)
      .lte("due_date", fim);
  } catch (e) {
    return { tipo: "erro", motivo: e instanceof Error ? e.message : String(e) };
  }
  if (resposta.error) return { tipo: "erro", motivo: resposta.error.message || "billing indisponível" };
  const cobraveis = (resposta.data || []).filter((t) => tituloCobravel(t, clienteId));
  if (cobraveis.length === 0) return { tipo: "nenhum" };
  if (cobraveis.length > 1) return { tipo: "ambiguo", quantos: cobraveis.length };
  const t = cobraveis[0];
  if (t.due_date !== ciclo) return { tipo: "data_divergente" };
  return {
    tipo: "ok",
    vinculo: { billing_id: String(t.id), client_id: clienteId, due_date: String(t.due_date), amount: saldoDoTitulo(t) },
  };
}

/**
 * Lê de novo o perfil e o título e confirma que o vínculo ainda vale: mesmo
 * título, mesmo vencimento, mesmo saldo (em centavos) e, quando informado, o
 * mesmo destinatário. Falha de leitura é temporária (tentar de novo); o resto
 * é definitivo (não enviar nunca).
 */
export async function revalidarVinculo(
  supabase: ClienteSupabase,
  vinculo: unknown,
  destinatario?: string | null,
): Promise<Revalidacao> {
  if (!vinculoValido(vinculo)) return { ok: false, temporario: false, motivo: "vinculo_invalido" };
  let perfilResp: { data: PerfilDaCobranca | null; error: { message?: string } | null };
  try {
    perfilResp = await supabase.from("profiles").select(COLUNAS_PERFIL).eq("id", vinculo.client_id).maybeSingle();
  } catch (e) {
    return { ok: false, temporario: true, motivo: `perfil_indisponivel: ${e instanceof Error ? e.message : String(e)}` };
  }
  if (perfilResp.error) return { ok: false, temporario: true, motivo: `perfil_indisponivel: ${perfilResp.error.message || ""}` };
  const perfil = perfilResp.data;
  if (!perfil || perfil.id !== vinculo.client_id) return { ok: false, temporario: false, motivo: "perfil_ausente" };
  if (!perfilElegivel(perfil)) return { ok: false, temporario: false, motivo: "perfil_inelegivel" };
  if (destinatario !== undefined) {
    const atual = (perfil.email || "").trim().toLowerCase();
    if (!atual || atual !== String(destinatario || "").trim().toLowerCase()) {
      return { ok: false, temporario: false, motivo: "destinatario_divergente" };
    }
  }
  const r = await tituloDoCiclo(supabase, vinculo.client_id, perfil.plan_renewal_date);
  if (r.tipo === "erro") return { ok: false, temporario: true, motivo: `titulo_indisponivel: ${r.motivo}` };
  if (r.tipo === "nenhum") return { ok: false, temporario: false, motivo: "titulo_sem_saldo_aberto" };
  if (r.tipo === "ambiguo") return { ok: false, temporario: false, motivo: "titulo_ambiguo" };
  if (r.tipo === "data_divergente") return { ok: false, temporario: false, motivo: "titulo_trocado" };
  const v = r.vinculo;
  if (
    v.billing_id !== vinculo.billing_id ||
    v.due_date !== vinculo.due_date ||
    emCentavos(v.amount) !== emCentavos(vinculo.amount)
  ) {
    return { ok: false, temporario: false, motivo: "titulo_trocado" };
  }
  return { ok: true, perfil, vinculo: v };
}
