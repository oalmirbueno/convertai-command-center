import { createContext, useContext } from "react";
import { ETAPAS } from "./catalogo";
import { normalizarLink } from "./telas/PreviaDoSite";
import type { EtapaDoMapa } from "./tipos";

/**
 * O que cada cartão do canvas mostra como miniatura, sempre à vista (INF-24 v3):
 * - páginas, checkout, upsell, obrigado...: foto da página (link próprio da etapa);
 * - Anúncios, Orgânico, Instagram...: miniatura do criativo (a escolhida na etapa, ou a primeira lida da Mesa Ads);
 * - WhatsApp: mini conversa com o número/grupo escolhido, ou um lembrete de recuperação;
 * - sem nada disso: um espaço limpo com "Adicionar página" (ou "Escolher criativo").
 */
export interface DadosDasMiniaturas {
  siteSugerido: string | null;
  criativos: string[];
  capasLocais?: Record<string, { imagem: string; origem: string }>;
}

const Contexto = createContext<DadosDasMiniaturas>({ siteSugerido: null, criativos: [] });
export const ProvedorDeMiniaturas = Contexto.Provider;
export const useDadosDasMiniaturas = () => useContext(Contexto);

export type Miniatura =
  | { tipo: "pagina"; url: string; sugerida: boolean }
  | { tipo: "criativo"; imagem: string }
  | { tipo: "whatsapp"; destino: string | null; texto: string | null }
  | { tipo: "vazia"; acao: "Sem página ligada" | "Escolher criativo" | null };

const CANAIS_DE_CRIATIVO = new Set(["anuncio", "organico", "instagram", "facebook", "youtube", "linkedin", "tiktok", "google", "criativo"]);
const WHATS = new Set(["whatsapp_recuperacao", "whatsapp_grupo"]);

export function linkEhDoPerfil(e: EtapaDoMapa) {
  return !!e.url?.trim() && e.escolhas?.link_origem === "perfil";
}

export function linkProprioDaPagina(e: EtapaDoMapa) {
  return normalizarLink(e.url) || normalizarLink(e.escolhas?.link_do_arquivo);
}

export function miniaturaDa(e: EtapaDoMapa, dados: DadosDasMiniaturas): Miniatura {
  if (WHATS.has(e.tipo)) return { tipo: "whatsapp", destino: (e.escolhas && e.escolhas.whatsapp) || null, texto: (e.escolhas && e.escolhas.chat) || null };
  const ehPagina = ETAPAS[e.tipo].forma === "pagina" || !!ETAPAS[e.tipo].previa;
  if (ehPagina) {
    // O link vivo da base já chega em e.url, sem alterar o mapa salvo.
    const proprio = linkProprioDaPagina(e);
    if (!proprio) return e.imagem ? { tipo: "criativo", imagem: e.imagem } : { tipo: "vazia", acao: "Sem página ligada" };
    return e.imagem ? { tipo: "criativo", imagem: e.imagem } : { tipo: "pagina", url: proprio, sugerida: false };
  }
  if (e.imagem) return { tipo: "criativo", imagem: e.imagem };
  if (CANAIS_DE_CRIATIVO.has(e.tipo)) {
    // INF-27: anúncio com link (prévia do anúncio, biblioteca, página de destino) abre ao vivo.
    const doAnuncio = normalizarLink(e.url);
    if (doAnuncio) return { tipo: "pagina", url: doAnuncio, sugerida: false };
    return dados.criativos[0] ? { tipo: "criativo", imagem: dados.criativos[0] } : { tipo: "vazia", acao: "Escolher criativo" };
  }
  const proprio = normalizarLink(e.url);
  if (proprio) return { tipo: "pagina", url: proprio, sugerida: false };
  return { tipo: "vazia", acao: null };
}
