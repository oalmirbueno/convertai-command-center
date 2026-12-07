import { ETAPAS } from "./catalogo";
import type { EtapaDoMapa, MetricaDaEtapa, NivelDoMapa, OfertaDoMapa, SetaDoMapa, TipoDeEtapa, TomDaSeta } from "./tipos";

/**
 * Modelos prontos de mapa. Valores são SEMPRE exemplo (marcados assim na tela);
 * nenhum número vira real. Quando o dono tem oferta no seed, o preço de entrada
 * vem do seed como está ("Decisão do Almir" e "pendente" inclusive).
 *
 * Fontes: as referências que o Almir mandou em 07/12 (tripwire, brand awareness,
 * Big Funnel/webinar) e o artigo "Como vender serviços caros pela internet"
 * (Bernardo Werneck, X, 01/12/2026: 21 funis em 4 níveis da escada de valor).
 */

export type NivelDaEscada = "Gratuito" | "Entrada" | "Transição" | "Valor agregado";

export interface ModeloDeMapa {
  id: string;
  nome: string;
  descricao: string;
  nivel: NivelDaEscada;
  fonte: "Referência do Almir" | "Artigo (Bernardo Werneck)" | "Laboratório";
  /** Tipos para a miniatura da galeria (na ordem do fluxo). */
  resumo: TipoDeEtapa[];
  montar: (oferta?: OfertaDoMapa | null) => NivelDoMapa;
}

type Extra = Partial<Omit<EtapaDoMapa, "id" | "tipo" | "coluna" | "linha">>;

function etapa(id: string, tipo: TipoDeEtapa, coluna: number, linha: number, extra: Extra = {}): EtapaDoMapa {
  const def = ETAPAS[tipo];
  return {
    id,
    tipo,
    coluna,
    linha,
    titulo: extra.titulo || def.rotulo,
    canal: def.canal,
    ferramenta: def.ferramenta,
    motor: def.motor,
    metricas: [{ rotulo: "Pessoas", valor: null, fonte: "sem fonte" }],
    ...extra,
  };
}

function seta(de: string, para: string, rotulo?: string, tom: TomDaSeta = "neutro"): SetaDoMapa {
  return { id: `${de}__${para}`, de, para, rotulo, tom };
}

const ex = (rotulo: string, valor: string): MetricaDaEtapa => ({ rotulo, valor, fonte: "exemplo" });
const semDado = (rotulo: string): MetricaDaEtapa => ({ rotulo, valor: null, fonte: "sem fonte" });

/** Canvas filho de Anúncios: campanha → conjunto → público → criativos → resultados (tudo lido da Mesa Ads quando houver). */
export function filhoDeAnuncios(idPai: string): NivelDoMapa {
  const p = (s: string) => `${idPai}_${s}`;
  return {
    id: `${idPai}_filho`,
    titulo: "Anúncios",
    etapas: [
      etapa(p("camp"), "campanha", 0, 1, { titulo: "Campanha", legenda: "Ligue uma campanha da Mesa Ads" }),
      etapa(p("conj"), "conjunto", 1, 1, { titulo: "Conjunto", legenda: "Orçamento e posicionamento" }),
      etapa(p("pub"), "publico", 2, 0, { titulo: "Público frio", legenda: "Interesses / aberto" }),
      etapa(p("pub2"), "publico", 2, 2, { titulo: "Remarketing", legenda: "Visitou e não comprou" }),
      etapa(p("cr1"), "criativo", 3, 0, { titulo: "Criativo 1", legenda: "Puxado da Agenda / Estúdio" }),
      etapa(p("cr2"), "criativo", 3, 1, { titulo: "Criativo 2", legenda: "Puxado da Agenda / Estúdio" }),
      etapa(p("cr3"), "criativo", 3, 2, { titulo: "Criativo 3", legenda: "Vídeo" }),
      etapa(p("res"), "resultado", 4, 1, {
        titulo: "Resultados",
        legenda: "Somente leitura (Mesa Ads)",
        metricas: [semDado("Gasto"), semDado("Cliques"), semDado("Conversas"), semDado("Custo por conversa")],
      }),
    ],
    setas: [
      seta(p("camp"), p("conj")),
      seta(p("conj"), p("pub")),
      seta(p("conj"), p("pub2")),
      seta(p("pub"), p("cr1")),
      seta(p("pub"), p("cr2")),
      seta(p("pub2"), p("cr3")),
      seta(p("cr1"), p("res")),
      seta(p("cr2"), p("res")),
      seta(p("cr3"), p("res")),
    ],
  };
}

