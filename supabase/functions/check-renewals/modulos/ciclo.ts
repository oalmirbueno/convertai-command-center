/**
 * O laço do check-renewals, fora do Deno.serve para ser testável.
 *
 * Cada cliente só entra com UM título de renovação cobrável do ciclo
 * (titulo-renovacao.ts). Dias, valor e pausa saem desse título: nada de
 * plan_value, nem de overdue_since de outra dívida. Antes de cada efeito
 * (overdue_since, pausa, aviso ao cliente, e-mail e, no fim, o sino dos
 * admins) o perfil e o título são lidos de novo: pagamento, perdão, troca
 * de título ou pausa da cobrança no meio do caminho cancelam o efeito.
 * Marcos (marcos.ts) seguem os mesmos.
 */

import { avisaAntes, avisaVencido, linkDoCliente, textoAntes, textoPausa, textoVencido } from "../marcos.ts";
import {
  type ClienteSupabase,
  COLUNAS_PERFIL,
  type PerfilDaCobranca,
  perfilElegivel,
  revalidarVinculo,
  tituloDoCiclo,
  type VinculoDaCobranca,
} from "./titulo-renovacao.ts";

export type StatusDoLembrete = "upcoming" | "today" | "overdue";

export interface DependenciasDoCiclo {
  supabase: ClienteSupabase;
  agora: Date;
  /** Põe o e-mail na fila (o index usa o segredo interno). */
  enviarEmail: (
    perfil: PerfilDaCobranca,
    vinculo: VinculoDaCobranca,
    status: StatusDoLembrete,
    marco: string,
    extra: Record<string, unknown>,
  ) => Promise<void>;
  /** Entrega o texto ao sino de todos os admins (o index deduplica por dia). */
  avisarAdmins: (mensagem: string, link: string) => void;
  registrar?: (msg: string, dados?: Record<string, unknown>) => void;
}

export interface ResultadoDoCiclo {
  upcoming: number;
  expired: number;
  paused_projects: number;
  ignorados: number;
}

const DIA = 86_400_000;
const diasEntre = (a: string, b: string): number =>
  Math.round(
    (Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10)) -
      Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10))) / DIA,
  );
export const dataBr = (d: string): string => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
export const reaisBr = (v: number): string =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(v);

/** Corpo do pedido ao send-transactional-email (vínculo mínimo + dados do template). */
export function corpoDoLembrete(
  perfil: PerfilDaCobranca,
  vinculo: VinculoDaCobranca,
  status: StatusDoLembrete,
  marco: string,
  extra: Record<string, unknown>,
) {
  return {
    templateName: "billing-reminder",
    recipientEmail: perfil.email,
    // Mantém a chave por cliente, vencimento e marco mesmo ao trocar um título.
    idempotencyKey: `billing-${vinculo.client_id}-${vinculo.due_date}-${marco}`,
    vinculo: { billing_id: vinculo.billing_id, client_id: vinculo.client_id, due_date: vinculo.due_date, amount: vinculo.amount },
    templateData: {
      name: perfil.full_name,
      company: perfil.company_name,
      planName: perfil.plan_name || "Plano de Recorrência",
      amount: reaisBr(vinculo.amount),
      dueDate: dataBr(vinculo.due_date),
      status,
      ...extra,
    },
  };
}

