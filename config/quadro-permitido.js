/**
 * O site deixa abrir dentro do painel? (INF-27, 08/12/2026)
 *
 * Rota: GET /api/lab/quadro?url=<página>
 * Lê só os cabeçalhos da página pública (X-Frame-Options e Content-Security-Policy: frame-ancestors)
 * e responde { permite: true | false | null, motivo, final }. O navegador não avisa quando o quadro é
 * recusado (o iframe fica em branco e o "load" dispara igual), por isso a tela pergunta aqui antes.
 * permite null = não deu para saber (a tela cai no prazo + evento load).
 * Cache por página e por origem do painel. Resposta "sim" guarda 1 h; "não" guarda só 5 min (o dono do site muda o
 * cabeçalho e precisa ver o resultado logo: em 08/12/2026 um "não" velho ficou 1 h depois do frame-ancestors ser
 * corrigido); "não deu para saber" não guarda. A chave tem versão: subir CACHE_VERSAO descarta tudo que já foi guardado.
 */

const TTL_SIM = 60 * 60;
const TTL_NAO = 5 * 60;
export const CACHE_VERSAO = "2";

function urlPublica(bruta) {
  let u;
  try { u = new URL(bruta); } catch { return null; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  const h = u.hostname.toLowerCase();
  if (!h.includes(".") || h === "localhost" || h.endsWith(".local") || h.endsWith(".localhost")) return null;
  if (/^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h) || h.startsWith("[")) return null;
  u.hash = "";
  return u;
}

/** Uma fonte de frame-ancestors aceita a origem do painel? */
function fonteAceita(fonte, origem, origemDaPagina) {
  const f = fonte.trim();
  if (!f) return false;
  if (f === "*") return true;
  if (f === "'self'") return origem.origin === origemDaPagina.origin;
  if (f === "'none'") return false;
  if (/^[a-z][a-z0-9+.-]*:$/i.test(f)) return origem.protocol === f.toLowerCase();
  const m = /^(?:([a-z][a-z0-9+.-]*):\/\/)?(\*\.)?([^/:]+)(?::(\d+|\*))?/i.exec(f);
  if (!m) return false;
  const [, esquema, curinga, host, porta] = m;
  if (esquema && esquema.toLowerCase() + ":" !== origem.protocol && !(esquema.toLowerCase() === "http" && origem.protocol === "https:")) return false;
  const h = origem.hostname.toLowerCase();
  const alvo = host.toLowerCase();
  const bateHost = curinga ? h.endsWith(`.${alvo}`) : h === alvo;
  if (!bateHost) return false;
  if (porta && porta !== "*" && origem.port && origem.port !== porta) return false;
  return true;
}

/** Decide pelos cabeçalhos. frame-ancestors (CSP) manda sobre X-Frame-Options, como no navegador. */
export function decidirQuadro(cabecalhos, origemDoPainel, urlDaPagina) {
  const origem = new URL(origemDoPainel);
  const pagina = new URL(urlDaPagina);
  const csps = (cabecalhos.get("content-security-policy") || "").split(",");
  for (const csp of csps) {
    const diretiva = csp.split(";").map((d) => d.trim()).find((d) => /^frame-ancestors(\s|$)/i.test(d));
    if (!diretiva) continue;
    const fontes = diretiva.replace(/^frame-ancestors/i, "").trim().split(/\s+/).filter(Boolean);
    if (!fontes.length || fontes.includes("'none'")) return { permite: false, motivo: "csp_frame_ancestors_none" };
    return fontes.some((f) => fonteAceita(f, origem, pagina))
      ? { permite: true, motivo: "csp_frame_ancestors_aceita" }
      : { permite: false, motivo: "csp_frame_ancestors" };
  }
  const xfo = (cabecalhos.get("x-frame-options") || "").trim().toUpperCase();
  if (xfo) {
    const v = xfo.split(",")[0].trim();
    if (v === "DENY") return { permite: false, motivo: "x_frame_options_deny" };
    if (v === "SAMEORIGIN") return origem.origin === pagina.origin ? { permite: true, motivo: "x_frame_options_mesma_origem" } : { permite: false, motivo: "x_frame_options_sameorigin" };
  }
  return { permite: true, motivo: "sem_bloqueio" };
}

async function comPrazo(promessa, ms) {
  let t;
  const prazo = new Promise((_, rej) => { t = setTimeout(() => rej(new Error("prazo")), ms); });
  try { return await Promise.race([promessa, prazo]); } finally { clearTimeout(t); }
}

export async function quadroPermitido(request, env, ctx) {
  const u = new URL(request.url);
  const alvo = urlPublica(u.searchParams.get("url") || "");
  if (!alvo) return Response.json({ erro: "url inválida" }, { status: 400, headers: { "cache-control": "no-store" } });
  const origemDoPainel = u.origin;
  const chave = new Request(`${u.origin}/api/lab/quadro?url=${encodeURIComponent(alvo.toString())}&v=${CACHE_VERSAO}`, { method: "GET" });
  const cache = typeof caches !== "undefined" ? caches.default : null;
  if (cache) {
    const guardada = await cache.match(chave);
    if (guardada) return guardada;
  }
  let corpo;
  try {
    const r = await comPrazo(fetch(alvo.toString(), { method: "GET", redirect: "follow", headers: { "user-agent": "Mozilla/5.0 (compatible; AceleriqPreview/1.0)", accept: "text/html" } }), 10000);
    try { await r.body?.cancel(); } catch { /* corpo não interessa */ }
    const final = r.url || alvo.toString();
    corpo = { ...decidirQuadro(r.headers, origemDoPainel, final), final, status: r.status };
  } catch {
    return Response.json({ permite: null, motivo: "sem_resposta" }, { headers: { "cache-control": "no-store" } });
  }
  const ttl = corpo.permite === true ? TTL_SIM : TTL_NAO;
  const resposta = Response.json(corpo, { headers: { "cache-control": `public, max-age=${ttl}`, "x-content-type-options": "nosniff" } });
  if (cache && ctx) ctx.waitUntil(cache.put(chave, resposta.clone()));
  return resposta;
}