/** Coloca o filho de Anúncios em toda etapa que abre filho. */
function comFilhos(n: NivelDoMapa): NivelDoMapa {
  const filhos: Record<string, NivelDoMapa> = { ...(n.filhos || {}) };
  for (const e of n.etapas) if (ETAPAS[e.tipo].abreFilho && !filhos[e.id]) filhos[e.id] = filhoDeAnuncios(e.id);
  return { ...n, filhos };
}

/** Preço de entrada: o do seed quando existe (exatamente como está), senão o exemplo. */
function precoDeEntrada(oferta: OfertaDoMapa | null | undefined, exemplo: string): { preco: string; exemplo: boolean } {
  if (oferta && oferta.preco) return { preco: oferta.preco, exemplo: false };
  return { preco: exemplo, exemplo: true };
}

const nomeDaOferta = (oferta: OfertaDoMapa | null | undefined, padrao: string) => (oferta && oferta.produto) || padrao;

// ------------------------------------------------------------------ (a) tripwire

function tripwire(oferta?: OfertaDoMapa | null): NivelDoMapa {
  const entrada = precoDeEntrada(oferta, "R$ 19,90");
  return comFilhos({
    id: "raiz",
    titulo: "Funil de oferta de entrada (tripwire)",
    etapas: [
      etapa("anuncio", "anuncio", 0, 0, { legenda: "Campanhas, públicos e criativos" }),
      etapa("organico", "organico", 0, 2, { legenda: "Posts e Reels da Agenda" }),
      etapa("vendas", "pagina_vendas", 1, 1, { titulo: nomeDaOferta(oferta, "Página de vendas"), legenda: "Oferta de entrada", ...entrada }),
      etapa("checkout", "checkout", 2, 1, { legenda: "Pagamento", ...entrada }),
      etapa("bump", "order_bump", 2, 2, { legenda: "Item extra no checkout", preco: "+R$ 9,90", exemplo: true }),
      etapa("up1", "upsell", 3, 1, { titulo: "Upsell 1", legenda: "Oferta logo após a compra", preco: "R$ 47", exemplo: true }),
      etapa("down1", "downsell", 3, 2, { titulo: "Downsell 1", legenda: "Versão menor", preco: "R$ 27", exemplo: true }),
      etapa("up2", "upsell", 4, 1, { titulo: "Upsell 2", preco: "R$ 97", exemplo: true }),
      etapa("down2", "downsell", 4, 2, { titulo: "Downsell 2", preco: "R$ 47", exemplo: true }),
      etapa("up3", "upsell", 5, 1, { titulo: "Upsell 3", preco: "R$ 197", exemplo: true }),
      etapa("down3", "downsell", 5, 2, { titulo: "Downsell 3", preco: "R$ 97", exemplo: true }),
      etapa("obrigado", "obrigado", 6, 0, { legenda: "Confirmação e próximo passo" }),
      etapa("membros", "membros", 6, 1, { legenda: "Entrega do produto" }),
      etapa("emailpos", "email_pos", 6, 2, { legenda: "Boas-vindas e ativação" }),
      etapa("remk", "remarketing", 1, 3, { legenda: "Visitou e não comprou" }),
      etapa("zap", "whatsapp_recuperacao", 2, 3, { legenda: "Abandono de checkout" }),
    ],
    setas: [
      seta("anuncio", "vendas", "clique"),
      seta("organico", "vendas", "clique"),
      seta("vendas", "checkout", "clique"),
      seta("checkout", "bump", "+R$ 9,90", "verde"),
      seta("checkout", "up1", "+R$ 47", "verde"),
      seta("up1", "down1", "recusou", "vermelho"),
      seta("up1", "up2", "+R$ 97", "verde"),
      seta("down1", "up2"),
      seta("up2", "down2", "recusou", "vermelho"),
      seta("up2", "up3", "+R$ 197", "verde"),
      seta("down2", "up3"),
      seta("up3", "down3", "recusou", "vermelho"),
      seta("up3", "obrigado", "comprou", "verde"),
      seta("down3", "membros"),
      seta("obrigado", "membros"),
      seta("membros", "emailpos"),
      seta("vendas", "remk", "saiu", "tracejado"),
      seta("remk", "anuncio", "volta", "tracejado"),
      seta("checkout", "zap", "abandono", "tracejado"),
      seta("zap", "checkout", "recupera", "tracejado"),
    ],
    chips: [
      { rotulo: "Entrada", valor: entrada.preco, fonte: entrada.exemplo ? "exemplo" : "seed de ofertas" },
      ex("Aceite dos upsells", "20–35%"),
      { rotulo: "Objetivo", valor: (oferta && oferta.objetivo) || "Pagar o tráfego na entrada", fonte: oferta && oferta.objetivo ? "seed de ofertas" : "exemplo" },
    ],
  });
}

