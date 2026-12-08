import { useRef } from "react";
import { ChevronRight, ImagePlus, Plus } from "lucide-react";
import { ETAPAS, visualDa } from "../catalogo";
import { tamanhoDa } from "../layout";
import { miniaturaDa, useDadosDasMiniaturas } from "../miniaturas";
import { useCaptura, usePertoDaTela } from "../ganchos-de-captura";
import ImagemNitida from "./ImagemNitida";
import { metricaAoVivo, useNumerosAoVivo } from "../ao-vivo";
import type { EtapaDoMapa } from "../tipos";

/**
 * Cartão de uma etapa (INF-24 v3): maior e com miniatura REAL sempre à vista.
 * - página: foto da página em cima (link da etapa ou site sugerido do dono) + nome e legenda;
 * - canal (Anúncios, Orgânico...): círculo com a miniatura do criativo e o nome embaixo;
 * - WhatsApp: mini conversa;
 * - bloco: ícone, nome e legenda.
 * Sem nada para mostrar: espaço limpo com "Adicionar página" / "Escolher criativo".
 */

const VERDE = "#00A500";

function Preco({ e }: { e: EtapaDoMapa }) {
  if (!e.preco) return null;
  return (
    <span className="absolute -top-3.5 right-3 z-10 flex items-center gap-1 whitespace-nowrap rounded-full border border-[#CFEFCF] bg-[#F1FBF1] px-2.5 py-0.5 text-[13px] font-semibold text-[#007A00]" data-preco="" title={e.exemplo ? "Valor de exemplo do modelo" : undefined}>
      {e.preco}
      {e.exemplo ? <span className="text-[11px] font-medium text-[#5A9A5A]">ex.</span> : null}
    </span>
  );
}

function FotoDaPagina({ url, sugerida }: { url: string; sugerida: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const perto = usePertoDaTela(ref);
  const { src, estado } = useCaptura(url, perto);
  const host = (() => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; } })();
  return (
    <div ref={ref} className="relative h-full w-full bg-[#F3F5F6]" data-miniatura="pagina" data-miniatura-estado={estado}>
      {src ? <img src={src} alt={`Foto de ${host}`} className="h-full w-full object-cover object-top" draggable={false} /> : null}
      {estado === "carregando" ? <div className="absolute inset-0 animate-pulse bg-gradient-to-br from-[#F3F5F6] to-[#E7EAEE]" aria-hidden="true" /> : null}
      {estado === "falhou" ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 text-[13px] text-[#6B7178]">
          <ImagePlus className="h-6 w-6" aria-hidden="true" />
          Sem foto da página
        </div>
      ) : null}
      <span className="absolute bottom-2 left-2 max-w-[80%] truncate rounded-full bg-white/95 px-2 py-0.5 text-[12px] font-medium text-[#2B2F33] shadow-sm" title={sugerida ? "Site sugerido do dono (escolha o link na etapa)" : url} data-sugerido={sugerida ? "" : undefined}>
        {/* Leva C: menos texto no cartão; o "sugerido" vira traço claro e o título explica. */}
        {host}
      </span>
    </div>
  );
}

function Vazia({ acao, cor, fundo, Icone }: { acao: string | null; cor: string; fundo: string; Icone: typeof Plus }) {
  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-1.5" style={{ background: fundo }} data-miniatura="vazia">
      <Icone className="h-7 w-7" style={{ color: cor, opacity: 0.8 }} aria-hidden="true" />
      {acao ? (
        <span className="inline-flex items-center gap-1 rounded-full border border-dashed border-[#B8BFC6] bg-white/80 px-2.5 py-0.5 text-[12.5px] font-medium text-[#3D4247]">
          <Plus className="h-3.5 w-3.5" aria-hidden="true" /> {acao}
        </span>
      ) : null}
    </div>
  );
}

function MiniConversa({ destino, texto }: { destino: string | null; texto: string | null }) {
  return (
    <div className="flex h-full w-full flex-col gap-1.5 bg-[#ECE5DD] p-2.5" data-miniatura="whatsapp">
      <p className="truncate text-[12px] font-semibold text-[#3D4247]">{destino || "WhatsApp"}</p>
      <div className="max-w-[85%] rounded-xl rounded-tl-sm bg-white px-2.5 py-1.5 text-[12.5px] leading-snug text-[#2B2F33] shadow-sm">
        <span className="line-clamp-2">{texto || "Oi! Vi que você não finalizou a compra. Posso ajudar?"}</span>
      </div>
      <div className="ml-auto max-w-[70%] rounded-xl rounded-tr-sm bg-[#D9FDD3] px-2.5 py-1 text-[12px] text-[#2B2F33] shadow-sm">Quero sim</div>
    </div>
  );
}

