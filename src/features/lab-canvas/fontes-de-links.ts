import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { urlValida } from "../../../supabase/functions/mcp-server/modulos/links-do-cliente";
import type { AlvoDasFontes } from "./fontes";
import type { LinkDetectado } from "./opcoes-de-link";

/**
 * Leva D (t147u): links que o painel JÁ conhece do dono do mapa, sem ninguém cadastrar
 * (somente leitura; cada fonte que falhar fica vazia, é só sugestão):
 * - ads_creatives.raw: destino do anúncio (link_data.link, call_to_action do vídeo, asset_feed_spec.link_urls) + miniatura;
 * - social_client_identity.website: site do perfil do Instagram;
 * - casa_sites.endereco / dominios_personalizados e casa_dominios.dominio: sites e domínios da casa;
 * - sites.integracoes.whatsapp (Mesa Site): WhatsApp ligado no site;
 * - lab_projetos.canvas: links já usados em outros mapas (Lab clássico: dados.link, link_externo,
 *   link_pagamento, dominio, url_base; Lab canvas: etapas[].url);
 * - membros_produtos (só no mapa da Aceleriq): landing_url e checkout_url dos produtos publicados;
 * - agencia_dados.site: o site da Aceleriq (sempre como opção).
 * A base (profiles.services_config.links), cliente_redes_sociais e external_accounts vêm de
 * src/lib/linksDoCliente.ts.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

const lista = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);
const txt = (v: unknown) => (typeof v === "string" ? v.trim() : "");

async function seguro<T>(fn: () => Promise<T>, vazio: T): Promise<T> {
  try { return await fn(); } catch { return vazio; }
}

function linksDoCanvas(canvas: unknown, nomeDoMapa: string, saida: LinkDetectado[]) {
  const c = canvas && typeof canvas === "object" ? (canvas as Record<string, unknown>) : {};
  // Lab clássico: nos[].dados
  for (const n of lista(c.nos)) {
    const d = n.dados && typeof n.dados === "object" ? (n.dados as Record<string, unknown>) : {};
    const nome = txt(d.nome) || txt(d.titulo) || nomeDoMapa;
    for (const k of ["link", "link_externo", "link_pagamento", "url_base", "dominio"]) {
      const u = urlValida(txt(d[k]));
      if (u) saida.push({ link: u, rotulo: `${nome}${k === "link_pagamento" ? " (pagamento)" : ""}`.slice(0, 80), origem: "lab" });
    }
  }
  // Lab canvas: raiz.etapas[].url e filhos
  const visitar = (nivel: unknown) => {
    const n = nivel && typeof nivel === "object" ? (nivel as Record<string, unknown>) : {};
    for (const e of lista(n.etapas)) {
      const u = urlValida(txt(e.url));
      if (u) saida.push({ link: u, rotulo: `${txt(e.titulo) || "Etapa"} · ${nomeDoMapa}`.slice(0, 80), origem: "lab" });
    }
    const f = n.filhos && typeof n.filhos === "object" ? Object.values(n.filhos as Record<string, unknown>) : [];
    f.forEach(visitar);
  };
  visitar(c.raiz);
}

export async function lerFontesDetectadas(clienteId: string | null, alvo: AlvoDasFontes, ehAceleriq: boolean): Promise<LinkDetectado[]> {
  const saida: LinkDetectado[] = [];
  const porCliente = (q: { eq: (c: string, v: string) => unknown }) => (clienteId ? q.eq("client_id", clienteId) : null);
  const tarefas: Promise<void>[] = [];

  // Destino dos anúncios (cliente ou conta da Aceleriq).
  if (alvo.clienteId || alvo.contaExternaId) tarefas.push(seguro(async () => {
    let q = db.from("ads_creatives").select("ad_name, campaign_id, thumbnail_url, image_url, dest_link:raw->creative->object_story_spec->link_data->>link, dest_cta:raw->creative->object_story_spec->video_data->call_to_action->value->>link, dest_feed:raw->creative->asset_feed_spec->link_urls->0->>website_url");
    q = alvo.clienteId ? q.eq("client_id", alvo.clienteId) : q.eq("external_account_id", alvo.contaExternaId);
    const { data } = await q.limit(300);
    for (const l of lista(data)) {
      const u = urlValida(txt(l.dest_link) || txt(l.dest_cta) || txt(l.dest_feed));
      if (u) saida.push({ link: u, rotulo: txt(l.ad_name).slice(0, 80) || "Anúncio", origem: "anuncio", miniatura: txt(l.image_url) || txt(l.thumbnail_url) || null });
    }
  }, undefined));

  if (clienteId) {
    tarefas.push(seguro(async () => {
      const { data } = await porCliente(db.from("social_client_identity").select("website, username, captured_at")) as { data: unknown };
      for (const l of lista(data)) {
        const u = urlValida(txt(l.website));
        if (u) saida.push({ link: u, rotulo: txt(l.username) ? `Site no perfil @${txt(l.username)}` : "Site do perfil", origem: "perfil" });
        const user = txt(l.username).replace(/^@/, "");
        if (user && /^[A-Za-z0-9._]+$/.test(user)) saida.push({ link: `https://instagram.com/${user}`, rotulo: `Instagram @${user}`, origem: "perfil" });
      }
    }, undefined));
    tarefas.push(seguro(async () => {
      const { data } = await db.from("casa_sites").select("nome, endereco, dominios_personalizados").eq("client_id", clienteId).is("arquivado_em", null).limit(20);
      for (const l of lista(data)) {
        for (const e of [txt(l.endereco), ...(Array.isArray(l.dominios_personalizados) ? (l.dominios_personalizados as unknown[]).map(txt) : [])]) {
          const u = urlValida(e);
          if (u) saida.push({ link: u, rotulo: txt(l.nome) || "Site", origem: "site_casa" });
        }
      }
    }, undefined));
    tarefas.push(seguro(async () => {
      const { data } = await db.from("casa_dominios").select("dominio").eq("client_id", clienteId).is("arquivado_em", null).limit(20);
      for (const l of lista(data)) { const u = urlValida(txt(l.dominio)); if (u) saida.push({ link: u, rotulo: txt(l.dominio), origem: "dominio" }); }
    }, undefined));
    tarefas.push(seguro(async () => {
      const { data } = await db.from("sites").select("nome, whats:integracoes->whatsapp").eq("client_id", clienteId).is("arquivado_em", null).limit(10);
      for (const l of lista(data)) {
        const w = l.whats && typeof l.whats === "object" ? (l.whats as Record<string, unknown>) : {};
        const numero = txt(String(w.numero ?? "")).replace(/\D/g, "");
        if (w.ligado && numero.length >= 10) saida.push({ link: `https://wa.me/${numero}`, rotulo: `WhatsApp do site ${txt(l.nome)}`.trim(), origem: "mesa_site" });
      }
    }, undefined));
    tarefas.push(seguro(async () => {
      const { data } = await db.from("lab_projetos").select("nome, canvas").eq("client_id", clienteId).order("updated_at", { ascending: false }).limit(20);
      for (const l of lista(data)) linksDoCanvas(l.canvas, txt(l.nome) || "Mapa", saida);
    }, undefined));
  }

  if (ehAceleriq) tarefas.push(seguro(async () => {
    const { data } = await db.from("membros_produtos").select("titulo, landing_url, checkout_url, estado, capa_url").eq("estado", "publicado").order("ordem", { ascending: true }).limit(40);
    for (const l of lista(data)) {
      const landing = urlValida(txt(l.landing_url));
      const checkout = urlValida(txt(l.checkout_url));
      const link = landing || checkout;
      if (link) saida.push({ link, rotulo: txt(l.titulo) || "Produto", origem: "produto_aceleriq", miniatura: txt(l.capa_url) || null, par: { landing, checkout } });
    }
  }, undefined));

  tarefas.push(seguro(async () => {
    const { data } = await db.from("agencia_dados").select("site").limit(1);
    const u = urlValida(txt(lista(data)[0]?.site));
    saida.push({ link: u || "https://aceleriq.com", rotulo: "Site da Aceleriq", origem: "aceleriq" });
  }, undefined));

  await Promise.all(tarefas);
  if (!saida.some((d) => d.origem === "aceleriq")) saida.push({ link: "https://aceleriq.com", rotulo: "Site da Aceleriq", origem: "aceleriq" });
  return saida;
}

export const chaveDasFontes = (clienteId: string | null, alvo: AlvoDasFontes, ehAceleriq: boolean) => ["lab-canvas", "fontes-de-links", clienteId, alvo.clienteId, alvo.contaExternaId, ehAceleriq] as const;

export function useFontesDeLinks(clienteId: string | null, alvo: AlvoDasFontes, ehAceleriq: boolean, ativo = true) {
  const q = useQuery({ queryKey: chaveDasFontes(clienteId, alvo, ehAceleriq), queryFn: () => lerFontesDetectadas(clienteId, alvo, ehAceleriq), enabled: ativo, staleTime: 120_000 });
  return { detectados: q.data || [], carregando: q.isLoading && ativo };
}
