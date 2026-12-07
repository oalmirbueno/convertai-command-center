/**
 * Laboratório em canvas (INF-24, fase 1, 07/12/2026).
 *
 * Um "mapa" é um canvas branco com etapas (nós grandes, com miniatura) e setas
 * com valor. Cada etapa pode abrir um canvas filho (pastas e subpastas), com
 * breadcrumb: Anúncios abre campanhas, conjuntos, públicos e criativos.
 *
 * Nome distinto de propósito: o Lab já tem o nó `funil` e o CRM tem o funil
 * próprio dele. Aqui é "mapa" (mapa do funil de venda, mapa da marca...).
 */

export type TipoDeEtapa =
  // tráfego e canais
  | "anuncio" | "organico" | "instagram" | "facebook" | "youtube" | "linkedin" | "google" | "tiktok" | "email_canal" | "indicacao"
  // páginas
  | "pagina_vendas" | "pagina_captura" | "landing" | "vsl" | "quiz" | "webinar" | "aplicacao" | "home"
  // compra
  | "checkout" | "order_bump" | "upsell" | "downsell" | "comprou" | "obrigado" | "membros"
  // relacionamento
  | "email_pos" | "email_remarketing" | "lista_email" | "whatsapp_recuperacao" | "whatsapp_grupo" | "remarketing" | "pixel" | "call" | "espera"
  // dentro de Anúncios
  | "campanha" | "conjunto" | "publico" | "criativo" | "resultado"
  // genérico
  | "nota";

export type TomDaSeta = "neutro" | "verde" | "vermelho" | "tracejado";

/** Um número do fluxo. `valor` null = "sem dado" na tela. Nunca inventado. */
export interface MetricaDaEtapa {
  rotulo: string;
  valor: string | null;
  /** De onde veio: "mesa_ads", "agenda", "manual", "exemplo"... */
  fonte: string;
}

export interface EtapaDoMapa {
  id: string;
  tipo: TipoDeEtapa;
  titulo: string;
  /** Legenda curta embaixo do cartão. */
  legenda?: string;
  /** Etiqueta de preço (texto como veio: "R$ 19,90", "Decisão do Almir", "pendente"). */
  preco?: string | null;
  /** O preço/valor é só exemplo do modelo (aparece marcado como exemplo). */
  exemplo?: boolean;
  /** Coluna e linha da grade (layout em colunas; o canvas cabe na tela sozinho). */
  coluna: number;
  linha: number;
  /** Posição livre (centro do cartão, em px do mundo). Vem do arrasto; sem ela vale a coluna/linha. */
  x?: number;
  y?: number;
  /** Link da página/checkout/pixel: vira a prévia viva. */
  url?: string;
  canal?: string;
  ferramenta?: string;
  /** Motor ou agente que faz a etapa (ex.: "Mesa Ads", "Estúdio", "Hermes"). */
  motor?: string;
  metricas?: MetricaDaEtapa[];
  /** Escolhas da etapa (número do WhatsApp, campanha ligada, criativo...). Só anotação: nada é enviado. */
  escolhas?: Record<string, string>;
  /** Miniatura (imagem do criativo, capa do vídeo). */
  imagem?: string | null;
  /** Estado lido da fonte (ex.: ACTIVE da campanha). */
  estado?: string | null;
}

export interface SetaDoMapa {
  id: string;
  de: string;
  para: string;
  rotulo?: string;
  tom?: TomDaSeta;
}

export interface NivelDoMapa {
  id: string;
  titulo: string;
  etapas: EtapaDoMapa[];
  setas: SetaDoMapa[];
  /** Canvas filho de cada etapa (chave = id da etapa). */
  filhos?: Record<string, NivelDoMapa>;
  /** Chips do rodapé (entrada, aceite dos upsells, objetivo). */
  chips?: MetricaDaEtapa[];
}

export type DonoDoMapa = { tipo: "aceleriq"; produtoId: string | null } | { tipo: "cliente"; clienteId: string; nome: string } | { tipo: "livre" };

export interface OfertaDoMapa {
  objetivo: string | null;
  produto: string | null;
  preco: string | null;
  entregas: string[];
}

export interface MapaDoLab {
  formato: "lab-canvas-v1";
  modelo: string;
  nome: string;
  dono: DonoDoMapa;
  oferta: OfertaDoMapa;
  respostas?: Record<string, string>;
  raiz: NivelDoMapa;
}
