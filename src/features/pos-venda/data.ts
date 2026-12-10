import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import type { ReadDatabase, Snapshot } from "./types";

const db = supabase as unknown as SupabaseClient<ReadDatabase>;
const PAGE_SIZE = 500;

type Page<T> = { data: T[] | null; error: unknown; count: number | null };
/** Count e ordenação estável impedem o teto do PostgREST de esconder registros. */
export async function readPages<T>(source: string, page: (from: number, to: number) => PromiseLike<Page<T>>): Promise<T[]> {
  const rows: T[] = [];
  let total: number | null = null;
  for (;;) {
    const result = await page(rows.length, rows.length + PAGE_SIZE - 1);
    if (result.error || !result.data) throw new Error(`Não foi possível ler ${source}.`);
    if (total === null) total = result.count;
    rows.push(...result.data);
    if (total !== null && rows.length >= total) return rows;
    if (!result.data.length) {
      if (total !== null && rows.length < total) throw new Error(`Leitura incompleta de ${source}. Tente novamente.`);
      return rows;
    }
    if (total === null && result.data.length < PAGE_SIZE) return rows;
  }
}

export async function loadSnapshot(): Promise<Snapshot> {
  const options = { count: "exact" as const };
  const [leads, profiles, charges, handoffs, accounts, billing, organizations, onboarding, messages, templates, events, integrations] = await Promise.all([
    readPages("leads", (a, b) => db.from("commercial_leads").select("id,name,company,organization_id,won_client_id,stage,archived_at,origin,created_at,closed_at,monthly_value,one_off_value,produto_slug,entrada_recebida", options).order("id").range(a, b)),
    // A origem do perfil não integra o grant por coluna de authenticated.
    readPages("perfis", (a, b) => db.from("profiles").select("id,company_name,full_name,plan_status,plan_name,plan_value,overdue_since,created_at,deleted_at", options).is("deleted_at", null).order("id").range(a, b)),
    readPages("cobranças", (a, b) => db.from("comercial_cobrancas").select("id,lead_id,plano,plano_nome,valor,nome,situacao,vencimento,paga_em,created_at", options).order("id").range(a, b)),
    readPages("repasses", (a, b) => db.from("commercial_handoffs").select("id,lead_id,tipo,situacao,repassado_em,created_at", options).order("id").range(a, b)),
    readPages("contas", (a, b) => db.from("produto_contas").select("id,client_id,nome,plano_id,estado,atrasada_desde,criado_em,crm_ativo,email_ativo", options).order("id").range(a, b)),
    readPages("financeiro", (a, b) => db.from("billing").select("id,client_id,status,amount,paid_amount,paid_date,due_date,created_at,type", options).order("id").range(a, b)),
    readPages("empresas", (a, b) => db.from("commercial_organizations").select("id,name", options).order("id").range(a, b)),
    readPages("onboarding", (a, b) => db.from("client_onboarding_items").select("id,client_id,template_item_id,is_done,is_skipped,created_at,completed_at", options).order("id").range(a, b)),
    // Só metadados. Não buscar texto evita contatos e outros dados pessoais embutidos.
    readPages("mensagens", (a, b) => db.from("commercial_lead_messages").select("id,lead_id,direcao,canal,enviada_em", options).order("id").range(a, b)),
    readPages("nomes do checklist", (a, b) => db.from("service_checklist_items").select("id,label", options).order("id").range(a, b)).catch(() => null),
    db.from("vendas_eventos").select("id", { count: "exact", head: true }),
    db.from("vendas_integracoes").select("id", { count: "exact", head: true }),
  ]);
  return { leads, profiles, charges, handoffs, accounts, billing, organizations, onboarding, messages,
    templates: templates || [],
    counts: { events: events.error ? null : events.count, integrations: integrations.error ? null : integrations.count },
    warnings: [...(templates === null ? ["Nomes do checklist indisponíveis."] : []), ...(events.error || integrations.error ? ["Contagens de vendas indisponíveis."] : [])],
  };
}
