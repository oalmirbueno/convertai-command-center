import { useEffect, useState, type ReactNode } from "react";
import { ExternalLink, Globe, Loader2, ShieldAlert } from "lucide-react";
import { useCaptura } from "../ganchos-de-captura";
import { caixaContida } from "../proporcao";
import { motivoDoBloqueio, PRAZO_DO_QUADRO_MS, useQuadroPermitido, mesmaOrigem } from "../quadro";

/**
 * Página ao vivo (INF-27): iframe de verdade no tamanho da tela (1280 px no computador, 390 px no
 * celular), reduzido para caber. Nítido em qualquer zoom (é a página, não uma foto), rola, navega e
 * deixa clicar nos links. Site que recusa quadro: aviso claro com "Abrir em nova aba", nunca tela vazia.
 */

export const VIEWPORTS = { computador: { w: 1280, h: 800 }, celular: { w: 390, h: 760 } } as const;
export type TelaAoVivo = keyof typeof VIEWPORTS;

export function AbrirEmNovaAba({ url, className, rotulo = "Abrir em nova aba" }: { url: string; className?: string; rotulo?: string }) {
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className={className ?? "inline-flex items-center gap-1 rounded-full bg-[#111] px-3.5 py-2 text-[13px] font-semibold text-white hover:bg-[#2B2F33]"}
      data-abrir-em-nova-aba=""
    >
      {rotulo} <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
    </a>
  );
}

export function AvisoDeBloqueio({ url, motivo, compacto, extra }: { url: string; motivo?: string; compacto?: boolean; extra?: ReactNode }) {
  const host = (() => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; } })();
  return (
    <div className={`absolute inset-0 flex flex-col items-center justify-center bg-white text-center ${compacto ? "gap-1.5 px-2 pb-8 pt-2" : "gap-2.5 p-5"}`} data-quadro-bloqueado={motivo || ""} role="note">
      {compacto ? null : <ShieldAlert className="h-6 w-6 text-[#3D4247]" aria-hidden="true" />}
      <p className={`${compacto ? "text-[12px]" : "text-[14px]"} font-semibold leading-snug text-[#111]`}>{host} não abre aqui dentro</p>
      {compacto ? null : <p className="max-w-[360px] text-[13px] leading-snug text-[#4A5057]">{motivoDoBloqueio(motivo)}</p>}
      <AbrirEmNovaAba url={url} className={compacto ? "inline-flex items-center gap-1 rounded-full bg-[#111] px-2.5 py-1 text-[12px] font-semibold text-white" : undefined} />
      {extra}
    </div>
  );
}

/** INF-35 R2: foto da captura quase lisa (página fora do ar, tela em branco/preta) não vale como prévia: o cartão mostra domínio + ícone. */
export function fotoQuaseLisa(img: HTMLImageElement): boolean {
  try {
    if (typeof navigator !== "undefined" && /jsdom/i.test(navigator.userAgent)) return false;
    const c = document.createElement("canvas"); c.width = 48; c.height = 30;
    const g = c.getContext("2d", { willReadFrequently: true });
    if (!g) return false;
    g.drawImage(img, 0, 0, 48, 30);
    const d = g.getImageData(0, 0, 48, 30).data;
    let r = 0, gr = 0, b = 0; const n = d.length / 4;
    for (let i = 0; i < d.length; i += 4) { r += d[i]; gr += d[i + 1]; b += d[i + 2]; }
    r /= n; gr /= n; b /= n;
    let longe = 0;
    for (let i = 0; i < d.length; i += 4) if (Math.max(Math.abs(d[i] - r), Math.abs(d[i + 1] - gr), Math.abs(d[i + 2] - b)) > 36) longe++;
    return longe / n < 0.03;
  } catch { return false; }
}

export function SemPrevia({ url }: { url: string }) {
  const host = (() => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; } })();
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-[#F7F8F9] px-3 text-center" data-sem-previa="">
      <Globe className="h-7 w-7 text-[#6B7178]" aria-hidden="true" />
      <p className="max-w-full truncate text-[14px] font-semibold text-[#111]">{host}</p>
      <p className="text-[12px] text-[#4A5057]">Página ligada · sem prévia</p>
    </div>
  );
}

const SANDBOX = "allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox";

/**
 * O quadro em si. `largura` e `altura` são o espaço na tela; a página roda no viewport de verdade e é
 * reduzida por escala. `interativo` falso põe uma película por cima (no canvas, para arrastar o cartão).
 */
