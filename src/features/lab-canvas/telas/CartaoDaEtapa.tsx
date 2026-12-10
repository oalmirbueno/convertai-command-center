import { useEffect, useRef, useState } from "react";
import { ChevronRight, MousePointerClick, Plus } from "lucide-react";
import { ETAPAS, visualDa } from "../catalogo";
import { tamanhoDa } from "../layout";
import { miniaturaDa, useDadosDasMiniaturas } from "../miniaturas";
import { usePertoDaTela } from "../ganchos-de-captura";
import PaginaAoVivo from "./PaginaAoVivo";
import { lerNota, linhaLegivel, SECAO, secaoDaNota } from "../notas";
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

export const temMaisAbaixo = (scrollTop: number, clientHeight: number, scrollHeight: number) => scrollHeight - clientHeight - Math.max(0, scrollTop) > 1;

const VERDE = "#00A500";

function Preco({ e }: { e: EtapaDoMapa }) {
  if (!e.preco) return null;
  return (
    <span className="absolute -top-3.5 right-3 z-10 flex items-center gap-1 whitespace-nowrap rounded-full border border-white/[0.08] bg-[#23262B] px-2.5 py-0.5 text-[11px] font-medium text-[#B7BDC4]" data-preco="" title={e.exemplo ? "Valor de exemplo do modelo" : undefined}>
      {e.preco}
      {e.exemplo ? <span className="text-[11px] font-medium text-[#B7BDC4]">ex.</span> : null}
    </span>
  );
}

/**
 * Página ao vivo no cartão (INF-27): o iframe da página de verdade, nítido em qualquer zoom.
 * Parado, uma película deixa arrastar o cartão; "Navegar" solta a página para rolar e clicar
 * (sair com o mouse do cartão volta a película). Site que recusa quadro: aviso com "Abrir em nova aba".
 */
function PaginaNoCartao({ url, sugerida }: { url: string; sugerida: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const perto = usePertoDaTela(ref);
  const [medida, setMedida] = useState({ w: 0, h: 0 });
  const [navegando, setNavegando] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const medir = () => setMedida({ w: el.clientWidth, h: el.clientHeight });
    medir();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const host = (() => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; } })();
  return (
    <div ref={ref} className="relative h-full w-full bg-[#292D33]" data-miniatura="pagina" data-sem-roda={navegando ? "" : undefined} onPointerLeave={() => setNavegando(false)}>
      {medida.w > 0 && medida.h > 0 ? <PaginaAoVivo url={url} largura={medida.w} altura={medida.h} ativo={perto} interativo={navegando} compacto escuro /> : null}
      {/* INF-34: a página real costuma ser clara; parada, ela ganha um véu grafite para não virar um bloco branco no canvas escuro. "Navegar" tira o véu. */}
      {!navegando ? <div className="pointer-events-none absolute inset-0 z-[1] bg-[#171A1D]/45" data-veu-da-miniatura="" aria-hidden="true" /> : null}
      {!navegando ? (
        <button
          type="button"
          className="absolute right-2 top-2 z-[2] inline-flex items-center gap-1 rounded-full border border-white/[0.08] bg-[#1F2226] px-2 py-0.5 text-[12px] font-semibold text-[#E8EAED] opacity-0 shadow-sm transition-opacity group-hover:opacity-100 focus:opacity-100"
          onPointerDown={(ev) => ev.stopPropagation()}
          onClick={(ev) => { ev.stopPropagation(); setNavegando(true); }}
          title="Rolar e clicar na página aqui mesmo"
          data-navegar=""
        >
          <MousePointerClick className="h-3.5 w-3.5" aria-hidden="true" /> Navegar
        </button>
      ) : null}
      <span className={`pointer-events-none absolute bottom-2 left-2 z-[2] max-w-[80%] truncate rounded-full px-2 py-0.5 text-[12px] font-medium shadow-sm ${navegando ? "bg-[#00A500] text-white" : "bg-[#23262B] text-[#E8EAED]"}`} title={sugerida ? "Site sugerido do dono (escolha o link na etapa)" : url} data-sugerido={sugerida ? "" : undefined}>
        {navegando ? "Navegando · saia do cartão para arrastar" : host}
      </span>
    </div>
  );
}

function Vazia({ acao, cor, fundo, Icone }: { acao: string | null; cor: string; fundo: string; Icone: typeof Plus }) {
  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-1.5" style={{ background: fundo }} data-miniatura="vazia">
      <Icone className="h-7 w-7" style={{ color: cor, opacity: 0.8 }} aria-hidden="true" />
      {acao ? (
        <span className="inline-flex items-center gap-1 rounded-full border border-dashed border-white/[0.08] bg-[#23262B] px-2.5 py-0.5 text-[12.5px] font-medium text-[#E8EAED]">
          <Plus className="h-3.5 w-3.5" aria-hidden="true" /> {acao}
        </span>
      ) : null}
    </div>
  );
}

