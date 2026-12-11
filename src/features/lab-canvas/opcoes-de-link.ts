import {
  idNovo,
  redeDoLink,
  ROTULO_DA_REDE,
  ROTULO_DO_GRUPO,
  tipoDoGrupoPeloLink,
  urlValida,
  usuarioDoLink,
  type EscolhaDoAtivo,
  type LinksDoCliente,
  type Rede,
  type RedeDoCliente,
} from "../../../supabase/functions/mcp-server/modulos/links-do-cliente";
import type { CampoDeLink, TipoDeCampo } from "./campos-de-link";

/**
 * Leva D (t147u): as opções do seletor de link de um nó, juntando a BASE do cliente
 * (profiles.services_config.links + redes conectadas) com o que o painel já conhece sem
 * cadastro (destino dos anúncios, site do perfil, sites e domínios da casa, outros mapas do Lab,
 * produtos da Aceleriq...). Regras puras: a leitura do banco fica em fontes-de-links.ts.
 */

export type OrigemDoLink = "base" | "conexao" | "anuncio" | "perfil" | "lab" | "site_casa" | "dominio" | "mesa_site" | "produto_aceleriq" | "aceleriq" | "colado";

export const ROTULO_DA_ORIGEM: Record<OrigemDoLink, string> = {
  base: "Base do cliente",
  conexao: "Conexão",
  anuncio: "Destino de anúncio",
  perfil: "Site do perfil",
  lab: "Outro mapa do Lab",
  site_casa: "Site da casa",
  dominio: "Domínio do cliente",
  mesa_site: "Mesa Site",
  produto_aceleriq: "Produto da Aceleriq",
  aceleriq: "Aceleriq",
  colado: "Link colado",
};

export type CategoriaDoLink = "pagina" | "checkout" | "grupo" | "whatsapp" | "rede";

/** Um link que o painel já conhece (fora da base). */
export interface LinkDetectado {
  link: string;
  rotulo: string;
  origem: OrigemDoLink;
  miniatura?: string | null;
  /** Produto com página e checkout juntos (produtos da Aceleriq). */
  par?: { landing: string | null; checkout: string | null };
}

export interface OpcaoDeLink {
  chave: string;
  link: string;
  rotulo: string;
  origem: OrigemDoLink;
  categoria: CategoriaDoLink;
  miniatura?: string | null;
  /** Item da base: o nó guarda a escolha e o link segue a base. */
  escolha?: EscolhaDoAtivo;
  /** Detectado: dá para salvar na base com um clique. */
  podeSalvar?: boolean;
  par?: { landing: string | null; checkout: string | null };
}

const CHECKOUTS = /(^|\.)(pay\.kiwify\.com\.br|pay\.hotmart\.com|hotmart\.com|sun\.eduzz\.com|eduzz\.com|monetizze\.com\.br|kirvano\.com|ticto\.app|checkout\.ticto\.app|perfectpay\.com\.br|greenn\.com\.br|payment\.cakto\.com\.br|pay\.cakto\.com\.br|lastlink\.com|braip\.com|buy\.stripe\.com|checkout\.stripe\.com|mpago\.la|mercadopago\.com\.br|link\.mercadopago\.com\.br|pagar\.me|asaas\.com|sandbox\.asaas\.com|pag\.ae|yampi\.com\.br|nuvemshop\.com\.br|appmax\.com\.br|doppus\.com|guru\.digital|digitalmanager\.guru)$/i;

const hostDe = (u: string) => {
  try { return new URL(u).hostname.toLowerCase().replace(/^www\./, ""); } catch { return ""; }
};

