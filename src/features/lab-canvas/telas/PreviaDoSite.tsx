import { useEffect, useRef, useState } from "react";
import { enderecoDaCaptura } from "../capturas";
import { useCaptura } from "../ganchos-de-captura";
import { ExternalLink, Image as IconeImagem, Laptop, Loader2, Maximize2, Monitor, ShieldAlert, Smartphone, X } from "lucide-react";

/**
 * Prévia da página dentro do nó, de dois jeitos:
 * - Imagem: captura da página (serviço de captura público, só lê a página aberta
 *   ao público). Funciona com qualquer site, inclusive os que proíbem quadro.
 * - Ao vivo: iframe navegável no tamanho de verdade (1280 px no computador, 390 px
 *   no celular). Vira o padrão só para o que sabemos que deixa: páginas do próprio
 *   painel/Aceleriq e endereços de teste. O navegador não avisa quando o site recusa
 *   o quadro (X-Frame-Options / frame-ancestors), por isso "Imagem" fica a um toque
 *   e "Abrir em nova aba" fica sempre à vista.
 */

/** Aceita "aceleriq.com", "/proposta/abc", "https://…". Devolve a URL completa ou null. */
export function normalizarLink(entrada: string | undefined | null): string | null {
  if (!entrada) return null;
  const t = entrada.trim();
  if (!t || /\s/.test(t)) return null;
  try {
    let u: URL;
    if (t.startsWith("/") && !t.startsWith("//")) u = new URL(t, window.location.origin);
    else if (/^[a-z][a-z0-9+.-]*:/i.test(t)) u = new URL(t);
    else u = new URL(`https://${t.replace(/^\/\//, "")}`);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    const host = u.hostname;
    if (!host.includes(".") && host !== "localhost") return null;
    return u.toString();
  } catch {
    return null;
  }
}
export const linkValido = normalizarLink;

/** Páginas que sabemos que aceitam quadro: o próprio painel, domínios da Aceleriq no painel e endereços de teste. */
export function aceitaQuadro(url: string): boolean {
  try {
    const h = new URL(url).hostname;
    return h === window.location.hostname || h === "aceleriq.online" || h.endsWith(".aceleriq.online") || h.endsWith(".workers.dev") || h === "localhost" || h === "127.0.0.1" || h.endsWith(".localhost");
  } catch {
    return false;
  }
}

/** Endereço da foto: a rota do próprio painel, que tenta Cloudflare, microlink, thum.io e og:image. */
export function capturaDaPagina(url: string, tela: "computador" | "celular" = "computador"): string {
  return enderecoDaCaptura(url, tela);
}

export const TELAS = { computador: { w: 1280, h: 800 }, celular: { w: 390, h: 760 } } as const;
type Tela = keyof typeof TELAS;
type Modo = "imagem" | "vivo";

function AbrirEmNovaAba({ url, className }: { url: string; className?: string }) {
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className={className ?? "inline-flex items-center gap-1 rounded-full bg-[#111] px-3.5 py-2 text-[13px] font-semibold text-white hover:bg-[#2B2F33]"} data-abrir-em-nova-aba="">
      Abrir em nova aba <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
    </a>
  );
}

