import { afterEach, describe, expect, it, vi } from "vitest";
import { CACHE_VERSAO, decidirQuadro, quadroPermitido } from "../../config/quadro-permitido.js";

/**
 * 08/12/2026: aceleriq.com/sistemas passou a mandar frame-ancestors com https://aceleriq.online, mas o painel seguiu
 * respondendo permite:false por até 1 h: era o "não" antigo guardado no cache. A checagem em si estava certa.
 */
const CSP_DO_SITE = "frame-ancestors 'self' https://aceleriq.com https://www.aceleriq.com https://aceleriq.com.br https://www.aceleriq.com.br https://aceleriq.online";
const h = (o: Record<string, string>) => new Headers(o);

describe("checagem do frame-ancestors", () => {
  it("aceita a origem do painel quando ela está na lista (produção e preview em workers.dev)", () => {
    expect(decidirQuadro(h({ "content-security-policy": CSP_DO_SITE }), "https://aceleriq.online", "https://aceleriq.com/sistemas")).toEqual({ permite: true, motivo: "csp_frame_ancestors_aceita" });
    const noPreview = "frame-ancestors 'self' https://aceleriq.online https://*.almirbarrosbueno.workers.dev";
    expect(decidirQuadro(h({ "content-security-policy": noPreview }), "https://rafael-produto-aceleriq-painel.almirbarrosbueno.workers.dev", "https://aceleriq.com/sistemas").permite).toBe(true);
  });
  it("recusa quando a origem do painel não está na lista (e o preview sozinho não entra)", () => {
    expect(decidirQuadro(h({ "content-security-policy": CSP_DO_SITE }), "https://x-aceleriq-painel.almirbarrosbueno.workers.dev", "https://aceleriq.com/sistemas")).toEqual({ permite: false, motivo: "csp_frame_ancestors" });
    expect(decidirQuadro(h({ "content-security-policy": CSP_DO_SITE }), "https://aceleriq.online.evil.com", "https://aceleriq.com/sistemas").permite).toBe(false);
  });
  it("com CSP dividido em vários cabeçalhos (vírgula) e X-Frame-Options antigo junto, vale o frame-ancestors", () => {
    expect(decidirQuadro(h({ "content-security-policy": `default-src 'self', ${CSP_DO_SITE}`, "x-frame-options": "SAMEORIGIN" }), "https://aceleriq.online", "https://aceleriq.com/sistemas").permite).toBe(true);
  });
});

describe("cache do /api/lab/quadro", () => {
  const original = { caches: (globalThis as any).caches, fetch: globalThis.fetch };
  afterEach(() => { (globalThis as any).caches = original.caches; globalThis.fetch = original.fetch; vi.restoreAllMocks(); });

  function cacheFalso() {
    const guardado = new Map<string, Response>();
    (globalThis as any).caches = { default: { match: async (r: Request) => guardado.get(r.url)?.clone(), put: async (r: Request, v: Response) => { guardado.set(r.url, v); } } };
    return guardado;
  }
  const ctxFalso = () => { const p: Promise<unknown>[] = []; return { waitUntil: (x: Promise<unknown>) => p.push(x), espera: () => Promise.all(p) }; };
  const pedido = "https://aceleriq.online/api/lab/quadro?url=" + encodeURIComponent("https://aceleriq.com/sistemas");
  const siteResponde = (csp: string) => { globalThis.fetch = (async () => { const r = new Response("<html/>", { status: 200, headers: { "content-security-policy": csp } }); Object.defineProperty(r, "url", { value: "https://aceleriq.com/sistemas" }); return r; }) as any; };

  it("um 'não' velho guardado antes da correção não vale mais: a chave tem versão e a pergunta vai ao site", async () => {
    const guardado = cacheFalso();
    guardado.set(`https://aceleriq.online/api/lab/quadro?url=${encodeURIComponent("https://aceleriq.com/sistemas")}`, Response.json({ permite: false, motivo: "csp_frame_ancestors" }));
    siteResponde(CSP_DO_SITE);
    const ctx = ctxFalso();
    const r = await (await quadroPermitido(new Request(pedido), {}, ctx)).json();
    expect(r).toMatchObject({ permite: true, motivo: "csp_frame_ancestors_aceita" });
    await ctx.espera();
    expect([...guardado.keys()].some((k) => k.endsWith(`&v=${CACHE_VERSAO}`))).toBe(true);
  });

  it("'sim' fica 1 h, 'não' só 5 min e 'não deu para saber' não fica", async () => {
    cacheFalso();
    siteResponde(CSP_DO_SITE);
    const sim = await quadroPermitido(new Request(pedido), {}, ctxFalso());
    expect(sim.headers.get("cache-control")).toBe("public, max-age=3600");
    cacheFalso();
    siteResponde("frame-ancestors 'none'");
    const nao = await quadroPermitido(new Request(pedido), {}, ctxFalso());
    expect((await nao.clone().json()).permite).toBe(false);
    expect(nao.headers.get("cache-control")).toBe("public, max-age=300");
    cacheFalso();
    globalThis.fetch = (async () => { throw new Error("rede"); }) as any;
    const sem = await quadroPermitido(new Request(pedido), {}, ctxFalso());
    expect((await sem.json()).permite).toBeNull();
    expect(sem.headers.get("cache-control")).toBe("no-store");
  });

  it("a origem do painel vem da própria requisição (produção e preview não se misturam no cache)", async () => {
    const guardado = cacheFalso();
    siteResponde(CSP_DO_SITE);
    const ctx = ctxFalso();
    await quadroPermitido(new Request(pedido), {}, ctx);
    const rp = await (await quadroPermitido(new Request(pedido.replace("aceleriq.online", "rafael-produto-aceleriq-painel.almirbarrosbueno.workers.dev")), {}, ctx)).json();
    expect(rp.permite).toBe(false);
    await ctx.espera();
    expect(guardado.size).toBe(2);
  });
});