/** De que tipo é um link: grupo, WhatsApp, rede, checkout ou página. */
export function categoriaDoLink(link: string): CategoriaDoLink {
  const h = hostDe(link);
  const l = link.toLowerCase();
  if (!h) return "pagina";
  if (h === "chat.whatsapp.com" || l.includes("whatsapp.com/channel/") || h === "t.me" || h === "telegram.me" || h === "discord.gg" || (h === "discord.com" && l.includes("/invite/"))) return "grupo";
  if (h === "wa.me" || h === "api.whatsapp.com" || h === "whatsapp.com" || h === "web.whatsapp.com") return "whatsapp";
  if (/(^|\.)(instagram\.com|ig\.me|facebook\.com|fb\.me|fb\.com|m\.me|tiktok\.com|youtube\.com|youtu\.be|linkedin\.com|x\.com|twitter\.com|threads\.net|pinterest\.com|pin\.it)$/.test(h) || h === "g.page" || h === "maps.app.goo.gl") return "rede";
  if (CHECKOUTS.test(h) || /^(checkout|pay|pagamento|pague)\./.test(h) || /\/(checkout|pagamento|pay)(\/|$|\?)/.test(new URL(link).pathname + "/")) return "checkout";
  return "pagina";
}

/** Que categorias servem a cada campo (a primeira é a principal). */
export const CATEGORIAS_DO_CAMPO: Record<TipoDeCampo, CategoriaDoLink[]> = {
  pagina: ["pagina"],
  checkout: ["checkout", "pagina"],
  grupo: ["grupo", "whatsapp"],
  whatsapp: ["whatsapp", "grupo"],
  rede: ["rede"],
};

/**
 * INF-35 R2: só entra na lista link real. Fora: endereço de exemplo/placeholder (demo, exemplo, example, localhost...)
 * e rótulo marcado como demo. Produto, outro mapa e anúncio que apontam só para a home (sem caminho) também saem:
 * "Pulso → aceleriq.com/" engana. Site do perfil, da casa, domínio, base e "Site da Aceleriq" podem ser a home.
 * Só filtra na lista; nada é apagado do banco.
 */
const PLACEHOLDER = /(^|[.\/_-])(exemplo|example|placeholder|lorem|seu-?link|seu-?site|xxx|localhost)([.\/_-]|$)/i;
// "-demo" no fim do endereço só conta como lixo em checkout (pay.kiwify.com.br/pulso-demo); página real pode se chamar /agendar-demo.
const DEMO_NO_CAMINHO = /(^|[/_-])demo(\/|$)/i;
const HOST_DE_EXEMPLO = /(^|\.)(example\.(com|org|net)|localhost)$|\.(test|example|invalid|localhost)$|^127\.0\.0\.1$/i;
const ROTULO_DEMO = /\[demo\]|\(demo\)/i;
const ORIGENS_SEM_HOME: OrigemDoLink[] = ["produto_aceleriq", "lab"];
const RASTREIO = /^(utm_[a-z_]+|fbclid|gclid|ref|src)$/i;

export function linkReal(origem: OrigemDoLink, url: string, rotulo = ""): boolean {
  let u: URL;
  try { u = new URL(url); } catch { return false; }
  const h = u.hostname.toLowerCase();
  if (HOST_DE_EXEMPLO.test(h) || PLACEHOLDER.test(h) || PLACEHOLDER.test(u.pathname)) return false;
  if (DEMO_NO_CAMINHO.test(u.pathname) && categoriaDoLink(url) === "checkout") return false;
  if (ROTULO_DEMO.test(rotulo)) return false;
  if (ORIGENS_SEM_HOME.includes(origem) && (u.pathname === "/" || u.pathname === "") && (u.hash === "" || u.hash === "#") && [...u.searchParams.keys()].every((k) => RASTREIO.test(k))) return false;
  return true;
}

