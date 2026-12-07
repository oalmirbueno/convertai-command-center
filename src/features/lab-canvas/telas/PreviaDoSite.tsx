import { useEffect, useRef, useState } from "react";
import { ExternalLink, Laptop, Maximize2, ShieldAlert, Smartphone, X } from "lucide-react";

/**
 * Prévia viva do site dentro do nó: iframe navegável no tamanho de verdade
 * (1280 px no computador, 390 px no celular), reduzido para caber no painel.
 * Site que bloqueia quadro (X-Frame-Options / frame-ancestors) não avisa o
 * navegador de volta, então o aviso e o "abrir em nova aba" ficam sempre à vista.
 */

export function linkValido(url: string | undefined | null): string | null {
  if (!url) return null;
  try {
    const u = new URL(url.trim());
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return u.toString();
  } catch {
    return null;
  }
}

const TELAS = { computador: { w: 1280, h: 800 }, celular: { w: 390, h: 760 } } as const;

function Quadro({ url, tela, largura }: { url: string; tela: keyof typeof TELAS; largura: number }) {
  const t = TELAS[tela];
  const escala = Math.min(1, largura / t.w);
  const [carregou, setCarregou] = useState(false);
  const [demorou, setDemorou] = useState(false);
  useEffect(() => {
    setCarregou(false);
    setDemorou(false);
    const id = window.setTimeout(() => setDemorou(true), 6000);
    return () => window.clearTimeout(id);
  }, [url, tela]);
  return (
    <div className="relative mx-auto overflow-hidden rounded-xl border border-[#E4E7EA] bg-[#FAFAFB]" style={{ width: t.w * escala, height: t.h * escala }}>
      <iframe
        key={`${url}|${tela}`}
        src={url}
        title="Prévia do site"
        className="origin-top-left border-0 bg-white"
        style={{ width: t.w, height: t.h, transform: `scale(${escala})` }}
        sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
        referrerPolicy="no-referrer"
        loading="lazy"
        onLoad={() => setCarregou(true)}
      />
      {!carregou && demorou ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-white/90 p-4 text-center text-[13px] text-[#3D4247]">
          <ShieldAlert className="h-6 w-6 text-[#B4410F]" aria-hidden="true" />
          Este site parece não deixar abrir a prévia aqui dentro.
          <a href={url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 rounded-full bg-[#111] px-3 py-1.5 font-semibold text-[#C4FF41]">
            Abrir em nova aba <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        </div>
      ) : null}
    </div>
  );
}

export default function PreviaDoSite({ url }: { url: string }) {
  const [tela, setTela] = useState<keyof typeof TELAS>("computador");
  const [grande, setGrande] = useState(false);
  const caixa = useRef<HTMLDivElement>(null);
  const [largura, setLargura] = useState(320);
  useEffect(() => {
    const el = caixa.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setLargura(el.clientWidth));
    ro.observe(el);
    setLargura(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  const botaoTela = (t: keyof typeof TELAS, Icone: typeof Laptop, rotulo: string) => (
    <button type="button" onClick={() => setTela(t)} aria-pressed={tela === t} className={`flex h-8 items-center gap-1 rounded-full px-2.5 text-[12px] ${tela === t ? "bg-[#111] text-white" : "text-[#3D4247] hover:bg-[#F1F3F5]"}`}>
      <Icone className="h-3.5 w-3.5" aria-hidden="true" /> {rotulo}
    </button>
  );
  return (
    <div ref={caixa} data-previa-do-site="">
      <div className="mb-2 flex items-center gap-1">
        {botaoTela("computador", Laptop, "Computador")}
        {botaoTela("celular", Smartphone, "Celular")}
        <button type="button" onClick={() => setGrande(true)} className="ml-auto flex h-8 items-center gap-1 rounded-full px-2.5 text-[12px] text-[#3D4247] hover:bg-[#F1F3F5]">
          <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" /> Grande
        </button>
      </div>
      <Quadro url={url} tela={tela} largura={largura} />
      <p className="mt-2 flex items-start gap-1.5 text-[11.5px] leading-snug text-[#6B7178]">
        <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>
          Se ficar em branco, o site bloqueia prévia em quadro (X-Frame-Options).{" "}
          <a href={url} target="_blank" rel="noreferrer noopener" className="font-semibold text-[#111] underline underline-offset-2">Abrir em nova aba</a>
        </span>
      </p>
      {grande ? (
        <div className="fixed inset-0 z-[80] flex flex-col bg-white" role="dialog" aria-label="Prévia do site em tamanho grande">
          <div className="flex items-center gap-2 border-b border-[#EEF0F2] px-4 py-2.5">
            {botaoTela("computador", Laptop, "Computador")}
            {botaoTela("celular", Smartphone, "Celular")}
            <span className="ml-2 truncate text-[12px] text-[#6B7178]">{url}</span>
            <a href={url} target="_blank" rel="noreferrer noopener" className="ml-auto inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[12px] font-semibold text-[#111] hover:bg-[#F1F3F5]">
              Nova aba <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
            <button type="button" onClick={() => setGrande(false)} className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-[#F1F3F5]" aria-label="Fechar prévia">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="flex-1 overflow-auto bg-[#F6F7F8] p-4">
            <Quadro url={url} tela={tela} largura={Math.min(window.innerWidth - 32, TELAS[tela].w)} />
          </div>
        </div>
      ) : null}
    </div>
  );
}
