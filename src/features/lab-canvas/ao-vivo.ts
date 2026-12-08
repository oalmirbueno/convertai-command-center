import { createContext, useContext } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { lerResultados, numeroNaTela, type AlvoDasFontes, type ResultadoLido } from "./fontes";
import type { EtapaDoMapa, MetricaDaEtapa } from "./tipos";

/**
 * Números AO VIVO do funil (v4, leva B). Tudo SELECT, com o JWT de quem está logado (RLS de
 * sempre); nenhuma escrita. Atualiza sozinho a cada 60 s (polling curto do react-query) e quando
 * a aba volta ao foco. Sem fonte no painel = estado "conectar" (nunca número inventado).
 *
 * Fontes reais mapeadas (08/12):
 * - Mesa Ads: ads_campaigns (ativas), ads_campaign_daily (gasto, cliques, impressões, conversas, 30 dias).
 * - Vendas/checkout: vendas_eventos (webhook Kiwify/Hotmart/Stripe/Mercado Pago/Asaas do vendas-webhook):
 *   compra aprovada, carrinho abandonado, Pix/boleto gerado, reembolso. Só tipo/valor/gateway/data (sem e-mail,
 *   nome ou telefone do comprador). Mais ads_sales (vendas lançadas na Mesa Ads).
 * - Agenda: editorial_publications (agendadas e publicadas). Estúdio: estudio_trabalhos (artes do período).
 * - WhatsApp: só os grupos que o painel lista (cliente_grupo_whatsapp). Conversas/instâncias NÃO têm fonte
 *   legível no painel (ficam na Evolution, que não tocamos) → "conectar".
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;
const lista = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);
const desde = (dias: number) => new Date(Date.now() - dias * 86400000).toISOString();

export type EstadoDaFonte = "ao_vivo" | "sem_eventos" | "conectar" | "erro";

export interface VendasAoVivo {
  estado: EstadoDaFonte;
  gateways: string[];
  compras: number;
  receita: number | null;
  carrinhos: number;
  pix: number;
  boletos: number;
  reembolsos: number;
  manuais: number;
  receitaManual: number | null;
}
export interface AgendaAoVivo { estado: EstadoDaFonte; agendadas: number; publicadas: number; artes: number }
export interface WhatsAoVivo { estado: EstadoDaFonte; grupos: number }
export interface AdsAoVivo { estado: EstadoDaFonte; ativas: number; r: ResultadoLido }

export interface DonoAoVivo { alvo: AlvoDasFontes; clienteId: string | null; ehAceleriq: boolean }

async function lerVendas(d: DonoAoVivo): Promise<VendasAoVivo> {
  const base: VendasAoVivo = { estado: "conectar", gateways: [], compras: 0, receita: null, carrinhos: 0, pix: 0, boletos: 0, reembolsos: 0, manuais: 0, receitaManual: null };
  if (!d.clienteId && !d.ehAceleriq) return base;
  const filtro = (q: { eq: (c: string, v: string) => unknown; or: (s: string) => unknown; is: (c: string, v: null) => unknown }) =>
    d.ehAceleriq ? (d.clienteId ? q.or(`client_id.is.null,client_id.eq.${d.clienteId}`) : q.is("client_id", null)) : q.eq("client_id", d.clienteId as string);
  const integ = await (filtro(db.from("vendas_integracoes").select("gateway, ativo")) as { eq: (c: string, v: boolean) => Promise<{ data: unknown; error: unknown }> }).eq("ativo", true);
  const ev = await (filtro(db.from("vendas_eventos").select("tipo, valor, gateway, recebido_em")) as { gte: (c: string, v: string) => { limit: (n: number) => Promise<{ data: unknown; error: unknown }> } }).gte("recebido_em", desde(30)).limit(5000);
  const vendasMesa = d.clienteId ? await db.from("ads_sales").select("value, quantity, sold_at").eq("client_id", d.clienteId).gte("sold_at", desde(30)).limit(2000) : { data: [], error: null };
  const gateways = integ.error ? [] : Array.from(new Set(lista(integ.data).map((g) => String(g.gateway))));
  const r: VendasAoVivo = { ...base, gateways };
  let soma = 0, temValor = false;
  for (const e of ev.error ? [] : lista(ev.data)) {
    const t = String(e.tipo);
    if (t === "compra_aprovada" || t === "assinatura_renovada") { r.compras++; if (e.valor !== null && e.valor !== undefined) { soma += Number(e.valor) || 0; temValor = true; } }
    else if (t === "carrinho_abandonado") r.carrinhos++;
    else if (t === "pix_gerado") r.pix++;
    else if (t === "boleto_gerado") r.boletos++;
    else if (t === "reembolso" || t === "chargeback") r.reembolsos++;
  }
  r.receita = temValor ? soma : null;
  let somaM = 0, temM = false;
  for (const v of vendasMesa.error ? [] : lista(vendasMesa.data)) { r.manuais += Number(v.quantity) || 1; if (v.value !== null && v.value !== undefined) { somaM += Number(v.value) || 0; temM = true; } }
  r.receitaManual = temM ? somaM : null;
  const temEventos = !ev.error && lista(ev.data).length > 0;
  r.estado = ev.error && integ.error ? "erro" : gateways.length || temEventos ? (temEventos ? "ao_vivo" : "sem_eventos") : r.manuais ? "ao_vivo" : "conectar";
  return r;
}

async function lerAgenda(d: DonoAoVivo): Promise<AgendaAoVivo> {
  if (!d.clienteId) return { estado: "conectar", agendadas: 0, publicadas: 0, artes: 0 };
  const agora = new Date().toISOString();
  const [ag, pub, art] = await Promise.all([
    db.from("editorial_publications").select("id", { count: "exact", head: true }).eq("client_id", d.clienteId).eq("status", "scheduled").gte("scheduled_at", agora),
    db.from("editorial_publications").select("id", { count: "exact", head: true }).eq("client_id", d.clienteId).eq("status", "published").gte("published_at", desde(30)),
    db.from("estudio_trabalhos").select("id", { count: "exact", head: true }).eq("client_id", d.clienteId).gte("criado_em", desde(30)),
  ]);
  if (ag.error && pub.error) return { estado: "erro", agendadas: 0, publicadas: 0, artes: 0 };
  const agendadas = ag.count || 0, publicadas = pub.count || 0, artes = art.error ? 0 : art.count || 0;
  return { estado: agendadas || publicadas || artes ? "ao_vivo" : "sem_eventos", agendadas, publicadas, artes };
}

async function lerWhats(d: DonoAoVivo): Promise<WhatsAoVivo> {
  if (!d.clienteId) return { estado: "conectar", grupos: 0 };
  const { count, error } = await db.from("cliente_grupo_whatsapp").select("client_id", { count: "exact", head: true }).eq("client_id", d.clienteId);
  if (error) return { estado: "conectar", grupos: 0 };
  return { estado: count ? "ao_vivo" : "conectar", grupos: count || 0 };
}

async function lerAds(d: DonoAoVivo): Promise<AdsAoVivo> {
  const vazio: ResultadoLido = { gasto: null, cliques: null, impressoes: null, conversas: null, ate: null };
  const a = d.alvo;
  if (!a.clienteId && !a.contaExternaId) return { estado: "conectar", ativas: 0, r: vazio };
  const q = db.from("ads_campaigns").select("id", { count: "exact", head: true }).eq("effective_status", "ACTIVE");
  const [ativas, r] = await Promise.all([a.clienteId ? q.eq("client_id", a.clienteId) : q.eq("external_account_id", a.contaExternaId), lerResultados(a).catch(() => vazio)]);
  return { estado: r.gasto !== null || ativas.count ? "ao_vivo" : "sem_eventos", ativas: ativas.error ? 0 : ativas.count || 0, r };
}

const VIVO = { refetchInterval: 60_000, staleTime: 30_000, refetchOnWindowFocus: true } as const;

export function useAoVivo(d: DonoAoVivo, ativo: boolean) {
  const chave = [d.alvo.clienteId, d.alvo.contaExternaId, d.clienteId, d.ehAceleriq];
  const ads = useQuery({ queryKey: ["lab-canvas", "ao-vivo", "ads", ...chave], queryFn: () => lerAds(d), enabled: ativo, ...VIVO });
  const vendas = useQuery({ queryKey: ["lab-canvas", "ao-vivo", "vendas", ...chave], queryFn: () => lerVendas(d), enabled: ativo, ...VIVO });
  const agenda = useQuery({ queryKey: ["lab-canvas", "ao-vivo", "agenda", ...chave], queryFn: () => lerAgenda(d), enabled: ativo, ...VIVO });
  const whats = useQuery({ queryKey: ["lab-canvas", "ao-vivo", "whats", ...chave], queryFn: () => lerWhats(d), enabled: ativo, ...VIVO });
  const atualizado = Math.max(ads.dataUpdatedAt || 0, vendas.dataUpdatedAt || 0, agenda.dataUpdatedAt || 0, whats.dataUpdatedAt || 0);
  return { ads: ads.data, vendas: vendas.data, agenda: agenda.data, whats: whats.data, carregando: ads.isLoading || vendas.isLoading, buscando: ads.isFetching || vendas.isFetching || agenda.isFetching || whats.isFetching, atualizado };
}

export type AoVivo = ReturnType<typeof useAoVivo>;
export const ContextoAoVivo = createContext<AoVivo | null>(null);
export const useNumerosAoVivo = () => useContext(ContextoAoVivo);

/** Onde conectar cada fonte que falta (telas que o painel já tem). */
export const ONDE_CONECTAR = { ads: "/mesa-ads", vendas: "/membros/administrar", agenda: "/calendario", whats: "/grupos" } as const;

