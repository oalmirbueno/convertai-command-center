import { useEffect, useRef, useState, type RefObject } from "react";
import { obterCaptura, type TelaDaCaptura } from "./capturas";

/** Verdadeiro quando o elemento chegou perto da tela (lazy load). Sem IntersectionObserver, carrega logo. */
export function usePertoDaTela(ref: RefObject<Element>): boolean {
  const [perto, setPerto] = useState(typeof IntersectionObserver === "undefined");
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") { setPerto(true); return; }
    const io = new IntersectionObserver((entradas) => {
      if (entradas.some((x) => x.isIntersecting)) { setPerto(true); io.disconnect(); }
    }, { rootMargin: "200px" });
    io.observe(el);
    return () => io.disconnect();
  }, [ref]);
  return perto;
}

export function useCaptura(url: string | null, ativo = true, tela: TelaDaCaptura = "computador"): { src: string | null; estado: "carregando" | "ok" | "falhou" } {
  const [src, setSrc] = useState<string | null>(null);
  const [estado, setEstado] = useState<"carregando" | "ok" | "falhou">(url ? "carregando" : "falhou");
  useEffect(() => {
    let vivo = true;
    if (!url) { setSrc(null); setEstado("falhou"); return; }
    if (!ativo) return;
    setEstado("carregando");
    obterCaptura(url, tela).then((r) => {
      if (!vivo) return;
      setSrc(r);
      setEstado(r ? "ok" : "falhou");
    });
    return () => { vivo = false; };
  }, [url, ativo, tela]);
  return { src, estado };
}