export const chaveDoLink = (l: string) => l.toLowerCase().replace(/^https?:\/\/(www\.)?/, "").replace(/[/?#]+$/, "");

const dominio = (u: string) => u.replace(/^https?:\/\/(www\.)?/, "").replace(/\/+$/, "");

export interface GruposDeOpcoes { daBase: OpcaoDeLink[]; detectadas: OpcaoDeLink[]; total: number }

function opcoesDaBase(campo: CampoDeLink, links: LinksDoCliente, redes: RedeDoCliente[]): OpcaoDeLink[] {
  const saida: OpcaoDeLink[] = [];
  if (campo.tipo === "pagina" || campo.tipo === "checkout") {
    for (const p of links.produtos) {
      const link = campo.tipo === "checkout" ? p.checkout || p.landing : p.landing || p.checkout;
      if (!link || !linkReal("base", link, p.nome)) continue;
      const usaOutro = campo.tipo === "checkout" ? !p.checkout : !p.landing;
      saida.push({ chave: `base:${p.id}`, link, rotulo: `${p.nome}${usaOutro ? (campo.tipo === "checkout" ? " (sem checkout: página)" : " (só checkout)") : ""}`, origem: "base", categoria: categoriaDoLink(link), escolha: { tipo: "produto", id: p.id, campo: campo.tipo === "checkout" ? "checkout" : "landing" }, par: { landing: p.landing, checkout: p.checkout } });
    }
  }
  if (campo.tipo === "grupo" || campo.tipo === "whatsapp") {
    for (const g of links.grupos) saida.push({ chave: `base:${g.id}`, link: g.link, rotulo: `${g.nome || ROTULO_DO_GRUPO[g.tipo]} · ${ROTULO_DO_GRUPO[g.tipo]}`, origem: "base", categoria: categoriaDoLink(g.link), escolha: { tipo: "grupo", id: g.id } });
  }
  if (campo.tipo === "rede") {
    const daRede = redes.filter((r) => !campo.rede || r.rede === campo.rede);
    const outras = redes.filter((r) => campo.rede && r.rede !== campo.rede);
    for (const r of [...daRede, ...outras]) saida.push({ chave: `base:${r.id}`, link: r.link, rotulo: `${ROTULO_DA_REDE[r.rede]}${r.usuario ? ` · @${r.usuario}` : ""}`, origem: r.origem === "conexao" ? "conexao" : "base", categoria: "rede", escolha: { tipo: "rede", id: r.id } });
  }
  // Página: a home e o site cadastrados como "rede site" também servem.
  if (campo.tipo === "pagina") {
    for (const r of redes.filter((x) => x.rede === "site" && linkReal("base", r.link))) saida.push({ chave: `base:${r.id}`, link: r.link, rotulo: `Site · ${dominio(r.link)}`, origem: r.origem === "conexao" ? "conexao" : "base", categoria: "pagina", escolha: { tipo: "rede", id: r.id } });
  }
  return saida;
}

/** As opções do campo: primeiro a base, depois o detectado que serve, sem repetir endereço. */
const PESO_DA_ORIGEM: Record<OrigemDoLink, number> = { base: 0, produto_aceleriq: 1, aceleriq: 2, conexao: 3, mesa_site: 4, site_casa: 5, dominio: 6, perfil: 7, lab: 8, anuncio: 9, colado: 10 };

export function opcoesDoCampo(campo: CampoDeLink, links: LinksDoCliente, redes: RedeDoCliente[], detectados: LinkDetectado[], busca = ""): GruposDeOpcoes {
  const daBase = opcoesDaBase(campo, links, redes);
  const vistos = new Set(daBase.map((o) => chaveDoLink(o.link)));
  const daBaseK = new Set(vistos);
  const servem = CATEGORIAS_DO_CAMPO[campo.tipo];
  const detectadas: OpcaoDeLink[] = [];
  // Mesmo endereço em várias fontes: fica a mais forte (produto com checkout > conexão/site > perfil > outro mapa > anúncio).
  const ordenados = [...detectados].sort((a, b) => PESO_DA_ORIGEM[a.origem] - PESO_DA_ORIGEM[b.origem]);
  for (const d of ordenados) {
    const link = campo.tipo === "checkout" && d.par ? d.par.checkout || d.link : campo.tipo === "pagina" && d.par ? d.par.landing || d.link : d.link;
    const url = urlValida(link);
    if (!url || !linkReal(d.origem, url, d.rotulo)) continue;
    const cat = categoriaDoLink(url);
    if (servem.indexOf(cat) < 0 && !(d.par && (campo.tipo === "pagina" || campo.tipo === "checkout"))) continue;
    const k = chaveDoLink(url);
    // "Site da Aceleriq" é sempre uma opção do seletor (só some se já estiver na base).
    const chaveVista = d.origem === "aceleriq" ? `aceleriq:${k}` : k;
    if (d.origem === "aceleriq" ? daBaseK.has(k) || vistos.has(chaveVista) : vistos.has(k)) continue;
    vistos.add(chaveVista);
    detectadas.push({ chave: `det:${d.origem}:${k}`, link: url, rotulo: d.rotulo || dominio(url), origem: d.origem, categoria: cat, miniatura: d.miniatura ?? null, podeSalvar: d.origem !== "aceleriq", par: d.par });
  }
  // Rede pedida primeiro (ex.: Instagram no nó de Instagram).
  if (campo.tipo === "rede" && campo.rede) detectadas.sort((a, b) => Number(redeDoLink(b.link) === campo.rede) - Number(redeDoLink(a.link) === campo.rede));
  // A categoria principal do campo antes das que só servem de reserva.
  detectadas.sort((a, b) => servem.indexOf(a.categoria) - servem.indexOf(b.categoria));
  const q = busca.trim().toLowerCase();
  const filtra = (o: OpcaoDeLink) => !q || o.rotulo.toLowerCase().includes(q) || o.link.toLowerCase().includes(q) || ROTULO_DA_ORIGEM[o.origem].toLowerCase().includes(q);
  const b = daBase.filter(filtra);
  const d = detectadas.filter(filtra);
  return { daBase: b, detectadas: d, total: daBase.length + detectadas.length };
}

/**
 * "Salvar na base" (1 clique): o link detectado vira item da base do jeito que o campo pede
 * (página/checkout = produto; grupo/WhatsApp = grupo; rede = rede). Devolve os links novos e a
 * escolha que o nó passa a guardar (e que segue a base dali em diante).
 */
export function promoverParaBase(links: LinksDoCliente, campo: CampoDeLink, op: Pick<OpcaoDeLink, "link" | "rotulo" | "par">): { links: LinksDoCliente; escolha: EscolhaDoAtivo } | null {
  const url = urlValida(op.link);
  if (!url) return null;
  const nome = (op.rotulo || dominio(url)).slice(0, 120);
  if (campo.tipo === "pagina" || campo.tipo === "checkout") {
    const landing = op.par ? op.par.landing : campo.tipo === "pagina" ? url : null;
    const checkout = op.par ? op.par.checkout : campo.tipo === "checkout" ? url : null;
    const id = idNovo("prd");
    return { links: { ...links, produtos: [...links.produtos, { id, nome, landing: landing ? urlValida(landing) : null, checkout: checkout ? urlValida(checkout) : null, preco: null }] }, escolha: { tipo: "produto", id, campo: campo.tipo === "checkout" ? "checkout" : "landing" } };
  }
  if (campo.tipo === "grupo" || campo.tipo === "whatsapp") {
    const id = idNovo("grp");
    const tipo = categoriaDoLink(url) === "whatsapp" ? "outro" : tipoDoGrupoPeloLink(url);
    return { links: { ...links, grupos: [...links.grupos, { id, tipo, nome, link: url }] }, escolha: { tipo: "grupo", id } };
  }
  const rede: Rede = redeDoLink(url, campo.rede && categoriaDoLink(url) === "rede" ? undefined : campo.rede);
  const id = idNovo("red");
  return { links: { ...links, redes: [...links.redes, { id, rede, link: url, usuario: usuarioDoLink(rede, url) }] }, escolha: { tipo: "rede", id } };
}