function Quadro({ url, tela, modo, largura }: { url: string; tela: Tela; modo: Modo; largura: number }) {
  const t = TELAS[tela];
  const escala = Math.max(0.1, Math.min(1, largura / t.w));
  const [estadoVivo, setEstadoVivo] = useState<"carregando" | "ok">("carregando");
  useEffect(() => setEstadoVivo("carregando"), [url, tela, modo]);
  const foto = useCaptura(modo === "imagem" ? url : null, true, tela);
  const estado = modo === "imagem" ? (foto.estado === "falhou" ? "erro" : foto.estado) : estadoVivo;
  const igual = aceitaQuadro(url) && (() => { try { return new URL(url).origin === window.location.origin; } catch { return false; } })();
  return (
    <div className="relative mx-auto overflow-hidden rounded-xl border border-[#E4E7EA] bg-[#F6F7F8]" style={{ width: t.w * escala, height: t.h * escala }} data-quadro-da-previa={modo} data-fonte-da-imagem={modo === "imagem" ? enderecoDaCaptura(url, tela) : undefined}>
      {modo === "vivo" ? (
        <iframe
          key={`${url}|${tela}`}
          src={url}
          title="Prévia ao vivo da página"
          className="origin-top-left border-0 bg-white"
          style={{ width: t.w, height: t.h, transform: `scale(${escala})` }}
          {...(igual ? {} : { sandbox: "allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox" })}
          referrerPolicy="strict-origin-when-cross-origin"
          onLoad={() => setEstadoVivo("ok")}
        />
      ) : (
        <>
          {foto.src ? <img src={foto.src} alt="Captura da página" className="h-full w-full object-cover object-top" data-captura-da-pagina="" /> : null}
          {estado === "carregando" ? (
            <div className="absolute inset-0 flex items-center justify-center gap-2 bg-[#F6F7F8] text-[13px] text-[#6B7178]"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Tirando a foto da página…</div>
          ) : null}
          {estado === "erro" ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-white p-4 text-center text-[13px] text-[#3D4247]" data-captura-falhou="">
              <ShieldAlert className="h-5 w-5 text-[#8A6100]" aria-hidden="true" />
              Não consegui tirar a foto desta página agora.
              <AbrirEmNovaAba url={url} />
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}

export default function PreviaDoSite({ url, minimo }: { url: string; minimo?: boolean }) {
  const [tela, setTela] = useState<Tela>("computador");
  const [modo, setModo] = useState<Modo>("imagem");
  const [grande, setGrande] = useState(false);
  const caixa = useRef<HTMLDivElement>(null);
  const [largura, setLargura] = useState(520);
  useEffect(() => { setModo("imagem"); }, [url]);
  useEffect(() => {
    const el = caixa.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setLargura(el.clientWidth));
    ro.observe(el);
    setLargura(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    if (!grande) return;
    const t = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); setGrande(false); } };
    window.addEventListener("keydown", t, true);
    return () => window.removeEventListener("keydown", t, true);
  }, [grande]);
  const pilula = (ativo: boolean, onClick: () => void, Icone: typeof Laptop, rotulo: string, extra?: string) => (
    <button type="button" onClick={onClick} aria-pressed={ativo} className={`flex h-8 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-medium ${ativo ? "bg-[#111] text-white" : "text-[#3D4247] hover:bg-[#F1F3F5]"}`} {...(extra ? { [extra]: "" } : {})}>
      <Icone className="h-3.5 w-3.5" aria-hidden="true" /> {rotulo}
    </button>
  );
  const barra = (
    <div className="mb-2.5 flex flex-wrap items-center gap-1">
      {pilula(modo === "imagem", () => setModo("imagem"), IconeImagem, "Imagem", "data-modo-imagem")}
      {pilula(modo === "vivo", () => setModo("vivo"), Monitor, "Ao vivo", "data-modo-vivo")}
      <span className="mx-1 h-4 w-px bg-[#E4E7EA]" aria-hidden="true" />
      {pilula(tela === "computador", () => setTela("computador"), Laptop, "Computador")}
      {pilula(tela === "celular", () => setTela("celular"), Smartphone, "Celular")}
      {minimo ? null : (
        <button type="button" onClick={() => setGrande(true)} className="ml-auto flex h-8 items-center gap-1.5 rounded-full px-3 text-[12.5px] text-[#3D4247] hover:bg-[#F1F3F5]" data-previa-grande="">
          <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" /> Tela grande
        </button>
      )}
    </div>
  );
  return (
    <div ref={caixa} data-previa-do-site="">
      {barra}
      <Quadro url={url} tela={tela} modo={modo} largura={tela === "celular" ? Math.min(largura, 260) : largura} />
      <p className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[12px] leading-snug text-[#6B7178]">
        <span className="flex items-start gap-1.5">
          <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {modo === "vivo" ? "Em branco? O site proíbe quadro (X-Frame-Options): use Imagem ou abra em nova aba." : "Foto da página. Use “Ao vivo” para navegar, se o site deixar."}
        </span>
        <AbrirEmNovaAba url={url} className="inline-flex items-center gap-1 font-semibold text-[#111] underline underline-offset-2" />
      </p>
      {grande ? (
        <div className="fixed inset-0 z-[90] flex flex-col bg-white" role="dialog" aria-modal="true" aria-label="Prévia em tela grande" data-previa-em-tela-grande="">
          <div className="flex flex-wrap items-center gap-2 border-b border-[#EEF0F2] px-4 py-2.5">
            {pilula(modo === "imagem", () => setModo("imagem"), IconeImagem, "Imagem")}
            {pilula(modo === "vivo", () => setModo("vivo"), Monitor, "Ao vivo")}
            {pilula(tela === "computador", () => setTela("computador"), Laptop, "Computador")}
            {pilula(tela === "celular", () => setTela("celular"), Smartphone, "Celular")}
            <span className="ml-2 min-w-0 flex-1 truncate text-[12px] text-[#6B7178]">{url}</span>
            <AbrirEmNovaAba url={url} />
            <button type="button" onClick={() => setGrande(false)} className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-[#F1F3F5]" aria-label="Fechar tela grande">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-auto bg-[#F6F7F8] p-4">
            <Quadro url={url} tela={tela} modo={modo} largura={Math.min(window.innerWidth - 32, TELAS[tela].w)} />
          </div>
        </div>
      ) : null}
    </div>
  );
}
