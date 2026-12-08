/**
 * Captura de página para as miniaturas do Laboratório em canvas (INF-24 v3, 07/12/2026).
 *
 * Rota: GET /api/lab/captura?url=<página>&tela=computador|celular
 * Responde a imagem (jpeg/png/webp) com cache de 24 h na Cache API da borda.
 *
 * Ordem (a primeira que devolver imagem de verdade vence):
 *   1. Navegador da própria Cloudflare (binding BROWSER, Browser Rendering), se estiver ligado.
 *   2. microlink.io (sem chave; limite baixo por dia, por isso fica atrás do cache).
 *   3. image.thum.io (sem chave).
 *   4. og:image / twitter:image da própria página.
 * Resposta leva o cabeçalho X-Captura-Fonte com a origem usada.
 * Sem imagem nenhuma: 404 em JSON, e a tela mostra o aviso com "Abrir em nova aba".
 */

const TTL = 60 * 60 * 24;
const TELAS = { computador: { w: 1280, h: 800 }, celular: { w: 390, h: 760 } };

function urlPublica(bruta) {
  let u;
  try { u = new URL(bruta); } catch { return null; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  const h = u.hostname.toLowerCase();
  if (!h.includes(".") || h === "localhost" || h.endsWith(".local") || h.endsWith(".localhost")) return null;
  if (/^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h) || h === "[::1]") return null;
  u.hash = "";
  return u;
}

const ehImagem = (r) => r && r.ok && /^image\//.test(r.headers.get("content-type") || "");

async function comPrazo(promessa, ms) {
  let t;
  const prazo = new Promise((_, rej) => { t = setTimeout(() => rej(new Error("prazo")), ms); });
  try { return await Promise.race([promessa, prazo]); } finally { clearTimeout(t); }
}

async function pelaCloudflare(env, url, tela) {
  if (!env || !env.BROWSER) return null;
  // Nome em variável: o bundler do Wrangler não tenta resolver o pacote, que só existe se o binding for ligado.
  const pacote = "@cloudflare/puppeteer";
  const { default: puppeteer } = await import(/* @vite-ignore */ pacote);
  const browser = await puppeteer.launch(env.BROWSER);
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: tela.w, height: tela.h, deviceScaleFactor: 1 });
    await page.goto(url, { waitUntil: "networkidle2", timeout: 20000 });
    const bytes = await page.screenshot({ type: "jpeg", quality: 78 });
    return new Response(bytes, { headers: { "content-type": "image/jpeg" } });
  } finally {
    await browser.close().catch(() => {});
  }
}

async function peloMicrolink(url, tela) {
  const q = new URLSearchParams({ url, screenshot: "true", meta: "false", embed: "screenshot.url", "viewport.width": String(tela.w), "viewport.height": String(tela.h), "viewport.deviceScaleFactor": "1", type: "jpeg" });
  const r = await comPrazo(fetch(`https://api.microlink.io/?${q}`, { headers: { accept: "image/*" } }), 25000);
  return ehImagem(r) ? r : null;
}

async function peloThum(url, tela) {
  const r = await comPrazo(fetch(`https://image.thum.io/get/width/${tela.w}/crop/${tela.h}/noanimate/${url}`), 20000);
  if (!ehImagem(r)) return null;
  // O thum.io devolve uma imagem de "carregando" pequena enquanto gera: ela não serve de miniatura.
  const tam = Number(r.headers.get("content-length") || 0);
  if (tam && tam < 12000) return null;
  return r;
}

async function pelaImagemSocial(url) {
  const r = await comPrazo(fetch(url, { headers: { "user-agent": "Mozilla/5.0 (compatible; AceleriqPreview/1.0)", accept: "text/html" }, redirect: "follow" }), 12000);
  if (!r.ok || !/html/.test(r.headers.get("content-type") || "")) return null;
  const html = (await r.text()).slice(0, 400000);
  const m = html.match(/<meta[^>]+(?:property|name)=["'](?:og:image(?::url)?|twitter:image(?::src)?)["'][^>]*>/i);
  if (!m) return null;
  const c = m[0].match(/content=["']([^"']+)["']/i);
  if (!c) return null;
  const img = new URL(c[1].replace(/&amp;/g, "&"), r.url || url);
  if (!urlPublica(img.toString())) return null;
  const i = await comPrazo(fetch(img.toString()), 12000);
  return ehImagem(i) ? i : null;
}

export async function capturaDePagina(request, env, ctx) {
  const u = new URL(request.url);
  const alvo = urlPublica(u.searchParams.get("url") || "");
  const tela = TELAS[u.searchParams.get("tela") === "celular" ? "celular" : "computador"];
  const nomeTela = u.searchParams.get("tela") === "celular" ? "celular" : "computador";
  if (!alvo) return Response.json({ erro: "url inválida" }, { status: 400, headers: { "cache-control": "no-store" } });

  const chave = new Request(`${u.origin}/api/lab/captura?url=${encodeURIComponent(alvo.toString())}&tela=${nomeTela}`, { method: "GET" });
  const cache = typeof caches !== "undefined" ? caches.default : null;
  if (cache) {
    const guardada = await cache.match(chave);
    if (guardada) {
      const r = new Response(guardada.body, guardada);
      r.headers.set("x-captura-cache", "sim");
      return r;
    }
  }

  const tentativas = [
    ["cloudflare", () => pelaCloudflare(env, alvo.toString(), tela)],
    ["microlink", () => peloMicrolink(alvo.toString(), tela)],
    ["thum.io", () => peloThum(alvo.toString(), tela)],
    ["og:image", () => pelaImagemSocial(alvo.toString())],
  ];
  const falhas = [];
  for (const [nome, tentar] of tentativas) {
    try {
      const r = await tentar();
      if (!r) { falhas.push(nome); continue; }
      const corpo = await r.arrayBuffer();
      if (corpo.byteLength < 1500) { falhas.push(nome); continue; }
      const resposta = new Response(corpo, {
        headers: {
          "content-type": r.headers.get("content-type") || "image/jpeg",
          "cache-control": `public, max-age=${nome === "og:image" ? 3600 : TTL}`,
          "x-captura-fonte": nome,
          "x-content-type-options": "nosniff",
        },
      });
      if (cache && ctx && nome !== "og:image") ctx.waitUntil(cache.put(chave, resposta.clone()));
      return resposta;
    } catch {
      falhas.push(nome);
    }
  }
  return Response.json({ erro: "sem captura", tentativas: falhas }, { status: 404, headers: { "cache-control": "no-store" } });
}
