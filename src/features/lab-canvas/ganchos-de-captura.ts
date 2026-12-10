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
  // O resultado guarda a chave pedida: trocar de URL (inclusive de null para uma URL) nunca devolve o estado da anterior.
  const chave = url ? `${url}|${tela}` : null;
  const [r, setR] = useState<{ chave: string | null; src: string | null; estado: "carregando" | "ok" | "falhou" }>({ chave, src: null, estado: url ? "carregando" : "falhou" });
  useEffect(() => {
    let vivo = true;
    if (!url) { setR({ chave: null, src: null, estado: "falhou" }); return; }
    if (!ativo) return;
    setR({ chave, src: null, estado: "carregando" });
    obterCaptura(url, tela).then((res) => {
      if (!vivo) return;
      setR({ chave, src: res, estado: res ? "ok" : "falhou" });
    });
    return () => { vivo = false; };
  }, [url, ativo, tela, chave]);
  if (r.chave !== chave) return { src: null, estado: url ? "carregando" : "falhou" };
  return { src: r.src, estado: r.estado };
}