/** Só o número vivo (círculos de canal e o bloco de WhatsApp). */
function SinalVivo({ e, curto }: { e: EtapaDoMapa; curto?: boolean }) {
  const m = metricaAoVivo(e, useNumerosAoVivo());
  if (!m || (m.fonte !== "conectar" && !m.valor)) return null;
  if (m.fonte === "conectar") return <span className="rounded-full border border-dashed border-[#B9BFC6] bg-white px-1.5 text-[11.5px] text-[#4A5057]" title={`${m.rotulo}: sem fonte no painel ainda`} data-conectar="">conectar</span>;
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-white/90 px-1.5 text-[12px] text-[#4A5057]" title={`${m.rotulo} · fonte: ${m.fonte}`} data-numero-vivo="">
      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#00A500]" aria-hidden="true" />{curto ? null : `${m.rotulo}: `}<b className={m.valor ? "text-[#111]" : "font-normal italic text-[#8A9097]"}>{m.valor ?? "sem dado"}</b>
    </span>
  );
}

function Sinais({ e, temFilho }: { e: EtapaDoMapa; temFilho: boolean }) {
  const vivo = metricaAoVivo(e, useNumerosAoVivo());
  const m0 = vivo || (e.metricas && e.metricas.find((x) => x.valor));
  // Leva C: número vivo sem dado não ocupa o cartão (o "sem dado" fica na janela da etapa).
  const m = m0 && (m0.fonte === "conectar" || m0.valor) ? m0 : null;
  return (
    <>
      {m && m.fonte === "conectar" ? <span className="rounded-full border border-dashed border-[#B9BFC6] px-1.5 text-[11.5px] text-[#4A5057]" title={`${m.rotulo}: sem fonte no painel ainda`} data-conectar="">conectar</span>
        : m ? <span className="flex min-w-0 items-center gap-1 truncate text-[13px] text-[#4A5057]" title={`fonte: ${m.fonte}`} data-numero-vivo={vivo ? "" : undefined}>{vivo ? <span className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-[#00A500]" aria-hidden="true" /> : null}{m.rotulo}: <b className={m.valor ? "text-[#111]" : "font-normal italic text-[#8A9097]"}>{m.valor ?? "sem dado"}</b></span> : null}
      {e.estado ? <span className="inline-flex items-center gap-1 text-[12.5px] font-medium text-[#007A00]"><span className="h-2 w-2 rounded-full bg-[#00A500]" />{e.estado}</span> : null}
      {e.copy ? <span className="rounded-full bg-[#EDE7FF] px-1.5 text-[11px] font-semibold text-[#5B3CC4]" title="Este nó tem copy aplicada">copy</span> : null}
      {temFilho ? <ChevronRight className="ml-auto h-4 w-4 shrink-0 text-[#9AA0A6]" aria-label="abre um canvas interno" /> : null}
    </>
  );
}

export default function CartaoDaEtapa({ e: etapa, selecionada, temFilho, semPreco }: { e: EtapaDoMapa; selecionada: boolean; temFilho: boolean; semPreco?: boolean }) {
  const e = semPreco ? { ...etapa, preco: null } : etapa;
  const v = visualDa(e);
  const def = { ...ETAPAS[e.tipo], cor: v.cor, fundo: v.fundo };
  const Icone = v.icone;
  const t = tamanhoDa(e);
  const dados = useDadosDasMiniaturas();
  const mini = miniaturaDa(e, dados);
  const anel = selecionada ? `0 0 0 3px ${VERDE}, 0 14px 30px -14px rgba(17,17,17,.35)` : "0 1px 2px rgba(17,17,17,.06), 0 12px 26px -16px rgba(17,17,17,.24)";

  const areaDaMiniatura = (altura?: string) => {
    if (mini.tipo === "pagina") return <FotoDaPagina url={mini.url} sugerida={mini.sugerida} />;
    if (mini.tipo === "criativo") return <ImagemNitida src={mini.imagem} lado={t.w} fundo={def.fundo} dados={{ "data-miniatura": "criativo" }} />;
    if (mini.tipo === "whatsapp") return <MiniConversa destino={mini.destino} texto={mini.texto} />;
    void altura;
    return <Vazia acao={mini.acao} cor={def.cor} fundo={def.fundo} Icone={Icone} />;
  };

  if (e.tipo === "nota") {
    const ehTexto = e.variante === "texto";
    return (
      <div className="relative" style={{ width: t.w, height: t.h }} data-forma="nota" data-variante={ehTexto ? "texto" : "nota"}>
        <div
          className={`h-full w-full overflow-hidden rounded-[14px] px-3.5 py-3 ${ehTexto ? "border border-dashed border-transparent hover:border-[#C9CED4]" : "border border-[#F0E3A6]"}`}
          style={{ background: ehTexto ? "transparent" : e.cor ? v.fundo : "#FFF7CC", boxShadow: ehTexto ? (selecionada ? `0 0 0 2px ${VERDE}` : undefined) : anel }}
        >
          <p className={`whitespace-pre-wrap break-words leading-snug text-[#2B2F33] ${ehTexto ? "text-[18px] font-semibold" : "text-[14px]"}`}>{e.texto || e.titulo}</p>
        </div>
      </div>
    );
  }

  if (def.forma === "canal") {
    const temImagem = mini.tipo === "criativo";
    return (
      <div className="relative" style={{ width: t.w, height: t.h }} data-forma="canal">
        <div className="flex h-full w-full items-center justify-center overflow-hidden rounded-full border-[3px] border-white" style={{ background: def.fundo, boxShadow: anel }}>
          {temImagem ? <ImagemNitida src={(mini as { imagem: string }).imagem} lado={t.w} fundo={def.fundo} redonda dados={{ "data-miniatura": "criativo" }} /> : <Icone className="h-11 w-11" style={{ color: def.cor }} aria-hidden="true" />}
        </div>
        {temImagem ? (
          <span className="absolute -bottom-1 -right-1 flex h-9 w-9 items-center justify-center rounded-full border-2 border-white shadow-sm" style={{ background: def.fundo }}>
            <Icone className="h-[18px] w-[18px]" style={{ color: def.cor }} aria-hidden="true" />
          </span>
        ) : null}
        <div className="absolute left-1/2 top-full mt-2.5 w-[200px] -translate-x-1/2 text-center">
          <p className="truncate text-[16px] font-semibold leading-tight text-[#111]">{e.titulo}</p>
          {temFilho ? <p className="mt-0.5 flex items-center justify-center gap-0.5 text-[13px] text-[#6B7178]">abrir <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" /></p> : e.legenda ? <p className="truncate text-[13px] text-[#6B7178]">{e.legenda}</p> : null}
          <div className="mt-0.5 flex justify-center"><SinalVivo e={e} /></div>
        </div>
      </div>
    );
  }

  if (def.forma === "pagina") {
    return (
      <div className="relative" style={{ width: t.w, height: t.h }} data-forma="pagina">
        <Preco e={e} />
        <div className="flex h-full flex-col overflow-hidden rounded-[20px] border border-[#E7EAEE] bg-white" style={{ boxShadow: anel }}>
          <div className="shrink-0 overflow-hidden border-b border-[#EEF0F2]" style={{ height: Math.round(t.h * 0.57) }}>{areaDaMiniatura()}</div>
          <div className="flex min-h-0 flex-1 flex-col justify-center px-4 py-2">
            <p className="truncate text-[17px] font-semibold leading-tight text-[#111]">{e.titulo}</p>
            <p className="truncate text-[14px] text-[#6B7178]">{e.legenda || def.rotulo}</p>
            <div className="mt-0.5 flex min-h-[14px] items-center gap-2"><Sinais e={e} temFilho={temFilho} /></div>
          </div>
        </div>
      </div>
    );
  }

  // Bloco com miniatura (WhatsApp): faixa de conversa em cima, nome embaixo.
  if (mini.tipo === "whatsapp") {
    return (
      <div className="relative" style={{ width: t.w, height: t.h }} data-forma="bloco">
        <div className="flex h-full flex-col overflow-hidden rounded-[20px] border border-[#E7EAEE] bg-white" style={{ boxShadow: anel }}>
          <div className="min-h-0 flex-1 overflow-hidden">{areaDaMiniatura()}</div>
          <div className="flex items-center gap-2 px-3 py-1.5">
            <Icone className="h-4 w-4 shrink-0" style={{ color: def.cor }} aria-hidden="true" />
            <p className="min-w-0 flex-1 truncate text-[14px] font-semibold leading-tight text-[#111]">{e.titulo}</p>
            <SinalVivo e={e} curto />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative" style={{ width: t.w, height: t.h }} data-forma="bloco">
      <Preco e={e} />
      <div className="flex h-full items-center gap-3.5 rounded-[20px] border border-[#E7EAEE] bg-white px-4" style={{ boxShadow: anel }}>
        {e.imagem ? (
          <span className="h-14 w-14 shrink-0 overflow-hidden rounded-2xl"><ImagemNitida src={e.imagem} lado={56} fundo={def.fundo} /></span>
        ) : (
          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl" style={{ background: def.fundo }}>
            <Icone className="h-7 w-7" style={{ color: def.cor }} aria-hidden="true" />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-[17px] font-semibold leading-tight text-[#111]">{e.titulo}</p>
          <p className="truncate text-[14px] text-[#6B7178]">{e.legenda || e.ferramenta || def.rotulo}</p>
          <div className="mt-0.5 flex min-h-[14px] items-center gap-2"><Sinais e={e} temFilho={temFilho} /></div>
        </div>
      </div>
    </div>
  );
}