export async function executarCiclo(d: DependenciasDoCiclo): Promise<ResultadoDoCiclo> {
  const { supabase } = d;
  const log = d.registrar ?? (() => {});
  const hoje = d.agora.toISOString().slice(0, 10);
  const em7 = new Date(d.agora.getTime() + 7 * DIA).toISOString().slice(0, 10);

  const base = () =>
    supabase
      .from("profiles")
      .select(COLUNAS_PERFIL)
      .eq("plan_status", "active")
      .eq("cobranca_pausada", false)
      .is("deleted_at", null)
      .neq("client_type", "one_off");
  const [proximos, vencidos] = await Promise.all([
    base().gte("plan_renewal_date", hoje).lte("plan_renewal_date", em7),
    base().lt("plan_renewal_date", hoje),
  ]);
  if (proximos.error || vencidos.error) {
    throw new Error(`profiles indisponível: ${(proximos.error || vencidos.error).message}`);
  }

  const resultado: ResultadoDoCiclo = { upcoming: 0, expired: 0, paused_projects: 0, ignorados: 0 };
  const avisos: Array<{ vinculo: VinculoDaCobranca; texto: string }> = [];
  const vistos = new Set<string>();

  // Confere de novo logo antes do efeito; devolve o perfil fresco.
  const aindaVale = async (v: VinculoDaCobranca, efeito: string): Promise<PerfilDaCobranca | null> => {
    const r = await revalidarVinculo(supabase, v);
    if (r.ok === true) return r.perfil;
    log("check-renewals: efeito cancelado", { efeito, cliente: v.client_id, motivo: r.motivo });
    return null;
  };

  const perfis = [...((proximos.data as PerfilDaCobranca[]) || []), ...((vencidos.data as PerfilDaCobranca[]) || [])];
  for (const c of perfis) {
    if (vistos.has(c.id)) continue;
    vistos.add(c.id);
    if (!perfilElegivel(c)) { resultado.ignorados++; continue; }
    const t = await tituloDoCiclo(supabase, c.id, c.plan_renewal_date);
    if (t.tipo !== "ok") {
      resultado.ignorados++;
      if (t.tipo !== "nenhum") log("check-renewals: título não cobrável", { cliente: c.id, tipo: t.tipo });
      continue;
    }
    const v = t.vinculo;
    const nome = c.company_name || c.full_name || "Cliente";
    const ate = diasEntre(hoje, v.due_date);

    if (ate >= 0) {
      if (ate > 7) { resultado.ignorados++; continue; }
      resultado.upcoming++;
      if (avisaAntes(ate)) avisos.push({ vinculo: v, texto: textoAntes(nome, ate, dataBr(v.due_date), v.amount) });
      const marco = ate === 0 ? "due-day" : [7, 3, 1].includes(ate) ? `d-${ate}` : null;
      if (marco) {
        const p = await aindaVale(v, "email");
        if (p) await d.enviarEmail(p, v, ate === 0 ? "today" : "upcoming", marco, ate === 0 ? {} : { daysUntil: ate });
      }
      continue;
    }

    const atraso = -ate;
    resultado.expired++;

    if (!c.overdue_since) {
      if (await aindaVale(v, "overdue_since")) {
        await supabase.from("profiles").update({ overdue_since: v.due_date }).eq("id", c.id).is("overdue_since", null);
      }
    }

    // A pausa conta do vencimento DESTE título, nunca do overdue_since (que pode ser de outra dívida).
    if (atraso >= 30 && (await aindaVale(v, "pausa"))) {
      const { data: ativos } = await supabase
        .from("projects")
        .select("id, name")
        .eq("client_id", c.id)
        .eq("status", "active").is("deleted_at", null);
      if (ativos && ativos.length > 0) {
        let pausados = 0;
        for (const proj of ativos as Array<{ id: string }>) {
          // Pagamento no meio da pausa: para de pausar (o gatilho do pagamento reativa os já pausados).
          if (!(await aindaVale(v, "pausa"))) break;
          const { error, data } = await supabase.from("projects").update({ status: "paused" }).eq("id", proj.id).eq("client_id", c.id).eq("status", "active").is("deleted_at", null).select("id");
          if (error || data?.length !== 1) continue;
          pausados++;
        }
        resultado.paused_projects += pausados;
        if (pausados > 0) {
          avisos.push({ vinculo: v, texto: textoPausa(nome, atraso) });
          if (await aindaVale(v, "aviso_cliente")) {
            await supabase.from("notifications").insert({
              user_id: c.id,
              message: "Seus projetos foram pausados por pendência financeira. Fale com a gente para regularizar.",
              notification_type: "billing",
              link: "/financeiro",
            });
          }
        }
      }
    }

    if (avisaVencido(atraso)) avisos.push({ vinculo: v, texto: textoVencido(nome, atraso, v.amount) });

    if ([1, 3, 7, 15].includes(atraso)) {
      const p = await aindaVale(v, "email");
      if (p) await d.enviarEmail(p, v, "overdue", `od-${atraso}`, { daysOverdue: atraso });
    }
  }

  // O sino sai por último: confere cada título de novo logo antes.
  const valeAgora = new Map<string, boolean>();
  for (const a of avisos) {
    let ok = valeAgora.get(a.vinculo.billing_id);
    if (ok === undefined) {
      ok = Boolean(await aindaVale(a.vinculo, "sino"));
      valeAgora.set(a.vinculo.billing_id, ok);
    }
    if (ok) d.avisarAdmins(a.texto, linkDoCliente(a.vinculo.client_id));
  }
  return resultado;
}