const moeda = (v: number | null) => (v === null ? "sem dado" : `R$ ${numeroNaTela(v, 2)}`);

/** Métrica viva de uma etapa (ou null quando o tipo não tem número no painel). */
export function metricaAoVivo(e: EtapaDoMapa, v: AoVivo | null): (MetricaDaEtapa & { conectar?: string }) | null {
  if (!v) return null;
  const t = e.tipo;
  const vend = v.vendas;
  if (["anuncio", "facebook", "campanha", "resultado", "conjunto"].includes(t)) {
    if (!v.ads || v.ads.estado === "conectar") return { rotulo: "Mesa Ads", valor: null, fonte: "conectar", conectar: ONDE_CONECTAR.ads };
    if (v.ads.r.conversas !== null) return { rotulo: "Conversas 30d", valor: numeroNaTela(v.ads.r.conversas), fonte: "Mesa Ads" };
    return { rotulo: "Gasto 30d", valor: v.ads.r.gasto === null ? null : numeroNaTela(v.ads.r.gasto, 2), fonte: "Mesa Ads" };
  }
  // O total do gateway vale para o funil inteiro: só aparece onde a venda acontece (não repete em cada página).
  if (["checkout", "comprou", "obrigado"].includes(t)) {
    if (!vend || vend.estado === "conectar") return { rotulo: "Vendas", valor: null, fonte: "conectar", conectar: ONDE_CONECTAR.vendas };
    if (t === "checkout" && vend.pix + vend.boletos) return { rotulo: "Compras 30d", valor: `${numeroNaTela(vend.compras)} · ${numeroNaTela(vend.pix + vend.boletos)} Pix/boleto`, fonte: vend.gateways.join(", ") || "vendas" };
    return { rotulo: "Compras 30d", valor: numeroNaTela(vend.compras + (t === "comprou" ? vend.manuais : 0)), fonte: vend.gateways.join(", ") || "vendas" };
  }
  if (t === "whatsapp_recuperacao") {
    if (!vend || vend.estado === "conectar") return { rotulo: "Carrinhos", valor: null, fonte: "conectar", conectar: ONDE_CONECTAR.vendas };
    return { rotulo: "Carrinhos 30d", valor: numeroNaTela(vend.carrinhos), fonte: vend.gateways.join(", ") || "vendas" };
  }
  if (t === "whatsapp_grupo") {
    if (!v.whats || v.whats.estado === "conectar") return { rotulo: "Grupos", valor: null, fonte: "conectar", conectar: ONDE_CONECTAR.whats };
    return { rotulo: "Grupos", valor: numeroNaTela(v.whats.grupos), fonte: "painel" };
  }
  if (["organico", "instagram", "tiktok", "youtube", "linkedin"].includes(t)) {
    if (!v.agenda || v.agenda.estado === "conectar") return { rotulo: "Agenda", valor: null, fonte: "conectar", conectar: ONDE_CONECTAR.agenda };
    return { rotulo: "Agendados", valor: numeroNaTela(v.agenda.agendadas), fonte: "Agenda" };
  }
  return null;
}