// ------------------------------------------------------------------ (c) brand awareness

function brandAwareness(oferta?: OfertaDoMapa | null): NivelDoMapa {
  const entrada = precoDeEntrada(oferta, "R$ 497");
  return comFilhos({
    id: "raiz",
    titulo: "Funil de reconhecimento de marca",
    etapas: [
      etapa("linkedin", "linkedin", 0, 0),
      etapa("facebook", "facebook", 0, 1),
      etapa("instagram", "instagram", 0, 2),
      etapa("youtube", "youtube", 0, 3),
      etapa("email", "email_canal", 0, 4),
      etapa("optin", "pagina_captura", 1, 1, { titulo: "Opt-in", legenda: "Material gratuito em troca do contato" }),
      etapa("home", "home", 1, 3, { legenda: "Site institucional" }),
      etapa("vendas", "pagina_vendas", 2, 2, { titulo: nomeDaOferta(oferta, "Página de vendas"), ...entrada }),
      etapa("checkout", "checkout", 3, 2, { titulo: "Compra", ...entrada }),
      etapa("lista", "lista_email", 2, 0, { legenda: "Nutrição por e-mail" }),
      etapa("obrigado", "obrigado", 4, 2),
    ],
    setas: [
      seta("linkedin", "optin"),
      seta("facebook", "optin"),
      seta("instagram", "optin"),
      seta("instagram", "home"),
      seta("youtube", "home"),
      seta("email", "home"),
      seta("optin", "lista", "inscreveu"),
      seta("optin", "vendas"),
      seta("home", "vendas"),
      seta("lista", "vendas", "e-mail de oferta", "tracejado"),
      seta("vendas", "checkout", "clique"),
      seta("checkout", "obrigado", "comprou", "verde"),
    ],
    chips: [ex("Opt-in", "25–40%"), ex("Página → compra", "1–3%"), { rotulo: "Objetivo", valor: "Audiência que vira lista e venda", fonte: "exemplo" }],
  });
}

// ------------------------------------------------------------------ (d) webinar / lançamento

function webinar(oferta?: OfertaDoMapa | null): NivelDoMapa {
  const entrada = precoDeEntrada(oferta, "R$ 997");
  return comFilhos({
    id: "raiz",
    titulo: "Funil de webinar / lançamento",
    etapas: [
      etapa("anuncio", "anuncio", 0, 0),
      etapa("organico", "organico", 0, 2),
      etapa("captura", "pagina_captura", 1, 1, { titulo: "Inscrição", legenda: "Página de inscrição no evento" }),
      etapa("grupo", "whatsapp_grupo", 2, 0, { legenda: "Aquecimento até o evento" }),
      etapa("lista", "lista_email", 2, 2, { titulo: "Sequência de e-mails", legenda: "Lembretes D-3, D-1, D0" }),
      etapa("espera", "espera", 3, 2, { titulo: "Espera até o evento", legenda: "Datas do lançamento" }),
      etapa("webinar", "webinar", 3, 1, { legenda: "Aula ao vivo com oferta" }),
      etapa("vendas", "pagina_vendas", 4, 1, { titulo: nomeDaOferta(oferta, "Página de vendas"), ...entrada }),
      etapa("checkout", "checkout", 5, 1, entrada),
      etapa("remail", "email_remarketing", 4, 3, { legenda: "Replay e último dia" }),
      etapa("zap", "whatsapp_recuperacao", 5, 3, { legenda: "Abandono de checkout" }),
      etapa("membros", "membros", 6, 1),
    ],
    setas: [
      seta("anuncio", "captura", "clique"),
      seta("organico", "captura", "clique"),
      seta("captura", "grupo", "entrou"),
      seta("captura", "lista", "inscreveu"),
      seta("lista", "espera"),
      seta("grupo", "webinar"),
      seta("espera", "webinar"),
      seta("webinar", "vendas", "pitch"),
      seta("vendas", "checkout", "clique"),
      seta("checkout", "membros", "comprou", "verde"),
      seta("vendas", "remail", "não comprou", "tracejado"),
      seta("remail", "vendas", "volta", "tracejado"),
      seta("checkout", "zap", "abandono", "tracejado"),
    ],
    chips: [ex("Inscrição", "30–45%"), ex("Presença ao vivo", "20–30%"), ex("Venda no evento", "2–5%")],
  });
}

// ------------------------------------------------------------------ quiz

