/**
 * Miniaturas de página (INF-24 v3, 07/12/2026).
 *
 * A foto vem da rota do próprio painel, /api/lab/captura (worker aceleriq-painel), que tenta nesta
 * ordem: navegador da Cloudflare (se ligado), microlink, thum.io e og:image, com cache de 24 h.
 * Aqui no navegador guardamos o resultado em memória e no IndexedDB (7 dias), para não pedir de novo
 * a cada abertura do canvas. Várias etapas com o mesmo link dividem um pedido só.
 */

export const TELAS = { computador: { w: 1280, h: 800 }, celular: { w: 390, h: 760 } } as const;
export type TelaDaCaptura = keyof typeof TELAS;

const VALIDADE_MS = 7 * 24 * 60 * 60 * 1000;
const memoria = new Map<string, Promise<string | null>>();

export function enderecoDaCaptura(url: string, tela: TelaDaCaptura = "computador"): string {
  return `/api/lab/captura?url=${encodeURIComponent(url)}&tela=${tela}`;
}

function abrirBanco(): Promise<IDBDatabase | null> {
  return new Promise((ok) => {
    try {
      if (typeof indexedDB === "undefined") return ok(null);
      const p = indexedDB.open("aceleriq-lab-capturas", 1);
      p.onupgradeneeded = () => p.result.createObjectStore("capturas");
      p.onsuccess = () => ok(p.result);
      p.onerror = () => ok(null);
    } catch {
      ok(null);
    }
  });
}

async function lerGuardada(chave: string): Promise<Blob | null> {
  const db = await abrirBanco();
  if (!db) return null;
  return new Promise((ok) => {
    try {
      const t = db.transaction("capturas", "readonly").objectStore("capturas").get(chave);
      t.onsuccess = () => {
        const v = t.result as { blob: Blob; em: number } | undefined;
        ok(v && Date.now() - v.em < VALIDADE_MS ? v.blob : null);
      };
      t.onerror = () => ok(null);
    } catch {
      ok(null);
    }
  });
}

async function guardar(chave: string, blob: Blob) {
  const db = await abrirBanco();
  if (!db) return;
  try {
    db.transaction("capturas", "readwrite").objectStore("capturas").put({ blob, em: Date.now() }, chave);
  } catch {
    /* sem espaço: a memória basta */
  }
}

async function baixar(url: string, tela: TelaDaCaptura): Promise<string | null> {
  const guardada = await lerGuardada(`${url}|${tela}`);
  if (guardada) return URL.createObjectURL(guardada);
  try {
    const r = await fetch(enderecoDaCaptura(url, tela), { credentials: "same-origin" });
    if (!r.ok || !(r.headers.get("content-type") || "").startsWith("image/")) return null;
    const blob = await r.blob();
    if (blob.size < 1500) return null;
    void guardar(`${url}|${tela}`, blob);
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}

/** Devolve um endereço de imagem (blob:) ou null quando nenhuma fonte conseguiu a foto. */
export function obterCaptura(url: string, tela: TelaDaCaptura = "computador"): Promise<string | null> {
  const chave = `${url}|${tela}`;
  let p = memoria.get(chave);
  if (!p) {
    p = baixar(url, tela).then((r) => {
      if (!r) memoria.delete(chave);
      return r;
    });
    memoria.set(chave, p);
  }
  return p;
}
