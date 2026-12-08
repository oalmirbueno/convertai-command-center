import { supabase } from "@/integrations/supabase/client";

/**
 * Fontes do mapa: SOMENTE LEITURA (select). Nada aqui escreve em anúncio,
 * verba, WhatsApp ou cliente. Mesa Ads = ads_campaigns, ads_creatives e
 * ads_campaign_daily; Agenda = editorial_posts; WhatsApp = os grupos que o
 * painel já lista (cliente_grupo_whatsapp, só admin lê).
 * KPI sem linha na fonte volta null e aparece como "sem dado".
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

/** Conta Meta da Aceleriq (external_accounts.external_id), nota do Embala em 07/12. */
export const CONTA_META_DA_ACELERIQ = "1871637719955892";

export type AlvoDasFontes = { clienteId: string | null; contaExternaId: string | null };

export interface CampanhaLida { id: string; campaignId: string; nome: string; estado: string | null; objetivo: string | null }
export interface CriativoLido { adId: string; nome: string; conjunto: string | null; campanhaId: string | null; miniatura: string | null; video: boolean; estado: string | null }
export interface ResultadoLido { gasto: number | null; cliques: number | null; impressoes: number | null; conversas: number | null; ate: string | null }
export interface PostLido { id: string; titulo: string; tipo: string | null; estado: string | null }
export interface GrupoDeWhatsLido { clienteId: string; destino: string }

const lista = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);
const str = (v: unknown) => (typeof v === "string" && v ? v : v === null || v === undefined ? null : String(v));

function filtrar<T>(q: T & { eq: (c: string, v: string) => T }, alvo: AlvoDasFontes): T | null {
  if (alvo.clienteId) return q.eq("client_id", alvo.clienteId);
  if (alvo.contaExternaId) return q.eq("external_account_id", alvo.contaExternaId);
  return null;
}

export async function lerContaDaAceleriq(): Promise<string | null> {
  const { data, error } = await db.from("external_accounts").select("id, external_id").eq("external_id", CONTA_META_DA_ACELERIQ).limit(1);
  if (error) return null;
  const linha = lista(data)[0];
  return linha ? str(linha.id) : null;
}

export async function lerCampanhas(alvo: AlvoDasFontes): Promise<CampanhaLida[]> {
  const q = filtrar(db.from("ads_campaigns").select("id, campaign_id, name, effective_status, status, objective"), alvo);
  if (!q) return [];
  const { data, error } = await q.order("updated_at", { ascending: false }).limit(40);
  if (error) throw error;
  return lista(data).map((c) => ({ id: String(c.id), campaignId: String(c.campaign_id), nome: str(c.name) || `Campanha ${c.campaign_id}`, estado: str(c.effective_status) || str(c.status), objetivo: str(c.objective) }));
}

/**
 * A maior imagem que o criativo tem (t145u: miniaturas borradas). O thumbnail_url da Meta vem com
 * 64 px; a imagem cheia está em creative.image_url, no link_data.picture ou no video_data.image_url
 * (mesma ordem de extrairCopyDoRaw, mesa-ads/calculos.ts). O thumbnail fica por último.
 */
export function imagemGrande(a: Record<string, unknown>): string | null {
  return str(a.image_url) || str(a.img_criativo) || str(a.img_link) || str(a.img_video) || str(a.thumbnail_url);
}

export async function lerCriativos(alvo: AlvoDasFontes, campanhaId?: string | null): Promise<CriativoLido[]> {
  let q = filtrar(db.from("ads_creatives").select("ad_id, ad_name, adset_name, campaign_id, thumbnail_url, image_url, video_id, effective_status, titulo, img_criativo:raw->creative->>image_url, img_link:raw->creative->object_story_spec->link_data->>picture, img_video:raw->creative->object_story_spec->video_data->>image_url"), alvo);
  if (!q) return [];
  if (campanhaId) q = q.eq("campaign_id", campanhaId);
  const { data, error } = await q.order("updated_at", { ascending: false }).limit(60);
  if (error) throw error;
  return lista(data).map((a) => ({
    adId: String(a.ad_id),
    nome: str(a.ad_name) || str(a.titulo) || `Anúncio ${a.ad_id}`,
    conjunto: str(a.adset_name),
    campanhaId: str(a.campaign_id),
    miniatura: imagemGrande(a),
    video: !!a.video_id,
    estado: str(a.effective_status),
  }));
}

