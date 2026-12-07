import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { ETAPAS } from "../catalogo";
import { tamanhoDa } from "../layout";
import type { EtapaDoMapa } from "../tipos";
import { capturaDaPagina, normalizarLink } from "./PreviaDoSite";

/**
 * Cartão de uma etapa, enxuto de propósito: um ícone, o nome, uma linha de legenda
 * e, só quando existe, o preço. Número do fluxo só aparece quando há dado de verdade
 * (o "sem dado" fica dentro da janela da etapa). Três formas:
 * - página: miniatura (foto da página quando há link) + nome;
 * - canal: círculo com o ícone e o nome embaixo;
 * - bloco: cartão baixo com ícone, nome e legenda.
 */

const VERDE = "#00A500";

function Preco({ e }: { e: EtapaDoMapa }) {
  if (!e.preco) return null;
  return (
    <span className="absolute -top-3 right-3 z-10 flex items-center gap-1 whitespace-nowrap rounded-full border border-[#CFEFCF] bg-[#F1FBF1] px-2.5 py-0.5 text-[12px] font-semibold text-[#007A00]" data-preco="" title={e.exemplo ? "Valor de exemplo do modelo" : undefined}>
      {e.preco}
      {e.exemplo ? <span className="text-[10px] font-medium text-[#5A9A5A]">ex.</span> : null}
    </span>
  );
}

function Miniatura({ e }: { e: EtapaDoMapa }) {
  const def = ETAPAS[e.tipo];
  const Icone = def.icone;
  const link = normalizarLink(e.url);
  const [falhou, setFalhou] = useState(false);
  const foto = e.imagem || (link && !falhou ? capturaDaPagina(link) : null);
  if (foto) return <img src={foto} alt="" className="h-full w-full object-cover object-top" loading="lazy" draggable={false} referrerPolicy="no-referrer" onError={() => (e.imagem ? undefined : setFalhou(true))} />;
  return (
    <div className="relative h-full w-full p-3" style={{ background: def.fundo }}>
      <div className="mb-2 h-1.5 w-16 rounded-full bg-white/80" />
      <div className="mb-1 h-1.5 w-[78%] rounded-full bg-white/90" />
      <div className="mb-3 h-1.5 w-[54%] rounded-full bg-white/90" />
      <div className="h-7 w-[46%] rounded-md bg-white/85" />
      <Icone className="absolute bottom-2.5 right-3 h-6 w-6" style={{ color: def.cor }} aria-hidden="true" />
    </div>
  );
}

function Sinais({ e, temFilho }: { e: EtapaDoMapa; temFilho: boolean }) {
  const m = e.metricas && e.metricas.find((x) => x.valor);
  return (
    <>
      {m ? <span className="truncate text-[11.5px] text-[#5B6168]">{m.rotulo}: <b className="text-[#111]">{m.valor}</b></span> : null}
      {e.estado ? <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#007A00]"><span className="h-1.5 w-1.5 rounded-full bg-[#00A500]" />{e.estado}</span> : null}
      {temFilho ? <ChevronRight className="ml-auto h-4 w-4 shrink-0 text-[#9AA0A6]" aria-label="abre um canvas interno" /> : null}
    </>
  );
}

export default function CartaoDaEtapa({ e: etapa, selecionada, temFilho, semPreco }: { e: EtapaDoMapa; selecionada: boolean; temFilho: boolean; semPreco?: boolean }) {
  const e = semPreco ? { ...etapa, preco: null } : etapa;
  const def = ETAPAS[e.tipo];
  const Icone = def.icone;
  const t = tamanhoDa(e);
  const anel = selecionada ? `0 0 0 2px ${VERDE}, 0 12px 28px -14px rgba(17,17,17,.35)` : "0 1px 2px rgba(17,17,17,.06), 0 10px 24px -16px rgba(17,17,17,.22)";

  if (def.forma === "canal") {
    return (
      <div className="relative" style={{ width: t.w, height: t.h }} data-forma="canal">
        <div className="flex h-full w-full items-center justify-center rounded-full border border-white" style={{ background: def.fundo, boxShadow: anel }}>
          {e.imagem ? <img src={e.imagem} alt="" className="h-full w-full rounded-full object-cover" draggable={false} /> : <Icone className="h-9 w-9" style={{ color: def.cor }} aria-hidden="true" />}
        </div>
        <div className="absolute left-1/2 top-full mt-2 w-[168px] -translate-x-1/2 text-center">
          <p className="truncate text-[14px] font-semibold leading-tight text-[#111]">{e.titulo}</p>
          {temFilho ? <p className="mt-0.5 flex items-center justify-center gap-0.5 text-[11.5px] text-[#6B7178]">abrir <ChevronRight className="h-3 w-3" aria-hidden="true" /></p> : e.legenda ? <p className="truncate text-[11.5px] text-[#6B7178]">{e.legenda}</p> : null}
        </div>
      </div>
    );
  }

  if (def.forma === "pagina") {
    return (
      <div className="relative" style={{ width: t.w, height: t.h }} data-forma="pagina">
        <Preco e={e} />
        <div className="flex h-full flex-col overflow-hidden rounded-[18px] border border-[#E7EAEE] bg-white" style={{ boxShadow: anel }}>
          <div className="h-[96px] shrink-0 overflow-hidden border-b border-[#EEF0F2]"><Miniatura e={e} /></div>
          <div className="flex min-h-0 flex-1 flex-col justify-center px-3.5 py-2">
            <p className="truncate text-[15px] font-semibold leading-tight text-[#111]">{e.titulo}</p>
            <p className="truncate text-[12px] text-[#6B7178]">{e.legenda || def.rotulo}</p>
            <div className="mt-1 flex min-h-[16px] items-center gap-2"><Sinais e={e} temFilho={temFilho} /></div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative" style={{ width: t.w, height: t.h }} data-forma="bloco">
      <Preco e={e} />
      <div className="flex h-full items-center gap-3 rounded-[18px] border border-[#E7EAEE] bg-white px-3.5" style={{ boxShadow: anel }}>
        {e.imagem ? (
          <img src={e.imagem} alt="" className="h-12 w-12 shrink-0 rounded-xl object-cover" loading="lazy" draggable={false} referrerPolicy="no-referrer" />
        ) : (
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl" style={{ background: def.fundo }}>
            <Icone className="h-6 w-6" style={{ color: def.cor }} aria-hidden="true" />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-semibold leading-tight text-[#111]">{e.titulo}</p>
          <p className="truncate text-[12px] text-[#6B7178]">{e.legenda || e.ferramenta || def.rotulo}</p>
          <div className="mt-0.5 flex min-h-[14px] items-center gap-2"><Sinais e={e} temFilho={temFilho} /></div>
        </div>
      </div>
    </div>
  );
}