function quiz(oferta?: OfertaDoMapa | null): NivelDoMapa {
  const entrada = precoDeEntrada(oferta, "R$ 297");
  return comFilhos({
    id: "raiz",
    titulo: "Funil de quiz de qualificação",
    etapas: [
      etapa("anuncio", "anuncio", 0, 0),
      etapa("instagram", "instagram", 0, 2),
      etapa("quiz", "quiz", 1, 1, { legenda: "Perguntas que separam os perfis" }),
      etapa("alto", "call", 2, 0, { titulo: "Perfil alto → call", legenda: "Agenda com o comercial" }),
      etapa("medio", "pagina_vendas", 2, 1, { titulo: nomeDaOferta(oferta, "Perfil médio → oferta"), ...entrada }),
      etapa("baixo", "lista_email", 2, 2, { titulo: "Perfil baixo → nutrição", legenda: "Conteúdo até amadurecer" }),
      etapa("checkout", "checkout", 3, 1, entrada),
      etapa("obrigado", "obrigado", 4, 1),
      etapa("zap", "whatsapp_recuperacao", 3, 2, { legenda: "Abandono" }),
    ],
    setas: [
      seta("anuncio", "quiz", "clique"),
      seta("instagram", "quiz", "clique"),
      seta("quiz", "alto", "resultado alto", "verde"),
      seta("quiz", "medio", "resultado médio"),
      seta("quiz", "baixo", "resultado baixo", "vermelho"),
      seta("medio", "checkout", "clique"),
      seta("checkout", "obrigado", "comprou", "verde"),
      seta("checkout", "zap", "abandono", "tracejado"),
      seta("baixo", "medio", "e-mail de oferta", "tracejado"),
    ],
    chips: [ex("Concluiu o quiz", "40–60%"), ex("Perfil alto", "10–20%"), { rotulo: "Objetivo", valor: "Separar quem compra agora", fonte: "exemplo" }],
  });
}

// ------------------------------------------------------------------ low ticket

function lowTicket(oferta?: OfertaDoMapa | null): NivelDoMapa {
  const entrada = precoDeEntrada(oferta, "R$ 47");
  return comFilhos({
    id: "raiz",
    titulo: "Produto low ticket",
    etapas: [
      etapa("anuncio", "anuncio", 0, 0),
      etapa("organico", "organico", 0, 2),
      etapa("vendas", "pagina_vendas", 1, 1, { titulo: nomeDaOferta(oferta, "Página de vendas"), ...entrada }),
      etapa("checkout", "checkout", 2, 1, entrada),
      etapa("bump", "order_bump", 2, 2, { preco: "+R$ 17", exemplo: true }),
      etapa("up1", "upsell", 3, 1, { titulo: "Upsell", preco: "R$ 97", exemplo: true }),
      etapa("down1", "downsell", 3, 2, { titulo: "Downsell", preco: "R$ 47", exemplo: true }),
      etapa("obrigado", "obrigado", 4, 0),
      etapa("membros", "membros", 4, 1),
      etapa("emailpos", "email_pos", 4, 2),
      etapa("pixel", "pixel", 1, 3, { legenda: "Visitas e compras" }),
      etapa("zap", "whatsapp_recuperacao", 2, 3, { legenda: "Abandono" }),
    ],
    setas: [
      seta("anuncio", "vendas", "clique"),
      seta("organico", "vendas", "clique"),
      seta("vendas", "checkout", "clique"),
      seta("checkout", "bump", "+R$ 17", "verde"),
      seta("checkout", "up1", "+R$ 97", "verde"),
      seta("up1", "down1", "recusou", "vermelho"),
      seta("up1", "obrigado", "comprou", "verde"),
      seta("down1", "membros"),
      seta("obrigado", "membros"),
      seta("membros", "emailpos"),
      seta("vendas", "pixel", "evento", "tracejado"),
      seta("checkout", "zap", "abandono", "tracejado"),
    ],
    chips: [{ rotulo: "Entrada", valor: entrada.preco, fonte: entrada.exemplo ? "exemplo" : "seed de ofertas" }, ex("Bump", "25–40%"), ex("Upsell", "10–20%")],
  });
}

// ------------------------------------------------------------------ high ticket por call (= aplicação)