/** Chips da faixa "ao vivo" do topo. */
export function chipsAoVivo(v: AoVivo): (MetricaDaEtapa & { conectar?: string })[] {
  const c: (MetricaDaEtapa & { conectar?: string })[] = [];
  if (!v.ads || v.ads.estado === "conectar") c.push({ rotulo: "Mesa Ads", valor: null, fonte: "conectar", conectar: ONDE_CONECTAR.ads });
  else {
    c.push({ rotulo: "Gasto 30d", valor: v.ads.r.gasto === null ? null : numeroNaTela(v.ads.r.gasto, 2), fonte: "Mesa Ads" });
    c.push({ rotulo: "Conversas", valor: v.ads.r.conversas === null ? null : numeroNaTela(v.ads.r.conversas), fonte: "Mesa Ads" });
    c.push({ rotulo: "Campanhas ativas", valor: numeroNaTela(v.ads.ativas), fonte: "Mesa Ads" });
  }
  const vd = v.vendas;
  if (!vd || vd.estado === "conectar") c.push({ rotulo: "Vendas (checkout)", valor: null, fonte: "conectar", conectar: ONDE_CONECTAR.vendas });
  else {
    c.push({ rotulo: "Compras 30d", valor: numeroNaTela(vd.compras), fonte: vd.gateways.join(", ") || "vendas" });
    c.push({ rotulo: "Receita 30d", valor: moeda(vd.receita), fonte: vd.gateways.join(", ") || "vendas" });
    c.push({ rotulo: "Carrinhos", valor: numeroNaTela(vd.carrinhos), fonte: vd.gateways.join(", ") || "vendas" });
  }
  if (!v.agenda || v.agenda.estado === "conectar") c.push({ rotulo: "Agenda", valor: null, fonte: "conectar", conectar: ONDE_CONECTAR.agenda });
  else c.push({ rotulo: "Posts agendados", valor: numeroNaTela(v.agenda.agendadas), fonte: "Agenda" });
  c.push({ rotulo: "Conversas de WhatsApp", valor: null, fonte: "conectar", conectar: ONDE_CONECTAR.whats });
  return c;
}
