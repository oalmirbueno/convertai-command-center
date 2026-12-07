import { FolderOpen, Globe } from "lucide-react";
import { ETAPAS } from "../catalogo";
import { tamanhoDa } from "../layout";
import type { EtapaDoMapa } from "../tipos";

/**
 * Cartão grande e legível de uma etapa, em três formas:
 * - página: miniatura de navegador com etiqueta de preço e legenda (referência do tripwire);
 * - canal: ícone redondo (referência do brand awareness);
 * - bloco: quadrado pastel com o ícone da ferramenta (referência do Make).
 */

const ONIX = "#111111";

function EtiquetaDePreco({ e }: { e: EtapaDoMapa }) {
  if (!e.preco) return null;
  return (
    <span className="absolute -right-2 -top-3 z-10 flex items-center gap-1 rounded-full px-2.5 py-1 text-[12px] font-semibold shadow-sm" style={{ background: "#C4FF41", color: ONIX }} data-preco="">
      {e.preco}
      {e.exemplo ? <span className="rounded-full bg-white/70 px-1.5 text-[9.5px] font-medium uppercase tracking-wide">exemplo</span> : null}
    </span>
  );
}

function Rodape({ e, temFilho }: { e: EtapaDoMapa; temFilho: boolean }) {
  const m = e.metricas && e.metricas[0];
  return (
    <div className="mt-1.5 flex items-center justify-between gap-1 text-[11px] leading-none text-[#5B6168]">
      <span className="truncate" title={m ? `${m.rotulo}: ${m.valor ?? "sem dado"} (${m.fonte})` : undefined}>
        {m ? (
          <>
            {m.rotulo}: <b className={m.valor ? "text-[#111]" : "font-normal italic text-[#8A9097]"}>{m.valor ?? "sem dado"}</b>
          </>
        ) : null}
      </span>
      {temFilho ? (
        <span className="flex shrink-0 items-center gap-0.5 rounded-full bg-[#F1F3F5] px-1.5 py-0.5 text-[10px] text-[#2B2F33]">
          <FolderOpen className="h-3 w-3" aria-hidden="true" /> abrir
        </span>
      ) : null}
    </div>
  );
}

/** Miniatura desenhada da página (sem print do site ainda): faixa, título, linhas e botão lima. */
function MiniaturaDaPagina({ e }: { e: EtapaDoMapa }) {
  const def = ETAPAS[e.tipo];
  const Icone = def.icone;
  if (e.imagem) return <img src={e.imagem} alt="" className="h-full w-full object-cover" loading="lazy" referrerPolicy="no-referrer" />;
  return (
    <div className="relative h-full w-full p-2.5" style={{ background: def.fundo }}>
      <div className="mb-1.5 h-2 w-14 rounded-full" style={{ background: def.cor, opacity: 0.55 }} />
      <div className="mb-1 h-1.5 w-[80%] rounded-full bg-white/90" />
      <div className="mb-2 h-1.5 w-[60%] rounded-full bg-white/90" />
      <div className="flex gap-1.5">
        <div className="h-9 flex-1 rounded-md bg-white/80" />
        <div className="h-9 flex-1 rounded-md bg-white/80" />
      </div>
      <div className="mt-2 h-3 w-16 rounded-full" style={{ background: "#C4FF41" }} />
      <Icone className="absolute bottom-2 right-2 h-5 w-5" style={{ color: def.cor }} aria-hidden="true" />
    </div>
  );
}

