import {
  BadgeCheck, BarChart3, ClipboardList, CreditCard, Crosshair, Facebook, FileText, Globe, GraduationCap, Home, Hourglass, Image as IconeImagem,
  Instagram, Layers, LayoutTemplate, Linkedin, ListChecks, ListPlus, Mail, MailCheck, MailPlus, Megaphone, MessageCircle, MessagesSquare,
  Music2, Phone, PlayCircle, Presentation, Repeat, Search, ShoppingCart, Sparkles, StickyNote, Target, TrendingDown, TrendingUp, Users, UsersRound,
  Rocket, Star, Heart, Zap, Gift, Flag, Bot, Calendar, DollarSign, Video,
  type LucideIcon,
} from "lucide-react";
import type { TipoDeEtapa } from "./tipos";

/** Como a etapa aparece: página (miniatura de navegador), canal (ícone redondo) ou bloco (quadrado pastel, estilo Make). */
export type FormaDaEtapa = "pagina" | "canal" | "bloco";

export type GrupoDaEtapa = "Tráfego" | "Páginas" | "Compra" | "Relacionamento" | "Anúncios" | "Outros";

export interface DefinicaoDaEtapa {
  rotulo: string;
  icone: LucideIcon;
  forma: FormaDaEtapa;
  grupo: GrupoDaEtapa;
  /** Tom pastel do bloco (fundo) e a cor do ícone. */
  fundo: string;
  cor: string;
  /** Aceita link com prévia viva (página, checkout, pixel). */
  previa?: boolean;
  /** Clicar abre um canvas filho (pastas e subpastas). */
  abreFilho?: boolean;
  canal?: string;
  ferramenta?: string;
  motor?: string;
}

// Pastéis sobre branco, com ícone em tom escuro (contraste AA no ícone grande).
const LIMA = { fundo: "#E6F6E6", cor: "#007A00" };
const MENTA = { fundo: "#DDF5EA", cor: "#0B6B47" };
const CEU = { fundo: "#E1EEFF", cor: "#1D4ED8" };
const LILAS = { fundo: "#EDE7FF", cor: "#5B3CC4" };
const PESSEGO = { fundo: "#FFE9DC", cor: "#B4410F" };
const ROSA = { fundo: "#FFE4EC", cor: "#B4235A" };
const AREIA = { fundo: "#FFF3CC", cor: "#8A6100" };
const GELO = { fundo: "#EEF0F2", cor: "#2B2F33" };