function MiniConversa({ destino, texto }: { destino: string | null; texto: string | null }) {
  return (
    <div className="flex h-full w-full flex-col gap-1.5 bg-[#23262B] p-2.5" data-miniatura="whatsapp">
      <p className="truncate text-[12px] font-semibold text-[#E8EAED]">{destino || "WhatsApp"}</p>
      <div className="max-w-[85%] rounded-xl rounded-tl-sm bg-[#1F2226] px-2.5 py-1.5 text-[12.5px] leading-snug text-[#E8EAED] shadow-sm">
        <span className="line-clamp-2">{texto || "Oi! Vi que você não finalizou a compra. Posso ajudar?"}</span>
      </div>
      <div className="ml-auto max-w-[70%] rounded-xl rounded-tr-sm bg-[#303B34] px-2.5 py-1 text-[12px] text-[#E8EAED] shadow-sm">Quero sim</div>
    </div>
  );
}

/** Só o número vivo (círculos de canal e o bloco de WhatsApp). */
function SinalVivo({ e, curto }: { e: EtapaDoMapa; curto?: boolean }) {
  const m = metricaAoVivo(e, useNumerosAoVivo());
  if (!m || (m.fonte !== "conectar" && !m.valor)) return null;
  if (m.fonte === "conectar") return <span className="rounded-full border border-dashed border-white/[0.08] bg-[#1F2226] px-1.5 text-[11.5px] text-[#B7BDC4]" title={`${m.rotulo}: sem fonte no painel ainda`} data-conectar="">conectar</span>;
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-[#23262B] px-1.5 text-[12px] text-[#B7BDC4]" title={`${m.rotulo} · fonte: ${m.fonte}`} data-numero-vivo="">
      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#00A500]" aria-hidden="true" />{curto ? null : `${m.rotulo}: `}<b className={m.valor ? "text-[#E8EAED]" : "font-normal italic text-[#A9AFB6]"}>{m.valor ?? "sem dado"}</b>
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
      {m && m.fonte === "conectar" ? <span className="rounded-full border border-dashed border-white/[0.08] px-1.5 text-[11.5px] text-[#B7BDC4]" title={`${m.rotulo}: sem fonte no painel ainda`} data-conectar="">conectar</span>
        : m ? <span className="flex min-w-0 items-center gap-1 truncate text-[13px] text-[#B7BDC4]" title={`fonte: ${m.fonte}`} data-numero-vivo={vivo ? "" : undefined}>{vivo ? <span className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-[#00A500]" aria-hidden="true" /> : null}{m.rotulo}: <b className={m.valor ? "text-[#E8EAED]" : "font-normal italic text-[#A9AFB6]"}>{m.valor ?? "sem dado"}</b></span> : null}
      {!m && e.estado ? <span className="inline-flex items-center gap-1 text-[12.5px] font-medium text-[#81C784]"><span className="h-2 w-2 rounded-full bg-[#00A500]" />{e.estado}</span> : null}
      {!m && !e.estado && e.copy ? <span className="rounded-full bg-[#30303C] px-1.5 text-[11px] font-semibold text-[#B9B1D1]" title="Este nó tem copy aplicada">copy</span> : null}
      {temFilho ? <ChevronRight className="ml-auto h-4 w-4 shrink-0 text-[#A9AFB6]" aria-label="abre um canvas interno" /> : null}
    </>
  );
}

export default function CartaoDaEtapa({ e: etapa, selecionada, temFilho, semPreco }: { e: EtapaDoMapa; selecionada: boolean; temFilho: boolean; semPreco?: boolean }) {
  const corpoNota = useRef<HTMLDivElement>(null);
  const [maisAbaixo, setMaisAbaixo] = useState(false);
  const medirNota = () => {
    const el = corpoNota.current;
    setMaisAbaixo(!!el && temMaisAbaixo(el.scrollTop, el.clientHeight, el.scrollHeight));
  };
  useEffect(() => {
    medirNota();
    const el = corpoNota.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(medirNota);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => ro.disconnect();
  }, [etapa.texto, etapa.titulo, etapa.tipo, etapa.variante, etapa.largura, etapa.altura, etapa.tamanho]);
  const e = semPreco ? { ...etapa, preco: null } : etapa;
  const v = visualDa(e);
  const def = { ...ETAPAS[e.tipo], cor: e.cor ? `color-mix(in srgb, ${v.cor} 35%, #B7BDC4)` : e.tipo === "upsell" ? "#9AAEBF" : e.tipo === "downsell" ? "#C0AD87" : "#B7BDC4", fundo: "#23262B" };
  const Icone = v.icone;
  const t = tamanhoDa(e);
  const dados = useDadosDasMiniaturas();
  const mini = miniaturaDa(e, dados);
  const anel = selecionada ? `0 0 0 3px ${VERDE}, 0 14px 30px -14px rgba(17,17,17,.35)` : "0 1px 2px rgba(17,17,17,.06), 0 12px 26px -16px rgba(17,17,17,.24)";

  const areaDaMiniatura = (altura?: string) => {
    if (mini.tipo === "pagina") return <PaginaNoCartao url={mini.url} sugerida={mini.sugerida} />;
    if (mini.tipo === "criativo") return <ImagemNitida src={mini.imagem} lado={t.w} fundo={def.fundo} dados={{ "data-miniatura": "criativo" }} />;
    if (mini.tipo === "whatsapp") return <MiniConversa destino={mini.destino} texto={mini.texto} />;
    void altura;
    return <Vazia acao={mini.acao} cor={def.cor} fundo={def.fundo} Icone={Icone} />;
  };

  if (e.tipo === "nota") {
    const ehTexto = e.variante === "texto";
    if (ehTexto) {
      return (
        <div className="relative" style={{ width: t.w, height: t.h }} data-forma="nota" data-variante="texto">
          <div className="h-full w-full overflow-y-auto rounded-[14px] border border-dashed border-transparent px-3.5 py-3 hover:border-white/[0.08]" style={{ boxShadow: selecionada ? `0 0 0 2px ${VERDE}` : undefined }} data-rola-dentro="">
            <p className="whitespace-pre-wrap text-[18px] font-semibold leading-snug text-[#E8EAED]">{e.texto || e.titulo}</p>
          </div>
        </div>
      );
    }
    // INF-27: cor pela seção, título em negrito, conteúdo em lista e rolagem dentro da nota.
    const sec = SECAO[secaoDaNota(e)];
    const n = lerNota(e);
    const escura = true;
    const fundo = "#1F2226";
    const sub = escura ? "text-[#C9CED4]" : "text-[#B7BDC4]";
    return (
      <div className="relative" style={{ width: t.w, height: t.h }} data-forma="nota" data-variante="nota" data-secao={sec.chave}>
        <div className="flex h-full w-full flex-col overflow-hidden rounded-[14px] border" style={{ background: fundo, borderColor: "rgba(255,255,255,0.08)", boxShadow: anel }}>
          <span className="h-1 w-full shrink-0" style={{ background: e.cor ? def.cor : "#67717D" }} aria-hidden="true" />
          <div ref={corpoNota} onScroll={medirNota} className="min-h-0 flex-1 overflow-y-auto px-3 pb-2 pt-2 [scrollbar-width:thin]" data-rola-dentro="" data-conteudo-da-nota="">
            <div>
            <p className={`text-[15px] font-bold leading-snug ${escura ? "text-white" : "text-[#E8EAED]"}`} data-titulo-da-nota="">{n.titulo}</p>
            {n.blocos.map((b, i) => (
              <div key={i} className="mt-1">
                {b.subtitulo ? <p className={`text-[12px] font-bold leading-[15px] ${escura ? "text-white" : "text-[#E8EAED]"}`}>{b.subtitulo}</p> : null}
                {b.itens.length ? (
                  <ul className="mt-0.5 space-y-0">
                    {b.itens.map((it, k) => (
                      <li key={k} className={`flex gap-1.5 text-[12px] leading-[15px] ${escura ? "text-[#F1F3F5]" : "text-[#E8EAED]"}`}>
                        <span className={`mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full ${escura ? "bg-[#89939F]" : ""}`} style={escura ? undefined : { background: sec.cor }} aria-hidden="true" />
                        <span className="min-w-0">{it}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ))}
            {!n.blocos.length && !e.texto ? <p className={`mt-1 text-[12px] ${sub}`}>Duplo clique para escrever.</p> : null}
            </div>
          </div>
          {maisAbaixo ? <div className="pointer-events-none absolute inset-x-0 bottom-0 h-5 rounded-b-[14px] bg-gradient-to-t from-[#1F2226] to-transparent" data-dica-rolagem=""><span className="absolute bottom-0.5 right-3 rounded bg-[#1F2226] px-1 text-[12px] text-[#B7BDC4]">role ↓</span></div> : null}
        </div>
      </div>
    );
  }

  if (def.forma === "canal") {
    const temImagem = mini.tipo === "criativo";
    return (
      <div className="relative" style={{ width: t.w, height: t.h }} data-forma="canal">
        <div className="flex h-full w-full items-center justify-center overflow-hidden rounded-full border border-white/[0.08]" style={{ background: def.fundo, boxShadow: anel }}>
          {mini.tipo === "pagina" ? <span className="block h-full w-full overflow-hidden rounded-full"><PaginaNoCartao url={mini.url} sugerida={mini.sugerida} /></span> : temImagem ? <ImagemNitida src={(mini as { imagem: string }).imagem} lado={t.w} fundo={def.fundo} redonda dados={{ "data-miniatura": "criativo" }} /> : <Icone className="h-11 w-11" style={{ color: def.cor }} aria-hidden="true" />}
        </div>
        {temImagem ? (
          <span className="absolute -bottom-1 -right-1 flex h-8 w-8 items-center justify-center rounded-full border border-white/[0.08] shadow-sm" style={{ background: def.fundo }}>
            <Icone className="h-[18px] w-[18px]" style={{ color: def.cor }} aria-hidden="true" />
          </span>
        ) : null}
        <div className="absolute left-1/2 top-full mt-2.5 w-[200px] -translate-x-1/2 text-center">
          <p className="text-[18px] font-semibold leading-tight text-[#E8EAED]" data-titulo-do-cartao="">{linhaLegivel(e.titulo)}</p>
          {temFilho ? <p className="mt-0.5 flex items-center justify-center gap-0.5 text-[13px] text-[#B7BDC4]">abrir <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" /></p> : e.legenda ? <p className="truncate text-[13px] text-[#B7BDC4]">{e.legenda}</p> : null}
          <div className="mt-0.5 flex justify-center"><SinalVivo e={e} /></div>
        </div>
      </div>
    );
  }

  if (def.forma === "pagina") {
    return (
      <div className="relative" style={{ width: t.w, height: t.h }} data-forma="pagina">
        <Preco e={e} />
        <div className="flex h-full flex-col overflow-hidden rounded-[20px] border border-white/[0.08] bg-[#1F2226]" style={{ boxShadow: anel }}>
          <div className={mini.tipo === "pagina" ? "h-[34%] min-h-[48px] shrink-0 overflow-hidden border-b border-white/[0.08]" : "min-h-[56px] flex-1 overflow-hidden border-b border-white/[0.08]"} data-area-da-miniatura={mini.tipo}>{areaDaMiniatura()}</div>
          <div className={`flex flex-col justify-center px-4 py-2 ${mini.tipo === "pagina" ? "min-h-0 flex-1" : "shrink-0"}`}>
            <p className="text-[18px] font-semibold leading-tight text-[#E8EAED]" data-titulo-do-cartao="">{linhaLegivel(e.titulo)}</p>
            <p className="truncate text-[14px] text-[#B7BDC4]">{e.legenda || def.rotulo}</p>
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
        <div className="flex h-full flex-col overflow-hidden rounded-[20px] border border-white/[0.08] bg-[#1F2226]" style={{ boxShadow: anel }}>
          <div className="min-h-0 flex-1 overflow-hidden">{areaDaMiniatura()}</div>
          <div className="flex items-center gap-2 px-3 py-1.5">
            <Icone className="h-4 w-4 shrink-0" style={{ color: def.cor }} aria-hidden="true" />
            <p className="min-w-0 flex-1 text-[15px] font-semibold leading-tight text-[#E8EAED]" data-titulo-do-cartao="">{linhaLegivel(e.titulo)}</p>
            <SinalVivo e={e} curto />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative" style={{ width: t.w, minHeight: t.h }} data-forma="bloco">
      <Preco e={e} />
      <div className="flex items-center gap-3.5 rounded-[20px] border border-white/[0.08] bg-[#1F2226] px-4 py-3" style={{ boxShadow: anel, minHeight: t.h }}>
        {e.imagem ? (
          <span className="h-14 w-14 shrink-0 overflow-hidden rounded-2xl"><ImagemNitida src={e.imagem} lado={56} fundo={def.fundo} /></span>
        ) : (
          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl" style={{ background: def.fundo }}>
            <Icone className="h-7 w-7" style={{ color: def.cor }} aria-hidden="true" />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="text-[18px] font-semibold leading-tight text-[#E8EAED]" data-titulo-do-cartao="">{linhaLegivel(e.titulo)}</p>
          <p className="truncate text-[14px] text-[#B7BDC4]">{e.legenda || e.ferramenta || def.rotulo}</p>
          <div className="mt-0.5 flex min-h-[14px] items-center gap-2"><Sinais e={e} temFilho={temFilho} /></div>
        </div>
      </div>
    </div>
  );
}
