/**
 * Links e ativos do cliente (INF-24 leva C, t146u, 08/12/2026): a fonte única dos links que o
 * painel usa para montar funil, copy e Mesa. Regras puras (sem Deno, sem banco): a tela, o Lab, a
 * Mesa e o MCP importam este arquivo.
 *
 * Onde mora: profiles.services_config.links (jsonb que já existe; sem tabela nova e sem DDL). Fica
 * no cadastro do cliente porque é dado do cadastro, e porque o contexto montado pela IA
 * (cliente_kit_marca.contexto) é regravado pela montagem: link digitado à mão não pode sumir lá.
 *
 * Junta, sem copiar à mão, o que o painel já sabe por conexão:
 * - cliente_redes_sociais (rede + endereço, cadastradas na Mesa Instagram);
 * - external_accounts (Instagram/Facebook conectados: @handle).
 * O que é digitado vence o que veio da conexão quando os dois apontam para a mesma rede e endereço.
 */

type Objeto = Record<string, unknown>;

export const TIPOS_DE_GRUPO = ["whatsapp_grupo", "whatsapp_comunidade", "whatsapp_canal", "telegram", "discord", "comunidade", "outro"] as const;
export type TipoDeGrupo = (typeof TIPOS_DE_GRUPO)[number];

export const REDES = ["instagram", "facebook", "tiktok", "youtube", "linkedin", "x", "threads", "pinterest", "google", "site", "outro"] as const;
export type Rede = (typeof REDES)[number];

export const ROTULO_DO_GRUPO: Record<TipoDeGrupo, string> = {
  whatsapp_grupo: "Grupo de WhatsApp",
  whatsapp_comunidade: "Comunidade de WhatsApp",
  whatsapp_canal: "Canal de WhatsApp",
  telegram: "Telegram",
  discord: "Discord",
  comunidade: "Comunidade",
  outro: "Outro",
};

export const ROTULO_DA_REDE: Record<Rede, string> = {
  instagram: "Instagram",
  facebook: "Facebook",
  tiktok: "TikTok",
  youtube: "YouTube",
  linkedin: "LinkedIn",
  x: "X (Twitter)",
  threads: "Threads",
  pinterest: "Pinterest",
  google: "Google (perfil da empresa)",
  site: "Site",
  outro: "Outro",
};

export interface ProdutoDoCliente { id: string; nome: string; landing: string | null; checkout: string | null; preco: string | null }
export interface GrupoDoCliente { id: string; tipo: TipoDeGrupo; nome: string; link: string }
export interface RedeDoCliente { id: string; rede: Rede; link: string; usuario: string | null; origem?: "cadastro" | "conexao" }
export interface LinksDoCliente { versao: 1; produtos: ProdutoDoCliente[]; grupos: GrupoDoCliente[]; redes: RedeDoCliente[]; atualizado_em: string | null }

export const LINKS_VAZIOS: LinksDoCliente = { versao: 1, produtos: [], grupos: [], redes: [], atualizado_em: null };

const MAX = { produtos: 40, grupos: 30, redes: 20 } as const;

const obj = (v: unknown): Objeto => (v && typeof v === "object" && !Array.isArray(v) ? (v as Objeto) : {});
const lista = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const texto = (v: unknown, max: number): string => (typeof v === "string" ? v.trim().slice(0, max) : "");

/**
 * Link completo e seguro: aceita "site.com/x" (põe https://), recusa outro esquema, espaço,
 * endereço local/privado e texto que não é endereço. Devolve null quando não serve.
 */