export const ETAPAS: Record<TipoDeEtapa, DefinicaoDaEtapa> = {
  anuncio: { rotulo: "Anúncios", icone: Megaphone, forma: "canal", grupo: "Tráfego", ...CEU, abreFilho: true, canal: "Meta Ads", ferramenta: "Gerenciador de anúncios", motor: "Mesa Ads" },
  organico: { rotulo: "Orgânico", icone: Sparkles, forma: "canal", grupo: "Tráfego", ...LIMA, canal: "Redes sociais", ferramenta: "Agenda", motor: "Mesa Geral" },
  instagram: { rotulo: "Instagram", icone: Instagram, forma: "canal", grupo: "Tráfego", ...ROSA, canal: "Instagram", ferramenta: "Agenda", motor: "Mesa Geral" },
  facebook: { rotulo: "Facebook Ads", icone: Facebook, forma: "canal", grupo: "Tráfego", ...CEU, abreFilho: true, canal: "Facebook", ferramenta: "Gerenciador de anúncios", motor: "Mesa Ads" },
  youtube: { rotulo: "YouTube", icone: PlayCircle, forma: "canal", grupo: "Tráfego", ...PESSEGO, canal: "YouTube", motor: "Mesa de Vídeos" },
  linkedin: { rotulo: "LinkedIn", icone: Linkedin, forma: "canal", grupo: "Tráfego", ...CEU, canal: "LinkedIn" },
  google: { rotulo: "Google / SEO", icone: Search, forma: "canal", grupo: "Tráfego", ...AREIA, canal: "Google" },
  tiktok: { rotulo: "TikTok", icone: Music2, forma: "canal", grupo: "Tráfego", ...GELO, canal: "TikTok" },
  email_canal: { rotulo: "E-mail", icone: Mail, forma: "canal", grupo: "Tráfego", ...LILAS, canal: "E-mail" },
  indicacao: { rotulo: "Indicação", icone: Users, forma: "canal", grupo: "Tráfego", ...MENTA, canal: "Indicação" },

  pagina_vendas: { rotulo: "Página de vendas", icone: LayoutTemplate, forma: "pagina", grupo: "Páginas", ...LIMA, previa: true, ferramenta: "Site", motor: "Mesa de Site" },
  pagina_captura: { rotulo: "Página de captura", icone: ClipboardList, forma: "pagina", grupo: "Páginas", ...LIMA, previa: true, ferramenta: "Site", motor: "Mesa de Site" },
  landing: { rotulo: "Landing page", icone: Globe, forma: "pagina", grupo: "Páginas", ...LIMA, previa: true, ferramenta: "Site", motor: "Mesa de Site" },
  vsl: { rotulo: "VSL", icone: PlayCircle, forma: "pagina", grupo: "Páginas", ...PESSEGO, previa: true, ferramenta: "Vídeo", motor: "Mesa de Vídeos" },
  quiz: { rotulo: "Quiz", icone: ListChecks, forma: "pagina", grupo: "Páginas", ...LILAS, previa: true, ferramenta: "Quiz", motor: "Laboratório" },
  webinar: { rotulo: "Webinar", icone: Presentation, forma: "pagina", grupo: "Páginas", ...CEU, previa: true, ferramenta: "Sala ao vivo", motor: "Laboratório" },
  aplicacao: { rotulo: "Aplicação", icone: FileText, forma: "pagina", grupo: "Páginas", ...AREIA, previa: true, ferramenta: "Formulário", motor: "CRM" },
  home: { rotulo: "Home", icone: Home, forma: "pagina", grupo: "Páginas", ...GELO, previa: true, ferramenta: "Site", motor: "Mesa de Site" },

  checkout: { rotulo: "Checkout", icone: ShoppingCart, forma: "pagina", grupo: "Compra", ...MENTA, previa: true, ferramenta: "Kiwify" },
  order_bump: { rotulo: "Order bump", icone: ListPlus, forma: "bloco", grupo: "Compra", ...MENTA, ferramenta: "Kiwify" },
  upsell: { rotulo: "Upsell", icone: TrendingUp, forma: "pagina", grupo: "Compra", ...LIMA, previa: true, ferramenta: "Kiwify" },
  downsell: { rotulo: "Downsell", icone: TrendingDown, forma: "pagina", grupo: "Compra", ...PESSEGO, previa: true, ferramenta: "Kiwify" },
  comprou: { rotulo: "Comprou", icone: BadgeCheck, forma: "bloco", grupo: "Compra", ...MENTA, ferramenta: "Pixel" },
  obrigado: { rotulo: "Obrigado", icone: Sparkles, forma: "pagina", grupo: "Compra", ...LIMA, previa: true, ferramenta: "Site" },
  membros: { rotulo: "Área de membros", icone: GraduationCap, forma: "pagina", grupo: "Compra", ...LILAS, previa: true, ferramenta: "Área de membros" },

  email_pos: { rotulo: "E-mail pós-compra", icone: MailCheck, forma: "bloco", grupo: "Relacionamento", ...LILAS, ferramenta: "E-mail automático (Kiwify)" },
  email_remarketing: { rotulo: "Remarketing de e-mail", icone: MailPlus, forma: "bloco", grupo: "Relacionamento", ...LILAS, ferramenta: "E-mail" },
  lista_email: { rotulo: "Lista de e-mails", icone: Mail, forma: "bloco", grupo: "Relacionamento", ...LILAS, ferramenta: "E-mail" },
  whatsapp_recuperacao: { rotulo: "Recuperação por WhatsApp", icone: MessageCircle, forma: "bloco", grupo: "Relacionamento", ...MENTA, canal: "WhatsApp", ferramenta: "WhatsApp", motor: "CRM" },
  whatsapp_grupo: { rotulo: "Grupo de WhatsApp", icone: MessagesSquare, forma: "bloco", grupo: "Relacionamento", ...MENTA, canal: "WhatsApp", ferramenta: "WhatsApp" },
  remarketing: { rotulo: "Remarketing", icone: Repeat, forma: "bloco", grupo: "Relacionamento", ...CEU, canal: "Meta Ads", ferramenta: "Público personalizado", motor: "Mesa Ads" },
  pixel: { rotulo: "Pixel", icone: Crosshair, forma: "bloco", grupo: "Relacionamento", ...GELO, previa: true, ferramenta: "Pixel da Meta" },
  call: { rotulo: "Call de venda", icone: Phone, forma: "bloco", grupo: "Relacionamento", ...AREIA, ferramenta: "Agenda", motor: "CRM" },
  espera: { rotulo: "Espera", icone: Hourglass, forma: "bloco", grupo: "Relacionamento", ...GELO },

  campanha: { rotulo: "Campanha", icone: Target, forma: "bloco", grupo: "Anúncios", ...CEU, canal: "Meta Ads", motor: "Mesa Ads" },
  conjunto: { rotulo: "Conjunto", icone: Layers, forma: "bloco", grupo: "Anúncios", ...CEU, canal: "Meta Ads", motor: "Mesa Ads" },
  publico: { rotulo: "Público", icone: UsersRound, forma: "bloco", grupo: "Anúncios", ...LILAS, canal: "Meta Ads", motor: "Mesa Ads" },
  criativo: { rotulo: "Criativo", icone: IconeImagem, forma: "bloco", grupo: "Anúncios", ...PESSEGO, motor: "Estúdio" },
  resultado: { rotulo: "Resultados", icone: BarChart3, forma: "bloco", grupo: "Anúncios", ...LIMA, motor: "Mesa Ads (leitura)" },

  nota: { rotulo: "Nota", icone: StickyNote, forma: "bloco", grupo: "Outros", ...AREIA },
};

