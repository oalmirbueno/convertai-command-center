import { useEffect, useState, type ReactNode } from "react";
import { ExternalLink, Loader2, ShieldAlert } from "lucide-react";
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

export function AvisoDeBloqueio({ url, motivo, compacto, extra, escuro }: { url: string; motivo?: string; compacto?: boolean; extra?: ReactNode; escuro?: boolean }) {
  const host = (() => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; } })();
  return (
    <div className={`absolute inset-0 z-[2] flex flex-col items-center justify-center text-center ${escuro ? "bg-[#1F2226]" : "bg-white"} ${compacto ? "gap-1.5 px-2 pb-8 pt-2" : "gap-2.5 p-5"}`} data-quadro-bloqueado={motivo || ""} role="note">
      {compacto ? null : <ShieldAlert className="h-6 w-6 text-[#3D4247]" aria-hidden="true" />}
      <p className={`${compacto ? "text-[12px]" : "text-[14px]"} font-semibold leading-snug ${escuro ? "text-[#C9CED4]" : "text-[#111]"}`}>{host} não abre aqui dentro</p>
      {compacto ? null : <p className={`max-w-[360px] text-[13px] leading-snug ${escuro ? "text-[#B7BDC4]" : "text-[#4A5057]"}`}>{motivoDoBloqueio(motivo)}</p>}
      <AbrirEmNovaAba url={url} className={compacto ? `inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[12px] font-semibold ${escuro ? "border border-white/[0.12] bg-[#2A2E34] text-[#E8EAED]" : "bg-[#111] text-white"}` : undefined} />
      {extra}
    </div>
  );
}

const SANDBOX = "allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox";

/**
 * O quadro em si. `largura` e `altura` são o espaço na tela; a página roda no viewport de verdade e é
 * reduzida por escala. `interativo` falso põe uma película por cima (no canvas, para arrastar o cartão).
 */
export default function PaginaAoVivo({ url, largura, altura, tela = "computador", ativo = true, interativo = true, compacto, extraNoAviso, escuro }: { url: string; largura: number; altura: number; tela?: TelaAoVivo; ativo?: boolean; interativo?: boolean; compacto?: boolean; extraNoAviso?: ReactNode; escuro?: boolean }) {
  const v = VIEWPORTS[tela];
  const escala = Math.max(0.05, Math.min(1, largura / v.w));
  const resposta = useQuadroPermitido(url, ativo);
  const [carregou, setCarregou] = useState(false);
  const [venceu, setVenceu] = useState(false);
  useEffect(() => { setCarregou(false); setVenceu(false); }, [url, tela]);
  // Sem resposta da borda: prazo + evento load.
  useEffect(() => {
    if (resposta.estado !== "sem_saber" || carregou) return;
    const t = window.setTimeout(() => setVenceu(true), PRAZO_DO_QUADRO_MS);
    return () => window.clearTimeout(t);
  }, [resposta.estado, carregou]);
  const bloqueado = resposta.estado === "bloqueado" || (resposta.estado === "sem_saber" && venceu && !carregou);
  const mostra = ativo && (resposta.estado === "permite" || resposta.estado === "sem_saber") && !bloqueado;
  return (
    <div className="relative h-full w-full overflow-hidden bg-white" style={{ width: largura, height: altura }} data-pagina-ao-vivo={resposta.estado} data-carregou={carregou ? "" : undefined}>
      {mostra ? (
        <iframe
          key={`${url}|${tela}`}
          src={url}
          title={`Página ao vivo: ${url}`}
          className="absolute left-0 top-0 origin-top-left border-0 bg-white"
          style={{ width: v.w, height: Math.ceil(altura / escala), transform: `scale(${escala})`, pointerEvents: interativo ? "auto" : "none" }}
          {...(mesmaOrigem(url) ? {} : { sandbox: SANDBOX })}
          referrerPolicy="strict-origin-when-cross-origin"
          loading="lazy"
          onLoad={() => setCarregou(true)}
          data-iframe-ao-vivo=""
        />
      ) : null}
      {mostra && !carregou ? (
        <div className={`pointer-events-none absolute inset-0 z-[2] flex items-center justify-center gap-2 ${escuro ? "bg-[#1F2226] text-[#B7BDC4]" : "bg-[#F7F8F9] text-[#4A5057]"} text-[12px]`}><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Abrindo a página…</div>
      ) : null}
      {resposta.estado === "verificando" && ativo ? (
        <div className={`absolute inset-0 z-[2] flex items-center justify-center gap-2 ${escuro ? "bg-[#1F2226] text-[#B7BDC4]" : "bg-[#F7F8F9] text-[#4A5057]"}`} data-quadro-verificando=""><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Conferindo o site…</div>
      ) : null}
      {bloqueado ? <AvisoDeBloqueio url={url} motivo={venceu ? "prazo" : resposta.motivo} compacto={compacto} extra={extraNoAviso} escuro={escuro} /> : null}
    </div>
  );
}