function highTicket(oferta?: OfertaDoMapa | null): NivelDoMapa {
  const entrada = precoDeEntrada(oferta, "sob proposta");
  return comFilhos({
    id: "raiz",
    titulo: "High ticket por call",
    etapas: [
      etapa("anuncio", "anuncio", 0, 0),
      etapa("linkedin", "linkedin", 0, 1),
      etapa("instagram", "instagram", 0, 2),
      etapa("vsl", "vsl", 1, 1, { legenda: "Vídeo que explica o método" }),
      etapa("aplicacao", "aplicacao", 2, 1, { legenda: "Formulário de qualificação" }),
      etapa("call", "call", 3, 1, { legenda: "Diagnóstico com o comercial" }),
      etapa("checkout", "checkout", 4, 1, { titulo: nomeDaOferta(oferta, "Contrato / pagamento"), ...entrada }),
      etapa("membros", "membros", 5, 1, { titulo: "Onboarding", legenda: "Entrega e acompanhamento" }),
      etapa("zap", "whatsapp_recuperacao", 3, 2, { titulo: "Follow-up no WhatsApp", legenda: "Não fechou na call" }),
      etapa("remk", "remarketing", 2, 2, { legenda: "Assistiu e não aplicou" }),
    ],
    setas: [
      seta("anuncio", "vsl", "clique"),
      seta("linkedin", "vsl"),
      seta("instagram", "vsl"),
      seta("vsl", "aplicacao", "aplicou"),
      seta("aplicacao", "call", "qualificado", "verde"),
      seta("call", "checkout", "fechou", "verde"),
      seta("checkout", "membros"),
      seta("call", "zap", "não fechou", "vermelho"),
      seta("zap", "call", "nova conversa", "tracejado"),
      seta("vsl", "remk", "saiu", "tracejado"),
    ],
    chips: [ex("Aplicação → call", "30–50%"), ex("Call → contrato", "15–30%"), { rotulo: "Objetivo", valor: "Conversa 1-1 que fecha ticket alto", fonte: "exemplo" }],
  });
}

// ------------------------------------------------------------------ do artigo

function iscaDigital(oferta?: OfertaDoMapa | null): NivelDoMapa {
  return comFilhos({
    id: "raiz",
    titulo: "Funil de isca digital",
    etapas: [
      etapa("anuncio", "anuncio", 0, 0),
      etapa("organico", "organico", 0, 2),
      etapa("captura", "pagina_captura", 1, 1, { titulo: "Página da isca", legenda: "Guia, planilha ou template grátis" }),
      etapa("obrigado", "obrigado", 2, 1, { titulo: "Entrega da isca", legenda: "Já conecta com a escada de valor" }),
      etapa("lista", "lista_email", 3, 0, { legenda: "Sequência de boas-vindas" }),
      etapa("grupo", "whatsapp_grupo", 3, 2, { legenda: "Só o melhor conteúdo" }),
      etapa("vendas", "pagina_vendas", 4, 1, { titulo: nomeDaOferta(oferta, "Próxima oferta"), ...precoDeEntrada(oferta, "R$ 47") }),
    ],
    setas: [
      seta("anuncio", "captura", "clique"),
      seta("organico", "captura", "clique"),
      seta("captura", "obrigado", "deixou o contato", "verde"),
      seta("obrigado", "lista"),
      seta("obrigado", "grupo"),
      seta("lista", "vendas", "convite"),
      seta("grupo", "vendas", "convite"),
    ],
    chips: [ex("Captura", "25–45%"), { rotulo: "Regra", valor: "Atrair os certos, repelir os errados", fonte: "artigo" }],
  });
}

function gratisMaisFrete(oferta?: OfertaDoMapa | null): NivelDoMapa {
  return comFilhos({
    id: "raiz",
    titulo: "Funil grátis + frete",
    etapas: [
      etapa("anuncio", "anuncio", 0, 1),
      etapa("vendas", "pagina_vendas", 1, 1, { titulo: "Grátis, paga o frete", preco: "R$ 9,90", exemplo: true }),
      etapa("checkout", "checkout", 2, 1, { preco: "R$ 9,90", exemplo: true }),
      etapa("bump", "order_bump", 2, 2, { preco: "+R$ 19", exemplo: true }),
      etapa("up1", "upsell", 3, 1, { titulo: nomeDaOferta(oferta, "Upsell"), ...precoDeEntrada(oferta, "R$ 97") }),
      etapa("obrigado", "obrigado", 4, 1),
    ],
    setas: [
      seta("anuncio", "vendas", "clique"),
      seta("vendas", "checkout"),
      seta("checkout", "bump", "+R$ 19", "verde"),
      seta("checkout", "up1", "comprou", "verde"),
      seta("up1", "obrigado"),
    ],
    chips: [ex("Entrada", "R$ 9,90"), { rotulo: "Objetivo", valor: "Lista de compradores barata", fonte: "artigo" }],
  });
}