export default function PaginaAoVivo({ url, largura, altura, tela = "computador", ativo = true, interativo = true, compacto, extraNoAviso, previaDoCartao = false }: { url: string; largura: number; altura: number; tela?: TelaAoVivo; ativo?: boolean; interativo?: boolean; compacto?: boolean; extraNoAviso?: ReactNode; previaDoCartao?: boolean }) {
  const v = VIEWPORTS[tela];
  const contida = caixaContida(v, { w: largura, h: altura });
  const escala = previaDoCartao ? contida.w / v.w : Math.max(0.05, Math.min(1, largura / v.w));
  const resposta = useQuadroPermitido(url, ativo);
  const [carregou, setCarregou] = useState(false);
  const [venceu, setVenceu] = useState(false);
  const [fotoFalhou, setFotoFalhou] = useState(false);
  const [fotoLisa, setFotoLisa] = useState(false);
  const [pedirFoto, setPedirFoto] = useState(false);
  // A foto (/api/lab/captura) só é pedida quando o quadro não vai abrir: em aceleriq.online o iframe abre e nada é baixado à toa.
  const captura = useCaptura(previaDoCartao && pedirFoto ? url : null, ativo && previaDoCartao && pedirFoto, "computador");
  useEffect(() => { setPedirFoto(false); }, [url]);
  useEffect(() => { setCarregou(false); setVenceu(false); setFotoFalhou(false); setFotoLisa(false); }, [url, tela]);
  // Sem resposta da borda: prazo + evento load.
  useEffect(() => {
    if (!ativo || carregou || (!previaDoCartao && resposta.estado !== "sem_saber")) return;
    const t = window.setTimeout(() => setVenceu(true), PRAZO_DO_QUADRO_MS);
    return () => window.clearTimeout(t);
  }, [resposta.estado, carregou, ativo, previaDoCartao, url]);
  const bloqueado = resposta.estado === "bloqueado" || ((previaDoCartao || resposta.estado === "sem_saber") && venceu && !carregou);
  const mostra = ativo && (resposta.estado === "permite" || resposta.estado === "sem_saber") && !bloqueado;
  const vivo = mostra && (resposta.estado === "permite" || carregou);
  const alternativa = previaDoCartao && !vivo;
  useEffect(() => { if (alternativa && bloqueado) setPedirFoto(true); }, [alternativa, bloqueado]);
  const falhou = pedirFoto && (captura.estado === "falhou" || fotoFalhou);
  const estadoPrevia = vivo ? "vivo" : falhou ? "aviso" : fotoLisa ? "sem-previa" : captura.src && captura.estado === "ok" ? "foto" : "carregando";
  return (
    <div data-previa-da-pagina={previaDoCartao ? estadoPrevia : undefined} data-proporcao={previaDoCartao ? "16:10" : undefined} className="relative h-full w-full overflow-hidden bg-white" style={{ width: largura, height: altura, background: previaDoCartao ? "#EEF0F2" : undefined }} data-pagina-ao-vivo={resposta.estado} data-carregou={carregou ? "" : undefined}>
      {mostra ? (
        <iframe
          key={`${url}|${tela}`}
          src={url}
          title={`Página ao vivo: ${url}`}
          className="absolute left-0 top-0 origin-top-left border-0 bg-white"
          style={{ width: v.w, height: previaDoCartao ? v.h : Math.ceil(altura / escala), left: previaDoCartao ? contida.x : 0, transform: `scale(${escala})`, pointerEvents: interativo ? "auto" : "none" }}
          {...(mesmaOrigem(url) ? {} : { sandbox: SANDBOX })}
          referrerPolicy="strict-origin-when-cross-origin"
          loading="lazy"
          onLoad={() => setCarregou(true)}
          data-iframe-ao-vivo=""
        />
      ) : null}
      {mostra && !carregou && !alternativa ? (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center gap-2 bg-[#F7F8F9] text-[12px] text-[#4A5057]"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Abrindo a página…</div>
      ) : null}
      {!previaDoCartao && resposta.estado === "verificando" && ativo ? (
        <div className="absolute inset-0 flex items-center justify-center gap-2 bg-[#F7F8F9] text-[12px] text-[#4A5057]" data-quadro-verificando=""><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Conferindo o site…</div>
      ) : null}
      {!previaDoCartao && bloqueado ? <AvisoDeBloqueio url={url} motivo={venceu ? "prazo" : resposta.motivo} compacto={compacto} extra={extraNoAviso} /> : null}
      {alternativa ? falhou ? <AvisoDeBloqueio url={url} motivo={venceu ? "prazo" : resposta.motivo} compacto extra={extraNoAviso} />
        : captura.src && captura.estado === "ok" && fotoLisa ? <SemPrevia url={url} />
        : captura.src && captura.estado === "ok" ? <img src={captura.src} alt="Prévia da página" draggable={false} className="absolute inset-0 h-full w-full object-contain" style={{ objectFit: "contain", objectPosition: "top center", background: "#EEF0F2" }} onLoad={(ev) => { if (fotoQuaseLisa(ev.currentTarget)) setFotoLisa(true); }} onError={() => setFotoFalhou(true)} />
        : <div className="absolute inset-0 flex items-center justify-center bg-[#F7F8F9]"><Loader2 className="h-4 w-4 animate-spin text-[#4A5057]" aria-label="Carregando prévia" /></div>
        : null}
    </div>
  );
}
