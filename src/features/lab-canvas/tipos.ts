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

/** neutro = sólida, verde = sucesso, vermelho = recusa, tracejado = tracejada. */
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
  // ---- v4 (t145u, 08/12): personalização e copy
  /** Cor de destaque escolhida (hex). Sem ela vale a cor do tipo. */
  cor?: string | null;
  /** Ícone escolhido (chave de ICONES_LIVRES em catalogo.ts). */
  icone?: string | null;
  tamanho?: TamanhoDaEtapa;
  /** INF-27: largura e altura escolhidas na alça do canto (px do mundo). Sem elas vale o tamanho do tipo. */
  largura?: number;
  altura?: number;
  /** só tela; nunca salvo */
  alturaDeExibicao?: number;
  /** Nota / caixa de texto livre (tipo "nota"). */
  texto?: string;
  variante?: "nota" | "texto";
  /** Copy aplicada no nó (gerada com IA ou escrita à mão). */
  copy?: CopyDaEtapa;
}

export type TamanhoDaEtapa = "compacto" | "normal" | "grande";

export interface CopyDaEtapa {
  headline?: string;
  bullets?: string[];
  cta?: string;
  email?: string;
  whatsapp?: string;
  anuncio?: string;
  /** Quando foi aplicada (ISO) e de onde veio ("ia" com o modelo, ou "manual"). */
  em?: string;
  origem?: string;
}

export interface GrupoDoMapa {
  id: string;
  titulo: string;
  ids: string[];
  cor?: string;
}

export interface SetaDoMapa {
  id: string;
  de: string;
  para: string;
  rotulo?: string;
  /** Valor da seta (ex.: "+R$ 47", "30%"), mostrado junto do rótulo. */
  valor?: string;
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
  /** Grupos (caixas que juntam etapas). */
  grupos?: GrupoDoMapa[];
}

export type DonoDoMapa = { tipo: "aceleriq"; produtoId: string | null } | { tipo: "cliente"; clienteId: string; nome: string } | { tipo: "livre" };

export interface OfertaDoMapa {
  objetivo: string | null;
  produto: string | null;
  preco: string | null;
  entregas: string[];
}

/** Leva E (INF-26): o mesmo canvas serve para Projetos e para Funis; o tipo só decide em que aba o mapa aparece. Sem tipo = funil. */
export type TipoDoMapa = "projeto" | "funil";

/** Rota V4 de um funil novo da agência (versão do catálogo + oferta, ângulo e jornada). Sem o campo = mapa legado. */
export interface EntradaV4DoMapa {
  versao: string;
  rota: string;
  oferta: string;
  angulo: string;
  jornada: string;
}

export interface MapaDoLab {
  formato: "lab-canvas-v1";
  /** Em que aba o mapa aparece (sem o campo, vale "funil"). Guardado no próprio mapa: sem DDL. */
  tipo?: TipoDoMapa;
  modelo: string;
  nome: string;
  dono: DonoDoMapa;
  oferta: OfertaDoMapa;
  respostas?: Record<string, string>;
  /** Só nos funis novos da agência criados pela entrada V4. */
  entradaV4?: EntradaV4DoMapa;
  raiz: NivelDoMapa;
}