const TIPOS_DE_CONVERSA = ["onsite_conversion.messaging_conversation_started_7d", "messaging_conversation_started_7d"];

export async function lerResultados(alvo: AlvoDasFontes, campanhaId?: string | null, dias = 30): Promise<ResultadoLido> {
  const vazio: ResultadoLido = { gasto: null, cliques: null, impressoes: null, conversas: null, ate: null };
  const desde = new Date(Date.now() - dias * 86400000).toISOString().slice(0, 10);
  let q = filtrar(db.from("ads_campaign_daily").select("campaign_id, day, spend, clicks, impressions, actions"), alvo);
  if (!q) return vazio;
  if (campanhaId) q = q.eq("campaign_id", campanhaId);
  const { data, error } = await q.gte("day", desde).order("day", { ascending: false }).limit(1000);
  if (error) throw error;
  const linhas = lista(data);
  if (!linhas.length) return vazio;
  let gasto = 0, cliques = 0, impressoes = 0, conversas = 0, temConversa = false;
  for (const l of linhas) {
    gasto += Number(l.spend) || 0;
    cliques += Number(l.clicks) || 0;
    impressoes += Number(l.impressions) || 0;
    for (const a of lista(l.actions)) if (TIPOS_DE_CONVERSA.indexOf(String(a.action_type)) >= 0) { conversas += Number(a.value) || 0; temConversa = true; }
  }
  return { gasto, cliques, impressoes, conversas: temConversa ? conversas : null, ate: str(linhas[0].day) };
}

export async function lerPostsDaAgenda(clienteId: string | null): Promise<PostLido[]> {
  if (!clienteId) return [];
  const { data, error } = await db.from("editorial_posts").select("id, title, content_type, production_status").eq("client_id", clienteId).is("archived_at", null).order("created_at", { ascending: false }).limit(24);
  if (error) throw error;
  return lista(data).map((p) => ({ id: String(p.id), titulo: str(p.title) || "Post sem título", tipo: str(p.content_type), estado: str(p.production_status) }));
}

export async function lerGruposDeWhatsapp(): Promise<GrupoDeWhatsLido[]> {
  const { data, error } = await db.from("cliente_grupo_whatsapp").select("client_id, recipient").limit(200);
  if (error) return [];
  return lista(data).map((g) => ({ clienteId: String(g.client_id), destino: String(g.recipient) }));
}

/** Número na tela (pt-BR). null → "sem dado". Gasto sem símbolo: a moeda é a da conta. */
export function numeroNaTela(v: number | null | undefined, casas = 0): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "sem dado";
  return v.toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas });
}

export interface LinkSugerido { rotulo: string; url: string }

/**
 * Páginas que o painel já conhece (leitura): o site do cliente que veio do perfil do
 * Instagram (social_client_identity.website) ou, sem cliente, o site da agência
 * (agencia_dados.site). Erro de leitura vira lista vazia: é só sugestão.
 */
export async function lerSitesDoDono(clienteId: string | null): Promise<LinkSugerido[]> {
  try {
    if (clienteId) {
      const { data } = await db.from("social_client_identity").select("website, captured_at").eq("client_id", clienteId).order("captured_at", { ascending: false }).limit(3);
      return lista(data).flatMap((l) => (str(l.website) ? [{ rotulo: "Site do cliente (perfil)", url: String(l.website) }] : [])).slice(0, 1);
    }
    const { data } = await db.from("agencia_dados").select("site").limit(1);
    return lista(data).flatMap((l) => (str(l.site) ? [{ rotulo: "Site da Aceleriq", url: String(l.site) }] : []));
  } catch {
    return [];
  }
}

/** Sugestões de link para uma etapa de página sem link: o que o painel já sabe do dono; para a Aceleriq, o site público dela. */
export function sugerirLinks(e: { url?: string }, clienteId: string | null, lidos: LinkSugerido[]): LinkSugerido[] {
  if (e.url) return [];
  const todos = [...lidos];
  if (!clienteId && !todos.length) todos.push({ rotulo: "Site da Aceleriq", url: "https://aceleriq.com" });
  const vistos = new Set<string>();
  return todos.filter((l) => (vistos.has(l.url) ? false : (vistos.add(l.url), true)));
}