function vsl(oferta?: OfertaDoMapa | null): NivelDoMapa {
  const entrada = precoDeEntrada(oferta, "R$ 497");
  return comFilhos({
    id: "raiz",
    titulo: "Funil de VSL",
    etapas: [
      etapa("anuncio", "anuncio", 0, 0),
      etapa("youtube", "youtube", 0, 2),
      etapa("vsl", "vsl", 1, 1, { titulo: nomeDaOferta(oferta, "Página da VSL"), legenda: "Vídeo de vendas", ...entrada }),
      etapa("checkout", "checkout", 2, 1, entrada),
      etapa("up1", "upsell", 3, 1, { preco: "R$ 197", exemplo: true }),
      etapa("down1", "downsell", 3, 2, { preco: "R$ 97", exemplo: true }),
      etapa("obrigado", "obrigado", 4, 1),
      etapa("remk", "remarketing", 1, 3, { legenda: "Assistiu 50% e saiu" }),
    ],
    setas: [
      seta("anuncio", "vsl", "clique"),
      seta("youtube", "vsl"),
      seta("vsl", "checkout", "clique"),
      seta("checkout", "up1", "comprou", "verde"),
      seta("up1", "down1", "recusou", "vermelho"),
      seta("up1", "obrigado"),
      seta("down1", "obrigado"),
      seta("vsl", "remk", "saiu", "tracejado"),
      seta("remk", "anuncio", "volta", "tracejado"),
    ],
    chips: [ex("Retenção no vídeo", "sem meta"), ex("Página → checkout", "5–10%")],
  });
}

function desafio(oferta?: OfertaDoMapa | null): NivelDoMapa {
  const entrada = precoDeEntrada(oferta, "R$ 297");
  return comFilhos({
    id: "raiz",
    titulo: "Funil de desafio",
    etapas: [
      etapa("anuncio", "anuncio", 0, 0),
      etapa("instagram", "instagram", 0, 2),
      etapa("captura", "pagina_captura", 1, 1, { titulo: "Inscrição no desafio", preco: "grátis ou R$ 27", exemplo: true }),
      etapa("grupo", "whatsapp_grupo", 2, 1, { titulo: "Grupo do desafio", legenda: "Dia 1 a dia 5" }),
      etapa("webinar", "webinar", 3, 1, { titulo: "Aula final ao vivo" }),
      etapa("vendas", "pagina_vendas", 4, 1, { titulo: nomeDaOferta(oferta, "Oferta do desafio"), ...entrada }),
      etapa("checkout", "checkout", 5, 1, entrada),
      etapa("lista", "email_remarketing", 4, 2, { legenda: "Últimas vagas" }),
    ],
    setas: [
      seta("anuncio", "captura", "clique"),
      seta("instagram", "captura", "clique"),
      seta("captura", "grupo", "entrou"),
      seta("grupo", "webinar", "dia 5"),
      seta("webinar", "vendas", "pitch"),
      seta("vendas", "checkout", "clique"),
      seta("vendas", "lista", "não comprou", "tracejado"),
    ],
    chips: [ex("Inscrição", "30–40%"), ex("Presença no dia 5", "15–25%")],
  });
}

function receptivo(oferta?: OfertaDoMapa | null): NivelDoMapa {
  return comFilhos({
    id: "raiz",
    titulo: "Funil receptivo (WhatsApp)",
    etapas: [
      etapa("anuncio", "anuncio", 0, 0, { legenda: "Clique para o WhatsApp" }),
      etapa("google", "google", 0, 1),
      etapa("indicacao", "indicacao", 0, 2),
      etapa("landing", "landing", 1, 1, { legenda: "Página curta com botão do WhatsApp" }),
      etapa("zap", "whatsapp_recuperacao", 2, 1, { titulo: "Conversa no WhatsApp", legenda: "Atendimento e qualificação" }),
      etapa("call", "call", 3, 1, { legenda: "Proposta" }),
      etapa("checkout", "checkout", 4, 1, { titulo: nomeDaOferta(oferta, "Fechamento"), ...precoDeEntrada(oferta, "sob proposta") }),
    ],
    setas: [
      seta("anuncio", "zap", "conversa"),
      seta("google", "landing"),
      seta("indicacao", "zap"),
      seta("landing", "zap", "clique"),
      seta("zap", "call", "qualificado", "verde"),
      seta("call", "checkout", "fechou", "verde"),
    ],
    chips: [ex("Custo por conversa", "sem meta"), ex("Conversa → venda", "5–15%")],
  });
}