export function urlValida(v: unknown): string | null {
  let s = texto(v, 600);
  if (!s) return null;
  if (/\s/.test(s)) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = `https://${s.replace(/^\/+/, "")}`;
  let u: URL;
  try { u = new URL(s); } catch { return null; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  const host = u.hostname.toLowerCase();
  if (!host.includes(".") || host.endsWith(".") || /^(localhost|.*\.local|.*\.internal)$/.test(host)) return null;
  if (/^(\d+\.){3}\d+$/.test(host) && /^(10\.|127\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)) return null;
  if (u.username || u.password) return null;
  return u.toString();
}

/** Por que o link não serve (para a tela), ou null quando serve ou está vazio. */
export function problemaDoLink(v: unknown): string | null {
  if (!texto(v, 600)) return null;
  return urlValida(v) ? null : "Link inválido: use um endereço completo, como https://site.com/pagina";
}

const DOMINIO_DA_REDE: Partial<Record<Rede, (u: string) => string>> = {
  instagram: (u) => `https://www.instagram.com/${u}/`,
  facebook: (u) => `https://www.facebook.com/${u}`,
  tiktok: (u) => `https://www.tiktok.com/@${u}`,
  youtube: (u) => `https://www.youtube.com/@${u}`,
  x: (u) => `https://x.com/${u}`,
  threads: (u) => `https://www.threads.net/@${u}`,
  pinterest: (u) => `https://www.pinterest.com/${u}/`,
  linkedin: (u) => `https://www.linkedin.com/in/${u}/`,
};

/** "@marca" ou "marca" vira o link da rede; um link inteiro passa pela validação. */
export function linkDaRede(rede: Rede, entrada: unknown): { link: string; usuario: string | null } | null {
  const s = texto(entrada, 600);
  if (!s) return null;
  const usuario = s.replace(/^@/, "");
  const pareceLink = /[/:]/.test(s) || /^www\./i.test(s);
  if (!pareceLink && /^[A-Za-z0-9._-]{1,60}$/.test(usuario) && !usuario.includes("..") && DOMINIO_DA_REDE[rede]) {
    return { link: DOMINIO_DA_REDE[rede]!(usuario), usuario };
  }
  const link = urlValida(s);
  if (!link) return null;
  return { link, usuario: usuarioDoLink(rede, link) };
}

/** O @ que aparece no link de uma rede conhecida (instagram.com/marca → marca). */
export function usuarioDoLink(rede: Rede, link: string): string | null {
  try {
    const u = new URL(link);
    const partes = u.pathname.split("/").filter(Boolean);
    if (!partes.length) return null;
    const p = partes[0].replace(/^@/, "");
    if (rede === "linkedin" && (partes[0] === "in" || partes[0] === "company")) return partes[1] || null;
    if (["instagram", "facebook", "tiktok", "youtube", "x", "threads", "pinterest"].includes(rede) && /^[A-Za-z0-9._-]{1,60}$/.test(p)) return p;
  } catch { /* sem usuário */ }
  return null;
}

/** Descobre a rede pelo endereço (para o que chega de cliente_redes_sociais sem rede conhecida). */
export function redeDoLink(link: string, dica?: string): Rede {
  const d = (dica || "").toLowerCase();
  if ((REDES as readonly string[]).includes(d)) return d as Rede;
  let h = "";
  try { h = new URL(link).hostname.toLowerCase(); } catch { return "outro"; }
  if (h.includes("instagram.")) return "instagram";
  if (h.includes("facebook.") || h === "fb.com") return "facebook";
  if (h.includes("tiktok.")) return "tiktok";
  if (h.includes("youtube.") || h === "youtu.be") return "youtube";
  if (h.includes("linkedin.")) return "linkedin";
  if (h === "x.com" || h.includes("twitter.")) return "x";
  if (h.includes("threads.")) return "threads";
  if (h.includes("pinterest.")) return "pinterest";
  if (h.includes("g.page") || h.includes("google.")) return "google";
  return "site";
}

/** Tipo do grupo pelo endereço (chat.whatsapp.com = grupo, /channel/ = canal, t.me, discord). */
export function tipoDoGrupoPeloLink(link: string, atual?: TipoDeGrupo): TipoDeGrupo {
  if (atual && atual !== "outro") return atual;
  const l = link.toLowerCase();
  if (l.includes("whatsapp.com/channel/")) return "whatsapp_canal";
  if (l.includes("chat.whatsapp.com/")) return "whatsapp_grupo";
  if (l.includes("t.me/") || l.includes("telegram.")) return "telegram";
  if (l.includes("discord.gg/") || l.includes("discord.com/")) return "discord";
  return atual || "comunidade";
}

let seq = 0;
export function idNovo(prefixo: string): string {
  seq = (seq + 1) % 1e6;
  return `${prefixo}_${Date.now().toString(36)}${seq.toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
}

/** Lê e limpa o que está gravado (links inválidos saem, ids repetidos ganham id novo). */
export function normalizarLinks(v: unknown): LinksDoCliente {
  const o = obj(v);
  const usados = new Set<string>();
  const id = (bruto: unknown, p: string) => {
    let s = texto(bruto, 60);
    if (!s || usados.has(s) || !/^[A-Za-z0-9_-]+$/.test(s)) s = idNovo(p);
    usados.add(s);
    return s;
  };
  const produtos: ProdutoDoCliente[] = [];
  for (const b of lista(o.produtos).map(obj)) {
    const nome = texto(b.nome, 120);
    const landing = urlValida(b.landing);
    const checkout = urlValida(b.checkout);
    if (!nome && !landing && !checkout) continue;
    produtos.push({ id: id(b.id, "prod"), nome: nome || "Produto sem nome", landing, checkout, preco: texto(b.preco, 40) || null });
    if (produtos.length >= MAX.produtos) break;
  }
  const grupos: GrupoDoCliente[] = [];
  for (const b of lista(o.grupos).map(obj)) {
    const link = urlValida(b.link);
    if (!link) continue;
    const tipo = (TIPOS_DE_GRUPO as readonly string[]).includes(String(b.tipo)) ? (b.tipo as TipoDeGrupo) : tipoDoGrupoPeloLink(link);
    grupos.push({ id: id(b.id, "grp"), tipo, nome: texto(b.nome, 120) || ROTULO_DO_GRUPO[tipo], link });
    if (grupos.length >= MAX.grupos) break;
  }
  const redes: RedeDoCliente[] = [];
  for (const b of lista(o.redes).map(obj)) {
    const link = urlValida(b.link);
    if (!link) continue;
    const rede = redeDoLink(link, String(b.rede || ""));
    redes.push({ id: id(b.id, "rede"), rede, link, usuario: texto(b.usuario, 60) || usuarioDoLink(rede, link) });
    if (redes.length >= MAX.redes) break;
  }
  return { versao: 1, produtos, grupos, redes, atualizado_em: texto(o.atualizado_em, 40) || null };
}

/** Os links lidos do cadastro (services_config de profiles). */
export function linksDoCadastro(servicesConfig: unknown): LinksDoCliente {
  return normalizarLinks(obj(servicesConfig).links);
}

/** services_config com os links novos, sem tocar no resto (planos, cobrança, pulso...). */
export function servicesConfigComLinks(servicesConfig: unknown, links: LinksDoCliente, agora = new Date()): Objeto {
  const limpo = normalizarLinks({ ...links, atualizado_em: agora.toISOString() });
  return { ...obj(servicesConfig), links: limpo };
}

export interface ContaConectada { platform?: string | null; handle?: string | null; display_name?: string | null }
export interface RedeCadastradaNaMesa { id?: string | null; rede?: string | null; endereco?: string | null }

/**
 * As redes que valem: as do cadastro + as que o painel já conhece por conexão (Mesa Instagram e
 * contas conectadas), sem repetir o mesmo endereço.
 */
export function juntarRedes(links: LinksDoCliente, mesa: RedeCadastradaNaMesa[] = [], contas: ContaConectada[] = []): RedeDoCliente[] {
  const saida: RedeDoCliente[] = links.redes.map((r) => ({ ...r, origem: "cadastro" as const }));
  const chave = (l: string) => l.toLowerCase().replace(/^https?:\/\/(www\.)?/, "").replace(/\/+$/, "");
  const tem = new Set(saida.map((r) => chave(r.link)));
  const por = (r: RedeDoCliente | null) => { if (r && !tem.has(chave(r.link))) { tem.add(chave(r.link)); saida.push(r); } };
  for (const m of mesa) {
    const link = urlValida(m.endereco);
    if (!link) continue;
    const rede = redeDoLink(link, String(m.rede || ""));
    por({ id: `mesa_${texto(m.id, 40) || chave(link).slice(0, 20)}`.replace(/[^A-Za-z0-9_-]/g, "_"), rede, link, usuario: usuarioDoLink(rede, link), origem: "conexao" });
  }
  for (const c of contas) {
    const p = String(c.platform || "").toLowerCase();
    const rede: Rede | null = p.includes("instagram") ? "instagram" : p.includes("facebook") ? "facebook" : null;
    const handle = texto(c.handle, 60).replace(/^@/, "");
    if (!rede || !handle || !/^[A-Za-z0-9._-]+$/.test(handle)) continue;
    const r = linkDaRede(rede, handle);
    if (r) por({ id: `conta_${rede}_${handle}`.replace(/[^A-Za-z0-9_-]/g, "_"), rede, link: r.link, usuario: r.usuario, origem: "conexao" });
  }
  return saida;
}

/** Quantos links há (para o contador da aba). */
export function totalDeLinks(l: LinksDoCliente, redes?: RedeDoCliente[]): number {
  return l.produtos.length + l.grupos.length + (redes ? redes.length : l.redes.length);
}

/**
 * Bloco de texto para o prompt da Mesa (mesma fonte, nada digitado de novo). Sem dado de terceiro:
 * só nome do produto, links públicos e rótulos.
 */
export function linksParaPrompt(l: LinksDoCliente, redes?: RedeDoCliente[], teto = 2500): string {
  const linhas: string[] = [];
  if (l.produtos.length) {
    linhas.push("Produtos e páginas:");
    for (const p of l.produtos) linhas.push(`- ${p.nome}${p.preco ? ` (${p.preco})` : ""}${p.landing ? `: página ${p.landing}` : ""}${p.checkout ? `; checkout ${p.checkout}` : ""}`);
  }
  if (l.grupos.length) {
    linhas.push("Grupos e comunidades:");
    for (const g of l.grupos) linhas.push(`- ${ROTULO_DO_GRUPO[g.tipo]}: ${g.nome} ${g.link}`);
  }
  const rs = redes || l.redes;
  if (rs.length) {
    linhas.push("Redes e site:");
    for (const r of rs) linhas.push(`- ${ROTULO_DA_REDE[r.rede]}${r.usuario ? ` @${r.usuario}` : ""}: ${r.link}`);
  }
  const s = linhas.join("\n");
  return s.length > teto ? `${s.slice(0, teto - 1)}…` : s;
}

// ------------------------------------------------------------------ Lab canvas

/** Que ativo da base cada tipo de etapa do Lab puxa. */
export type TipoDeAtivo = "produto" | "grupo" | "rede";
export interface EscolhaDoAtivo { tipo: TipoDeAtivo; id: string; campo?: "landing" | "checkout" }

const ETAPAS_DE_PAGINA = ["pagina_vendas", "pagina_captura", "landing", "vsl", "quiz", "webinar", "aplicacao", "home", "obrigado", "membros", "upsell", "downsell", "order_bump"];
const ETAPAS_DE_CHECKOUT = ["checkout"];
const ETAPAS_DE_GRUPO = ["whatsapp_grupo", "whatsapp_recuperacao"];
const REDE_DA_ETAPA: Record<string, Rede> = { instagram: "instagram", facebook: "facebook", youtube: "youtube", linkedin: "linkedin", google: "google", tiktok: "tiktok", organico: "instagram" };

export function ativoDaEtapa(tipo: string): { tipo: TipoDeAtivo; campo?: "landing" | "checkout"; rede?: Rede } | null {
  if (ETAPAS_DE_PAGINA.includes(tipo)) return { tipo: "produto", campo: "landing" };
  if (ETAPAS_DE_CHECKOUT.includes(tipo)) return { tipo: "produto", campo: "checkout" };
  if (ETAPAS_DE_GRUPO.includes(tipo)) return { tipo: "grupo" };
  if (REDE_DA_ETAPA[tipo]) return { tipo: "rede", rede: REDE_DA_ETAPA[tipo] };
  return null;
}

/** O link que a escolha aponta hoje na base (mudou na base, muda aqui). */
export function linkDaEscolha(e: EscolhaDoAtivo | null | undefined, l: LinksDoCliente, redes?: RedeDoCliente[]): { link: string | null; rotulo: string } | null {
  if (!e) return null;
  if (e.tipo === "produto") {
    const p = l.produtos.find((x) => x.id === e.id);
    if (!p) return null;
    const link = e.campo === "checkout" ? p.checkout || p.landing : p.landing || p.checkout;
    return { link, rotulo: p.nome };
  }
  if (e.tipo === "grupo") {
    const g = l.grupos.find((x) => x.id === e.id);
    return g ? { link: g.link, rotulo: g.nome } : null;
  }
  const r = (redes || l.redes).find((x) => x.id === e.id);
  return r ? { link: r.link, rotulo: `${ROTULO_DA_REDE[r.rede]}${r.usuario ? ` @${r.usuario}` : ""}` } : null;
}

export function escolhaValida(v: unknown): EscolhaDoAtivo | null {
  const o = obj(v);
  if (!["produto", "grupo", "rede"].includes(String(o.tipo))) return null;
  const id = texto(o.id, 80);
  if (!id) return null;
  return { tipo: o.tipo as TipoDeAtivo, id, ...(o.campo === "landing" || o.campo === "checkout" ? { campo: o.campo } : {}) };
}
