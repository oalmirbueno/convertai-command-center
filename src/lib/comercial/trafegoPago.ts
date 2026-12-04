import { supabase } from "@/integrations/supabase/client";

/**
 * Tráfego pago no CRM (30/11/2026, dono: "filtro no card para categorizar como vindo do tráfego pago e
 * tracking junto à gestão de tráfego da Aceleriq").
 *
 * A mesma regra do banco (public.crm_lead_trafego_pago): origem de anúncio, campanha de anúncio ligada ou
 * clique com marca de anúncio (fbclid, gclid, formulário da Meta, clique no WhatsApp, utm_medium pago).
 */

export const ORIGENS_PAGAS = ["trafego_pago", "meta", "google", "meta_ads", "google_ads"] as const;

const ROTULOS: Record<string, string> = {
  trafego_pago: "Tráfego pago (anúncio)",
  meta: "Anúncio da Meta",
  google: "Anúncio do Google",
  indicacao: "Indicação",
  instagram: "Instagram (orgânico)",
  quiz: "Quiz",
  prospeccao: "Prospecção",
  evento: "Evento",
  site: "Site",
  manual: "Manual",
  maquina_de_leads: "Máquina de leads",
  checkout: "Checkout",
  whatsapp: "WhatsApp",
};

export const rotuloDaOrigem = (o?: string | null): string => (o && ROTULOS[o]) || (o ? o.replace(/_/g, " ") : "Manual");

type LeadComMarcas = { origin?: string | null; ads_campaign_id?: string | null; origem_clique?: unknown };

export function ehTrafegoPago(lead: LeadComMarcas): boolean {
  const origem = String(lead.origin || "").trim().toLowerCase();
  if ((ORIGENS_PAGAS as readonly string[]).indexOf(origem) >= 0) return true;
  if (String(lead.ads_campaign_id || "").trim()) return true;
  const c = lead.origem_clique;
  if (!c || typeof c !== "object" || Array.isArray(c)) return false;
  const k = c as Record<string, unknown>;
  if (k.fbclid || k.gclid || k.leadgen_id || k.ctwa_clid) return true;
  return /(cpc|ppc|paid|ads|pago)/i.test(String(k.utm_medium || ""));
}

export type FiltroDeOrigem = "todas" | "pago" | "outras";
export const FILTROS_DE_ORIGEM: FiltroDeOrigem[] = ["todas", "pago", "outras"];

export const passaNoFiltroDeOrigem = (lead: LeadComMarcas, filtro: string): boolean =>
  filtro === "pago" ? ehTrafegoPago(lead) : filtro === "outras" ? !ehTrafegoPago(lead) : true;

export type CampanhaDeAnuncio = { campaign_id: string; nome: string; situacao: string | null };

/** As campanhas de anúncio da empresa do CRM (a Aceleriq gerencia); vazio quando não há. */
export async function lerCampanhasDeAnuncio(): Promise<CampanhaDeAnuncio[]> {
  const db = supabase as unknown as { rpc: (f: string) => PromiseLike<{ data: unknown; error: { code?: string } | null }> };
  const { data, error } = await db.rpc("crm_campanhas_de_anuncio");
  if (error) return [];
  return ((data as CampanhaDeAnuncio[] | null) || []).filter((c) => c && c.campaign_id);
}

export type MeuAnuncio = { campaign_id: string; campanha: string; conjunto: string | null; ativo: boolean };

/**
 * O anúncio de quem está logado (30/11/2026): as campanhas dos conjuntos que levam ao WhatsApp deste
 * vendedor (crm_vendedores.anuncio_conjuntos). A primeira é a que está no ar. Vazio fora do CRM da empresa.
 */
export async function lerMeuAnuncio(): Promise<MeuAnuncio[]> {
  const db = supabase as unknown as { rpc: (f: string) => PromiseLike<{ data: unknown; error: unknown }> };
  const { data, error } = await db.rpc("crm_meu_anuncio");
  if (error) return [];
  return ((data as MeuAnuncio[] | null) || []).filter((c) => c && c.campaign_id);
}