function prospeccao(oferta?: OfertaDoMapa | null): NivelDoMapa {
  return comFilhos({
    id: "raiz",
    titulo: "Funil de prospecção direta",
    etapas: [
      etapa("linkedin", "linkedin", 0, 0, { legenda: "Lista de contas-alvo" }),
      etapa("instagram", "instagram", 0, 1, { legenda: "DM" }),
      etapa("email", "email_canal", 0, 2, { legenda: "Cold e-mail" }),
      etapa("landing", "landing", 1, 1, { titulo: "Material de prova", legenda: "Estudo de caso / diagnóstico" }),
      etapa("call", "call", 2, 1),
      etapa("checkout", "checkout", 3, 1, { titulo: nomeDaOferta(oferta, "Proposta"), ...precoDeEntrada(oferta, "sob proposta") }),
      etapa("lista", "lista_email", 2, 2, { titulo: "Nutrição", legenda: "Ainda não é a hora" }),
    ],
    setas: [
      seta("linkedin", "landing"),
      seta("instagram", "landing"),
      seta("email", "landing"),
      seta("landing", "call", "respondeu", "verde"),
      seta("call", "checkout", "fechou", "verde"),
      seta("call", "lista", "não agora", "tracejado"),
    ],
    chips: [ex("Resposta", "3–8%"), ex("Call → proposta", "30–50%")],
  });
}

function indicacoes(oferta?: OfertaDoMapa | null): NivelDoMapa {
  return comFilhos({
    id: "raiz",
    titulo: "Funil de pedido de indicações",
    etapas: [
      etapa("membros", "membros", 0, 1, { titulo: "Cliente com resultado", legenda: "Só depois de entregar bem" }),
      etapa("zap", "whatsapp_recuperacao", 1, 1, { titulo: "Pedido de indicação", legenda: "Mensagem pessoal" }),
      etapa("indicacao", "indicacao", 2, 1, { titulo: "Indicado" }),
      etapa("call", "call", 3, 1),
      etapa("checkout", "checkout", 4, 1, { titulo: nomeDaOferta(oferta, "Fechamento"), ...precoDeEntrada(oferta, "sob proposta") }),
    ],
    setas: [seta("membros", "zap"), seta("zap", "indicacao", "indicou", "verde"), seta("indicacao", "call"), seta("call", "checkout", "fechou", "verde")],
    chips: [{ rotulo: "Regra", valor: "Peça só após resultado impecável", fonte: "artigo" }],
  });
}

export const MODELOS: ModeloDeMapa[] = [
  { id: "tripwire", nome: "Tripwire (oferta de entrada)", descricao: "Página barata, bump, 3 upsells com downsell, membros e recuperação.", nivel: "Entrada", fonte: "Referência do Almir", resumo: ["anuncio", "pagina_vendas", "checkout", "upsell", "obrigado"], montar: tripwire },
  { id: "brand-awareness", nome: "Reconhecimento de marca", descricao: "Canais apontando para opt-in, home, página de vendas e compra.", nivel: "Gratuito", fonte: "Referência do Almir", resumo: ["instagram", "pagina_captura", "pagina_vendas", "checkout"], montar: brandAwareness },
  { id: "webinar", nome: "Webinar / lançamento", descricao: "Inscrição, grupo e e-mails, aula ao vivo, oferta e replay.", nivel: "Transição", fonte: "Referência do Almir", resumo: ["anuncio", "pagina_captura", "webinar", "pagina_vendas", "checkout"], montar: webinar },
  { id: "quiz", nome: "Quiz de qualificação", descricao: "O resultado do quiz manda cada perfil para o caminho certo.", nivel: "Gratuito", fonte: "Artigo (Bernardo Werneck)", resumo: ["anuncio", "quiz", "call", "pagina_vendas"], montar: quiz },
  { id: "low-ticket", nome: "Produto low ticket", descricao: "Entrada barata com bump, upsell, membros e pós-compra.", nivel: "Entrada", fonte: "Laboratório", resumo: ["anuncio", "pagina_vendas", "checkout", "membros"], montar: lowTicket },
  { id: "high-ticket", nome: "High ticket por call", descricao: "VSL, aplicação, call de diagnóstico e contrato.", nivel: "Valor agregado", fonte: "Artigo (Bernardo Werneck)", resumo: ["anuncio", "vsl", "aplicacao", "call", "checkout"], montar: highTicket },
  { id: "isca-digital", nome: "Isca digital", descricao: "Material grátis em troca do contato, já ligado à escada de valor.", nivel: "Gratuito", fonte: "Artigo (Bernardo Werneck)", resumo: ["anuncio", "pagina_captura", "lista_email", "pagina_vendas"], montar: iscaDigital },
  { id: "gratis-frete", nome: "Grátis + frete", descricao: "Produto grátis, paga o frete; monetiza no bump e no upsell.", nivel: "Entrada", fonte: "Artigo (Bernardo Werneck)", resumo: ["anuncio", "pagina_vendas", "checkout", "upsell"], montar: gratisMaisFrete },
  { id: "vsl", nome: "VSL", descricao: "Vídeo de vendas direto para o checkout, com remarketing.", nivel: "Transição", fonte: "Artigo (Bernardo Werneck)", resumo: ["anuncio", "vsl", "checkout", "upsell"], montar: vsl },
  { id: "desafio", nome: "Desafio", descricao: "Cinco dias em grupo, aula final e oferta.", nivel: "Transição", fonte: "Artigo (Bernardo Werneck)", resumo: ["anuncio", "pagina_captura", "whatsapp_grupo", "webinar", "checkout"], montar: desafio },
  { id: "receptivo", nome: "Receptivo no WhatsApp", descricao: "Anúncio e busca levando para a conversa e a proposta.", nivel: "Valor agregado", fonte: "Artigo (Bernardo Werneck)", resumo: ["anuncio", "landing", "whatsapp_recuperacao", "call"], montar: receptivo },
  { id: "prospeccao", nome: "Prospecção direta", descricao: "LinkedIn, DM e e-mail frio com material de prova e call.", nivel: "Valor agregado", fonte: "Artigo (Bernardo Werneck)", resumo: ["linkedin", "landing", "call", "checkout"], montar: prospeccao },
  { id: "indicacoes", nome: "Pedido de indicações", descricao: "Cliente com resultado indica; o indicado vai para a call.", nivel: "Valor agregado", fonte: "Artigo (Bernardo Werneck)", resumo: ["membros", "indicacao", "call", "checkout"], montar: indicacoes },
];