export default function CartaoDaEtapa({ e, selecionada, temFilho }: { e: EtapaDoMapa; selecionada: boolean; temFilho: boolean }) {
  const def = ETAPAS[e.tipo];
  const Icone = def.icone;
  const t = tamanhoDa(e);
  const anel = selecionada ? "0 0 0 3px #C4FF41, 0 10px 30px -12px rgba(17,17,17,.35)" : "0 1px 2px rgba(17,17,17,.06), 0 8px 24px -14px rgba(17,17,17,.22)";

  if (def.forma === "canal") {
    return (
      <div className="flex flex-col items-center text-center" style={{ width: t.w, height: t.h }} data-forma="canal">
        <div className="relative flex h-[88px] w-[88px] items-center justify-center rounded-full border border-white" style={{ background: def.fundo, boxShadow: anel }}>
          <Icone className="h-10 w-10" style={{ color: def.cor }} aria-hidden="true" />
          {e.estado ? <span className="absolute -bottom-1 rounded-full bg-[#111] px-2 py-0.5 text-[9.5px] font-semibold uppercase text-[#C4FF41]">{e.estado}</span> : null}
        </div>
        <p className="mt-2 max-w-full truncate text-[15px] font-semibold text-[#111]">{e.titulo}</p>
        <p className="max-w-full truncate text-[11.5px] text-[#6B7178]">{temFilho ? "Abrir campanhas" : e.legenda || e.canal || def.rotulo}</p>
      </div>
    );
  }

  if (def.forma === "pagina") {
    return (
      <div className="relative" style={{ width: t.w, height: t.h }} data-forma="pagina">
        <EtiquetaDePreco e={e} />
        <div className="overflow-hidden rounded-[18px] border border-[#E4E7EA] bg-white" style={{ boxShadow: anel }}>
          <div className="flex items-center gap-1 border-b border-[#EEF0F2] bg-[#FAFAFB] px-2 py-1.5">
            <span className="h-1.5 w-1.5 rounded-full bg-[#FF6B57]" />
            <span className="h-1.5 w-1.5 rounded-full bg-[#FFC53D]" />
            <span className="h-1.5 w-1.5 rounded-full bg-[#7ED957]" />
            <span className="ml-1.5 flex min-w-0 flex-1 items-center gap-1 truncate rounded-full bg-[#EEF0F2] px-1.5 py-0.5 text-[9px] text-[#6B7178]">
              <Globe className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{e.url ? e.url.replace(/^https?:\/\//, "") : "sem link ainda"}</span>
            </span>
          </div>
          <div className="h-[84px]">
            <MiniaturaDaPagina e={e} />
          </div>
        </div>
        <p className="mt-2 truncate text-[15px] font-semibold leading-tight text-[#111]">{e.titulo}</p>
        <p className="truncate text-[11.5px] text-[#6B7178]">{e.legenda || def.rotulo}</p>
        <Rodape e={e} temFilho={temFilho} />
      </div>
    );
  }

  return (
    <div className="relative" style={{ width: t.w, height: t.h }} data-forma="bloco">
      <EtiquetaDePreco e={e} />
      <div className="flex h-full flex-col rounded-[22px] border border-white p-3" style={{ background: def.fundo, boxShadow: anel }}>
        <div className="flex items-center gap-2">
          {e.imagem ? (
            <img src={e.imagem} alt="" className="h-10 w-10 shrink-0 rounded-xl object-cover" loading="lazy" referrerPolicy="no-referrer" />
          ) : (
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white shadow-sm">
              <Icone className="h-5 w-5" style={{ color: def.cor }} aria-hidden="true" />
            </span>
          )}
          <div className="min-w-0">
            <p className="truncate text-[15px] font-semibold leading-tight text-[#111]">{e.titulo}</p>
            <p className="truncate text-[11px]" style={{ color: def.cor }}>{e.ferramenta || def.rotulo}</p>
          </div>
        </div>
        <p className="mt-2 line-clamp-2 text-[11.5px] leading-snug text-[#3D4247]">{e.legenda || "\u00a0"}</p>
        <div className="mt-auto">
          {e.estado ? <span className="mb-1 inline-block rounded-full bg-[#111] px-2 py-0.5 text-[9.5px] font-semibold uppercase text-[#C4FF41]">{e.estado}</span> : null}
          <Rodape e={e} temFilho={temFilho} />
        </div>
      </div>
    </div>
  );
}
