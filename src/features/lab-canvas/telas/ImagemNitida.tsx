import { useEffect, useState, type ReactNode } from "react";

import { Image } from "lucide-react";

/**
 * Imagem de criativo sem borrar (t145u, 08/12): pede a maior versão que a fonte tem (ver
 * `imagemGrande` em fontes.ts) e NUNCA estica uma miniatura pequena. Se a imagem que chegou é
 * menor que o espaço (em px reais, com o devicePixelRatio), ela fica no tamanho natural, no
 * centro, sobre o fundo do nó, em vez de virar um borrão. `alt` vazio: é decorativa no cartão.
 */
export default function ImagemNitida({ src, lado, fundo, className, redonda, dados, fallback }: { src: string; lado: number; fundo?: string; className?: string; redonda?: boolean; dados?: Record<string, string>; fallback?: ReactNode }) {
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const [falhou, setFalhou] = useState(false);
  useEffect(() => { setFalhou(false); setNatural(null); }, [src]);
  const dpr = typeof window !== "undefined" ? Math.min(2, window.devicePixelRatio || 1) : 1;
  const pequena = !!natural && Math.min(natural.w, natural.h) < lado * dpr * 0.7;
  if (falhou) return <div className="flex h-full w-full items-center justify-center" style={{ background: fundo }} data-imagem-falhou="" title="Imagem do criativo indisponível">{fallback || <Image className="h-7 w-7" aria-hidden="true" />}</div>;
  return (
    <div className={`relative h-full w-full overflow-hidden ${redonda ? "rounded-full" : ""} ${className || ""}`} style={{ background: fundo }} data-imagem-nitida={pequena ? "natural" : "cheia"} {...dados}>
      <img
        src={src}
        alt=""
        draggable={false}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setFalhou(true)}
        onLoad={(ev) => setNatural({ w: ev.currentTarget.naturalWidth, h: ev.currentTarget.naturalHeight })}
        className={pequena ? "absolute left-1/2 top-1/2 max-h-full max-w-full -translate-x-1/2 -translate-y-1/2 rounded-md" : "h-full w-full object-cover"}
        style={pequena && natural ? { width: natural.w / dpr, height: natural.h / dpr } : { imageRendering: "auto" }}
      />
    </div>
  );
}
