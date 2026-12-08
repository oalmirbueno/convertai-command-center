import type { Rede } from "../../../supabase/functions/mcp-server/modulos/links-do-cliente";
import type { TipoDeEtapa } from "./tipos";

/**
 * Leva D (t147u): que link cada tipo de nó do canvas usa. Tabela única: o seletor do pop-up,
 * a propagação automática e o teste de cobertura leem daqui. Todo tipo tem um campo ou um
 * motivo escrito para não ter (o teste confere os 40 tipos).
 *
 * - pagina: página do produto (landing/vendas/captura/obrigado...), puxa produto.landing da base;
 * - checkout: link de pagamento, puxa produto.checkout;
 * - grupo: grupo/comunidade/canal (convite), puxa grupos da base;
 * - whatsapp: conversa ou grupo de WhatsApp (recuperação), puxa grupos + links de WhatsApp detectados;
 * - rede: perfil da rede social, puxa redes da base e as conectadas.
 */

export type TipoDeCampo = "pagina" | "checkout" | "grupo" | "whatsapp" | "rede";
export interface CampoDeLink { tipo: TipoDeCampo; rotulo: string; rede?: Rede }

const PAGINA = (rotulo = "Página"): CampoDeLink => ({ tipo: "pagina", rotulo });
const REDE = (rede: Rede, rotulo: string): CampoDeLink => ({ tipo: "rede", rede, rotulo });

export const CAMPOS_DA_ETAPA: Record<TipoDeEtapa, CampoDeLink | null> = {
  anuncio: PAGINA("Destino dos anúncios"),
  organico: REDE("instagram", "Perfil (Instagram)"),
  instagram: REDE("instagram", "Perfil do Instagram"),
  facebook: PAGINA("Destino dos anúncios"),
  youtube: REDE("youtube", "Canal do YouTube"),
  linkedin: REDE("linkedin", "Perfil do LinkedIn"),
  google: PAGINA("Site (Google / SEO)"),
  tiktok: REDE("tiktok", "Perfil do TikTok"),
  email_canal: PAGINA("Link do e-mail"),
  indicacao: PAGINA("Link de indicação"),
  pagina_vendas: PAGINA("Página de vendas"),
  pagina_captura: PAGINA("Página de captura"),
  landing: PAGINA("Landing page"),
  vsl: PAGINA("Página da VSL"),
  quiz: PAGINA("Página do quiz"),
  webinar: PAGINA("Página do webinar"),
  aplicacao: PAGINA("Formulário de aplicação"),
  home: PAGINA("Site / home"),
  checkout: { tipo: "checkout", rotulo: "Checkout" },
  order_bump: { tipo: "checkout", rotulo: "Checkout do order bump" },
  upsell: PAGINA("Página do upsell"),
  downsell: PAGINA("Página do downsell"),
  comprou: { tipo: "checkout", rotulo: "Produto comprado (checkout)" },
  obrigado: PAGINA("Página de obrigado"),
  membros: PAGINA("Área de membros"),
  email_pos: PAGINA("Link do e-mail"),
  email_remarketing: PAGINA("Link do e-mail"),
  lista_email: PAGINA("Página de inscrição"),
  whatsapp_recuperacao: { tipo: "whatsapp", rotulo: "WhatsApp ou grupo" },
  whatsapp_grupo: { tipo: "grupo", rotulo: "Grupo ou comunidade" },
  remarketing: PAGINA("Página que gera o público"),
  pixel: PAGINA("Página com o pixel"),
  call: PAGINA("Link de agendamento"),
  espera: null,
  campanha: PAGINA("Destino da campanha"),
  conjunto: PAGINA("Destino do conjunto"),
  publico: PAGINA("Página do público"),
  criativo: PAGINA("Destino do criativo"),
  resultado: null,
  nota: PAGINA("Link da nota"),
};

/** Os dois tipos sem link, com o porquê (vai para a matriz do PROGRESSO.md). */
export const SEM_LINK_PORQUE: Partial<Record<TipoDeEtapa, string>> = {
  espera: "só tempo entre etapas (não tem endereço)",
  resultado: "leitura dos números da Mesa Ads (escolhe campanha, não link)",
};

export function campoDaEtapa(tipo: string): CampoDeLink | null {
  return (CAMPOS_DA_ETAPA as Record<string, CampoDeLink | null>)[tipo] ?? null;
}

/** Nós que recebem a página do produto sozinhos quando um produto é escolhido perto deles. */
export const RECEBEM_PAGINA_DO_PRODUTO: TipoDeEtapa[] = ["pagina_vendas", "landing", "vsl", "pagina_captura"];
/** Nós que recebem o checkout do produto sozinhos. */
export const RECEBEM_CHECKOUT_DO_PRODUTO: TipoDeEtapa[] = ["checkout"];