export const GRUPOS_DA_BIBLIOTECA: GrupoDaEtapa[] = ["Tráfego", "Páginas", "Compra", "Relacionamento", "Anúncios", "Outros"];

export const ehTipoDeEtapa = (v: unknown): v is TipoDeEtapa => typeof v === "string" && Object.prototype.hasOwnProperty.call(ETAPAS, v);

/** Cor da seta por tom (verde = venda a mais, vermelho = recusa, tracejado = laço de volta). */
export const COR_DA_SETA = { neutro: "#9AA1A9", verde: "#00A500", vermelho: "#D9534F", tracejado: "#8F969D" } as const;

/** Ícones que a pessoa pode escolher no nó (personalização v4). */
export const ICONES_LIVRES: Record<string, LucideIcon> = {
  megafone: Megaphone, alvo: Target, carrinho: ShoppingCart, pagina: LayoutTemplate, globo: Globe, email: Mail, whatsapp: MessageCircle,
  video: Video, foguete: Rocket, estrela: Star, coracao: Heart, raio: Zap, presente: Gift, bandeira: Flag, robo: Bot, agenda: Calendar,
  dinheiro: DollarSign, grafico: BarChart3, pessoas: Users, nota: StickyNote,
};

/** Cores de destaque (tom escuro do ícone + fundo pastel; contraste AA no ícone). */
export const CORES_LIVRES: { nome: string; cor: string; fundo: string }[] = [
  { nome: "Verde Aceleriq", cor: "#007A00", fundo: "#E6F6E6" },
  { nome: "Azul", cor: "#1D4ED8", fundo: "#E1EEFF" },
  { nome: "Lilás", cor: "#5B3CC4", fundo: "#EDE7FF" },
  { nome: "Pêssego", cor: "#B4410F", fundo: "#FFE9DC" },
  { nome: "Rosa", cor: "#B4235A", fundo: "#FFE4EC" },
  { nome: "Areia", cor: "#8A6100", fundo: "#FFF3CC" },
  { nome: "Menta", cor: "#0B6B47", fundo: "#DDF5EA" },
  { nome: "Grafite", cor: "#2B2F33", fundo: "#EEF0F2" },
];

/** Cor e ícone que valem para a etapa (o escolhido ou o do tipo). */
export function visualDa(e: { tipo: TipoDeEtapa; cor?: string | null; icone?: string | null }): { cor: string; fundo: string; icone: LucideIcon } {
  const def = ETAPAS[e.tipo];
  const livre = e.cor ? CORES_LIVRES.find((c) => c.cor.toLowerCase() === e.cor!.toLowerCase()) : null;
  return {
    cor: livre ? livre.cor : def.cor,
    fundo: livre ? livre.fundo : def.fundo,
    icone: (e.icone && ICONES_LIVRES[e.icone]) || def.icone,
  };
}
