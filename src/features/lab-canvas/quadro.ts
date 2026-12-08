import { useEffect, useState } from "react";

/**
 * O site abre dentro do painel? (INF-27, 08/12/2026)
 *
 * 1. Mesma origem do painel: sim, sem perguntar.
 * 2. Pergunta à borda do painel (/api/lab/quadro), que lê X-Frame-Options e CSP frame-ancestors da
 *    página pública. É o jeito confiável: o navegador não avisa quando recusa o quadro.
 * 3. Sem resposta da borda (permite null, rota fora do ar): "sem_saber". A tela abre o iframe e usa
 *    prazo + evento load (PRAZO_DO_QUADRO_MS) para trocar pelo aviso se nada carregar.
 */

export type EstadoDoQuadro = "verificando" | "permite" | "bloqueado" | "sem_saber";
export interface RespostaDoQuadro { estado: EstadoDoQuadro; motivo?: string }

export const PRAZO_DO_QUADRO_MS = 9000;
const memoria = new Map<string, Promise<RespostaDoQuadro>>();

export function mesmaOrigem(url: string): boolean {
  try { return typeof window !== "undefined" && new URL(url).origin === window.location.origin; } catch { return false; }
}

export function enderecoDoQuadro(url: string): string {
  return `/api/lab/quadro?url=${encodeURIComponent(url)}`;
}

export function perguntarQuadro(url: string): Promise<RespostaDoQuadro> {
  if (mesmaOrigem(url)) return Promise.resolve({ estado: "permite", motivo: "mesma_origem" });
  const ja = memoria.get(url);
  if (ja) return ja;
  const p = (async (): Promise<RespostaDoQuadro> => {
    try {
      const r = await fetch(enderecoDoQuadro(url), { headers: { accept: "application/json" } });
      if (!r.ok || !/json/.test(r.headers.get("content-type") || "")) return { estado: "sem_saber", motivo: `rota_${r.status}` };
      const j = (await r.json()) as { permite?: boolean | null; motivo?: string };
      if (j.permite === true) return { estado: "permite", motivo: j.motivo };
      if (j.permite === false) return { estado: "bloqueado", motivo: j.motivo };
      return { estado: "sem_saber", motivo: j.motivo };
    } catch {
      return { estado: "sem_saber", motivo: "sem_rede" };
    }
  })();
  memoria.set(url, p);
  p.then((r) => { if (r.estado === "sem_saber") memoria.delete(url); });
  return p;
}

export function __zerarQuadrosParaTeste() { memoria.clear(); }

export function useQuadroPermitido(url: string | null, ativo = true): RespostaDoQuadro {
  const [r, setR] = useState<RespostaDoQuadro>({ estado: "verificando" });
  useEffect(() => {
    let vivo = true;
    if (!url) { setR({ estado: "bloqueado", motivo: "sem_link" }); return; }
    if (!ativo) return;
    setR({ estado: "verificando" });
    perguntarQuadro(url).then((x) => { if (vivo) setR(x); });
    return () => { vivo = false; };
  }, [url, ativo]);
  return r;
}

/** Texto curto do motivo do bloqueio para o aviso. */
export function motivoDoBloqueio(motivo?: string): string {
  if (!motivo) return "O site não deixa abrir dentro do painel.";
  if (motivo.startsWith("csp")) return "O site só deixa abrir dentro dele mesmo (CSP frame-ancestors).";
  if (motivo.startsWith("x_frame")) return "O site proíbe abrir em quadro (X-Frame-Options).";
  if (motivo === "prazo") return "A página não respondeu dentro do quadro.";
  return "O site não deixa abrir dentro do painel.";
}