export const NIVEIS_DA_ESCADA: { nivel: NivelDaEscada; explicacao: string }[] = [
  { nivel: "Gratuito", explicacao: "Conteúdo e iscas: constroem audiência, sem vender nada." },
  { nivel: "Entrada", explicacao: "Ofertas baratas que começam a monetizar e pagam o tráfego." },
  { nivel: "Transição", explicacao: "Mais tempo de tela: preparam a venda de coisas mais caras." },
  { nivel: "Valor agregado", explicacao: "Conversa 1-1: aumentam a chance de fechar ticket alto." },
];

export const modeloPorId = (id: string) => MODELOS.find((m) => m.id === id) || null;

/** Canais de entrada que a pessoa escolhe no intake. */
export const CANAIS_DO_INTAKE: TipoDeEtapa[] = ["anuncio", "organico", "instagram", "youtube", "google", "linkedin", "tiktok", "email_canal", "indicacao"];

/**
 * Troca os canais da 1ª coluna do modelo pelos escolhidos, ligando cada um aos
 * mesmos destinos dos canais antigos. Sem escolha (ou modelo sem canal), fica igual.
 */
export function aplicarCanais(n: NivelDoMapa, escolhidos: TipoDeEtapa[]): NivelDoMapa {
  if (!escolhidos.length) return n;
  const antigos = n.etapas.filter((e) => e.coluna === 0 && ETAPAS[e.tipo].forma === "canal");
  if (!antigos.length) return n;
  const idsAntigos = new Set(antigos.map((e) => e.id));
  const destinos: { para: string; rotulo?: string }[] = [];
  for (const s of n.setas) if (idsAntigos.has(s.de) && !destinos.some((d) => d.para === s.para) && !idsAntigos.has(s.para)) destinos.push({ para: s.para, rotulo: s.rotulo });
  const restantes = n.etapas.filter((e) => !idsAntigos.has(e.id));
  const maxLinha = Math.max(0, ...restantes.map((e) => e.linha));
  const passo = escolhidos.length > 1 ? Math.max(1, Math.floor((maxLinha + 1) / escolhidos.length)) : 1;
  const novos = escolhidos.slice(0, 6).map((t, i) => {
    const reaproveitado = antigos.find((a) => a.tipo === t);
    const linha = escolhidos.length === 1 ? Math.min(1, maxLinha) : Math.min(i * passo, Math.max(maxLinha, escolhidos.length - 1));
    return reaproveitado ? { ...reaproveitado, linha } : etapa(`${t}_canal`, t, 0, linha);
  });
  const setasNovas: SetaDoMapa[] = [];
  for (const c of novos) for (const d of destinos) setasNovas.push(seta(c.id, d.para, d.rotulo));
  const filhos = { ...(n.filhos || {}) };
  for (const id of idsAntigos) if (!novos.some((x) => x.id === id)) delete filhos[id];
  return comFilhos({
    ...n,
    etapas: [...novos, ...restantes],
    setas: [...setasNovas, ...n.setas.filter((s) => !idsAntigos.has(s.de) && !idsAntigos.has(s.para)), ...n.setas.filter((s) => idsAntigos.has(s.para) && !idsAntigos.has(s.de) && novos.some((x) => x.id === s.para))],
    filhos,
  });
}
