import PopoverLigarPagina from "./PopoverLigarPagina";
import { campoDaEtapa } from "../campos-de-link";
import type { ContextoDoLink } from "../ligar-pagina";
import { useEffect, useRef, useState } from "react";
import { larguraDaMidia, rotuloDaProporcao } from "../proporcao";
import { ChevronRight, MousePointerClick, Plus } from "lucide-react";
import { ETAPAS, visualDa } from "../catalogo";
import { tamanhoDa } from "../layout";
import { linkEhDoPerfil, linkProprioDaPagina, miniaturaDa, useDadosDasMiniaturas } from "../miniaturas";
import { usePertoDaTela } from "../ganchos-de-captura";
import PaginaAoVivo from "./PaginaAoVivo";
import { lerNota, linhaLegivel, SECAO, secaoDaNota } from "../notas";
import ImagemNitida from "./ImagemNitida";
import { metricaAoVivo, useNumerosAoVivo } from "../ao-vivo";
import type { EtapaDoMapa } from "../tipos";

/**
 * Cartão de uma etapa (INF-24 v3): maior e com miniatura REAL sempre à vista.
 * - página: foto da página em cima (link próprio da etapa) + nome e legenda;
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

/**
 * Página ao vivo no cartão (INF-27): o iframe da página de verdade, nítido em qualquer zoom.
 * Parado, uma película deixa arrastar o cartão; "Navegar" solta a página para rolar e clicar
 * (sair com o mouse do cartão volta a película). Site que recusa quadro: aviso com "Abrir em nova aba".
 */
export function PaginaNoCartao({ url, sugerida }: { url: string; sugerida: boolean }) {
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
    <div ref={ref} className="relative h-full w-full bg-[#F7F8F9]" data-miniatura="pagina" data-sem-roda={navegando ? "" : undefined} onPointerLeave={() => setNavegando(false)}>
      <PaginaAoVivo key={url} url={url} largura={medida.w} altura={medida.h} ativo={perto} interativo={navegando} compacto previaDoCartao />
      {!navegando ? (
        <button
          type="button"
          className="absolute right-2 top-2 z-[2] inline-flex items-center gap-1 rounded-full border border-[#E4E7EA] bg-white px-2 py-0.5 text-[12px] font-semibold text-[#111] opacity-0 shadow-sm transition-opacity group-hover:opacity-100 focus:opacity-100"
          onPointerDown={(ev) => ev.stopPropagation()}
          onClick={(ev) => { ev.stopPropagation(); setNavegando(true); }}
          title="Rolar e clicar na página aqui mesmo"
          data-navegar=""
        >
          <MousePointerClick className="h-3.5 w-3.5" aria-hidden="true" /> Navegar
        </button>
      ) : null}
      <span className={`pointer-events-none absolute bottom-2 left-2 z-[2] max-w-[80%] truncate rounded-full px-2 py-0.5 text-[12px] font-medium shadow-sm ${navegando ? "bg-[#00A500] text-white" : "bg-white/95 text-[#111]"}`} title={sugerida ? "Site sugerido do dono (escolha o link na etapa)" : url} data-sugerido={sugerida ? "" : undefined}>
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

function Sinais({ e, temFilho, semReserva }: { e: EtapaDoMapa; temFilho: boolean; semReserva?: boolean }) {
  const vivo = metricaAoVivo(e, useNumerosAoVivo());
  const m0 = vivo || (e.metricas && e.metricas.find((x) => x.valor));
  // Leva C: número vivo sem dado não ocupa o cartão (o "sem dado" fica na janela da etapa).
  const m = m0 && (m0.fonte === "conectar" || m0.valor) ? m0 : null;
  if (semReserva && !m && !e.estado && !e.copy && !temFilho) return null;
  return (
    <div className={`mt-0.5 flex items-center gap-2 ${semReserva ? "" : "min-h-[14px]"}`} data-sinais="">
      {m && m.fonte === "conectar" ? <span className="rounded-full border border-dashed border-[#B9BFC6] px-1.5 text-[11.5px] text-[#4A5057]" title={`${m.rotulo}: sem fonte no painel ainda`} data-conectar="">conectar</span>
        : m ? <span className="flex min-w-0 items-center gap-1 truncate text-[13px] text-[#4A5057]" title={`fonte: ${m.fonte}`} data-numero-vivo={vivo ? "" : undefined}>{vivo ? <span className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-[#00A500]" aria-hidden="true" /> : null}{m.rotulo}: <b className={m.valor ? "text-[#111]" : "font-normal italic text-[#8A9097]"}>{m.valor ?? "sem dado"}</b></span> : null}
      {e.estado ? <span className="inline-flex items-center gap-1 text-[12.5px] font-medium text-[#007A00]"><span className="h-2 w-2 rounded-full bg-[#00A500]" />{e.estado}</span> : null}
      {e.copy ? <span className="rounded-full bg-[#EDE7FF] px-1.5 text-[11px] font-semibold text-[#5B3CC4]" title="Este nó tem copy aplicada">copy</span> : null}
      {temFilho ? <ChevronRight className="ml-auto h-4 w-4 shrink-0 text-[#9AA0A6]" aria-label="abre um canvas interno" /> : null}
    </div>
  );
}

export default function CartaoDaEtapa({ e: etapa, selecionada, temFilho, semPreco, contexto, onLigar }: { contexto?: ContextoDoLink; onLigar?: (patch: Partial<EtapaDoMapa>) => void; e: EtapaDoMapa; selecionada: boolean; temFilho: boolean; semPreco?: boolean }) {
  const [ancora, setAncora] = useState<HTMLElement | null>(null);
  const abrirLink = (ev: React.MouseEvent<HTMLButtonElement>) => { ev.stopPropagation(); setAncora(ev.currentTarget); };
  const popover = ancora ? <PopoverLigarPagina e={etapa} ancora={ancora} contexto={contexto} onLigar={onLigar || (() => {})} fechar={() => setAncora(null)} /> : null;
  const temTroca = !!campoDaEtapa(etapa.tipo) && !!(linkProprioDaPagina(etapa) || etapa.imagem);
  // INF-35 R2: "Trocar" mora DENTRO do cartão (canto de baixo da miniatura; no círculo, ao centro) e nunca sai da borda.
  const trocarEm = (posicao: string) => temTroca ? <button type="button" data-trocar-pagina={etapa.id} onClick={abrirLink} onKeyDown={ev => ev.stopPropagation()} onDoubleClick={ev => ev.stopPropagation()} className={`absolute z-[3] rounded-full border border-[#E4E7EA] bg-white px-2 py-0.5 text-[12px] font-semibold text-[#111] opacity-0 shadow-sm transition-opacity group-hover:opacity-100 focus:opacity-100 ${posicao}`}>Trocar</button> : null;
  const e = semPreco ? { ...etapa, preco: null } : etapa;
  const v = visualDa(e);
  const def = { ...ETAPAS[e.tipo], cor: v.cor, fundo: v.fundo };
  const Icone = v.icone;
  const t = tamanhoDa(e);
  const dados = useDadosDasMiniaturas();
  const mini = miniaturaDa(e, dados);
  const capaLocal = !e.imagem && e.tipo === "criativo" ? dados.capasLocais?.[e.id] : undefined;
  const imagem = e.imagem || capaLocal?.imagem;
  const anel = selecionada ? `0 0 0 3px ${VERDE}, 0 14px 30px -14px rgba(17,17,17,.35)` : "0 1px 2px rgba(17,17,17,.06), 0 12px 26px -16px rgba(17,17,17,.24)";

  const areaDaMiniatura = (altura?: string) => {
    if (mini.tipo === "pagina") return <PaginaNoCartao url={mini.url} sugerida={mini.sugerida} />;
    if (mini.tipo === "criativo") return <ImagemNitida className={def.forma === "pagina" ? "[&_img]:object-contain" : undefined} src={mini.imagem} lado={t.w} fundo={def.fundo} dados={{ "data-miniatura": "criativo" }} />;
    if (mini.tipo === "whatsapp") return <MiniConversa destino={mini.destino} texto={mini.texto} />;
    void altura;
    if (mini.acao === "Sem página ligada") return <div className="flex h-full w-full flex-col items-center justify-center gap-1.5" style={{ background: def.fundo }} data-miniatura="sem-pagina">
      <Icone className="h-7 w-7" style={{ color: def.cor, opacity: 0.8 }} aria-hidden="true" />
      <span className="text-[13px] font-medium text-[#3D4247]">Sem página ligada</span>
      <button type="button" data-ligar-pagina={etapa.id} onClick={abrirLink} onKeyDown={ev => ev.stopPropagation()} onDoubleClick={ev => ev.stopPropagation()} className="inline-flex items-center gap-1 rounded-full border border-dashed border-[#B8BFC6] bg-white/80 px-2.5 py-0.5 text-[12.5px] font-medium text-[#3D4247]"><Plus className="h-3.5 w-3.5" aria-hidden="true" /> Ligar página</button>
    </div>;
    return <Vazia acao={mini.acao} cor={def.cor} fundo={def.fundo} Icone={Icone} />;
  };

  if (e.tipo === "nota") {
    const ehTexto = e.variante === "texto";
    if (ehTexto) {
      return (
        <div className="relative" style={{ width: t.w, height: t.h }} data-forma="nota" data-variante="texto">{trocarEm("bottom-2 right-2")}{popover}
          <div className="h-full w-full overflow-y-auto rounded-[14px] border border-dashed border-transparent px-3.5 py-3 hover:border-[#C9CED4]" style={{ boxShadow: selecionada ? `0 0 0 2px ${VERDE}` : undefined }} data-rola-dentro="">
            <p className="whitespace-pre-wrap text-[18px] font-semibold leading-snug text-[#111]">{e.texto || e.titulo}</p>
          </div>
        </div>
      );
    }
    // INF-27: cor pela seção, título em negrito, conteúdo em lista e rolagem dentro da nota.
    const sec = SECAO[secaoDaNota(e)];
    const n = lerNota(e);
    const escura = !e.cor && sec.tinta === "#FFFFFF";
    const fundo = e.cor ? v.fundo : sec.fundo;
    const sub = escura ? "text-[#C9CED4]" : "text-[#4A5057]";
    return (
      <div className="relative" style={{ width: t.w, height: t.h }} data-forma="nota" data-variante="nota" data-secao={sec.chave}>{trocarEm("bottom-2 right-2")}{popover}
        <div className="flex h-full w-full flex-col overflow-hidden rounded-[14px] border" style={{ background: fundo, borderColor: e.cor ? v.cor : sec.borda, boxShadow: anel }}>
          <span className="h-1 w-full shrink-0" style={{ background: e.cor ? v.cor : sec.cor === "#111111" && escura ? VERDE : sec.cor }} aria-hidden="true" />
          <div className="min-h-0 flex-1 overflow-y-auto px-3.5 pb-3 pt-2.5 [scrollbar-width:thin]" data-rola-dentro="" data-conteudo-da-nota="">
            <p className={`text-[15px] font-bold leading-snug ${escura ? "text-white" : "text-[#111]"}`} data-titulo-da-nota="">{n.titulo}</p>
            {n.blocos.map((b, i) => (
              <div key={i} className="mt-1.5">
                {b.subtitulo ? <p className={`text-[13px] font-bold leading-snug ${escura ? "text-white" : "text-[#111]"}`}>{b.subtitulo}</p> : null}
                {b.itens.length ? (
                  <ul className="mt-0.5 space-y-0.5">
                    {b.itens.map((it, k) => (
                      <li key={k} className={`flex gap-1.5 text-[13px] leading-snug ${escura ? "text-[#F1F3F5]" : "text-[#2B2F33]"}`}>
                        <span className={`mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full ${escura ? "bg-[#00A500]" : ""}`} style={escura ? undefined : { background: sec.cor }} aria-hidden="true" />
                        <span className="min-w-0">{it}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ))}
            {!n.blocos.length && !e.texto ? <p className={`mt-1 text-[13px] ${sub}`}>Duplo clique para escrever.</p> : null}
          </div>
        </div>
      </div>
    );
  }

  if (def.forma === "canal") {
    const temImagem = mini.tipo === "criativo";
    return (
      <div className="relative" style={{ width: t.w, height: t.h }} data-forma="canal">{trocarEm("left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2")}{popover}
        <div className="flex h-full w-full items-center justify-center overflow-hidden rounded-full border-[3px] border-white" style={{ background: def.fundo, boxShadow: anel }}>
          {mini.tipo === "pagina" ? <span className="block h-full w-full overflow-hidden rounded-full"><PaginaNoCartao url={mini.url} sugerida={mini.sugerida} /></span> : temImagem ? <ImagemNitida src={(mini as { imagem: string }).imagem} lado={t.w} fundo={def.fundo} fallback={<Icone className="h-11 w-11" style={{ color: def.cor }} aria-hidden="true" />} redonda dados={{ "data-miniatura": "criativo" }} /> : <Icone className="h-11 w-11" style={{ color: def.cor }} aria-hidden="true" />}
        </div>
        {temImagem ? (
          <span className="absolute -bottom-1 -right-1 flex h-9 w-9 items-center justify-center rounded-full border-2 border-white shadow-sm" style={{ background: def.fundo }}>
            <Icone className="h-[18px] w-[18px]" style={{ color: def.cor }} aria-hidden="true" />
          </span>
        ) : null}
        <div className="absolute left-1/2 top-full mt-2.5 w-[200px] -translate-x-1/2 text-center">
          <p className="text-[18px] font-semibold leading-tight text-[#111]" data-titulo-do-cartao="">{linhaLegivel(e.titulo)}</p>
          {temFilho ? <p className="mt-0.5 flex items-center justify-center gap-0.5 text-[13px] text-[#4A5057]">abrir <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" /></p> : e.legenda ? <p className="truncate text-[13px] text-[#4A5057]">{e.legenda}</p> : null}
          <div className="mt-0.5 flex justify-center"><SinalVivo e={e} /></div>
        </div>
      </div>
    );
  }

  if (def.forma === "pagina") {
    const padrao = tamanhoDa({ ...e, altura: undefined, alturaDeExibicao: undefined }).h;
    const alturaFixa = typeof e.altura === "number";
    return (
      <div className="relative" style={{ width: t.w, ...(alturaFixa ? { height: t.h } : { minHeight: padrao }) }} data-forma="pagina">{popover}
        <Preco e={e} />
        <div className="overflow-hidden rounded-[20px] border border-[#E7EAEE] bg-white" style={{ boxShadow: anel, ...(alturaFixa ? { height: t.h } : { minHeight: padrao }) }}>
          <div className={alturaFixa ? "flex h-full flex-col" : undefined} data-medida-do-cartao={e.id}>
            <div className="relative w-full overflow-hidden" style={{ height: Math.round((t.w - 2) * 10 / 16), ...(alturaFixa ? { flexShrink: 1, minHeight: 0 } : {}) }} data-area-da-pagina="" data-proporcao="16:10">
              {areaDaMiniatura()}
              {trocarEm("bottom-2 right-2")}
              {linkEhDoPerfil(e) ? <span className={`pointer-events-none absolute top-2 left-2 z-[2] rounded-full bg-white/95 px-2 py-0.5 text-[12px] font-medium text-[#3D4247] shadow-sm${t.w < 200 ? " transition-opacity group-hover:opacity-0" : ""}`} data-selo-link-do-perfil="" title="Este endereço é o link do perfil (link da bio), não uma página própria desta etapa">Link do perfil</span> : null}
              {mini.tipo === "criativo" && !linkProprioDaPagina(e) && !e.escolhas?.imagem_subida ? <span className="pointer-events-none absolute bottom-2 left-2 z-[2] rounded-full bg-white/95 px-2 py-0.5 text-[12px] font-medium text-[#111] shadow-sm" data-selo-sem-pagina="">Sem página ligada</span> : null}
            </div>
            <div className={`flex flex-col justify-center px-4 py-1.5${alturaFixa ? " shrink-0" : ""}`}>
              <p className="text-[18px] font-semibold leading-tight text-[#111]" data-titulo-do-cartao="">{linhaLegivel(e.titulo)}</p>
              <p className="truncate text-[14px] text-[#4A5057]">{e.legenda || def.rotulo}</p>
              <Sinais e={e} temFilho={temFilho} semReserva />
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Bloco com miniatura (WhatsApp): faixa de conversa em cima, nome embaixo.
  if (mini.tipo === "whatsapp") {
    return (
      <div className="relative" style={{ width: t.w, height: t.h }} data-forma="bloco">{trocarEm("bottom-2 right-2")}{popover}
        <div className="flex h-full flex-col overflow-hidden rounded-[20px] border border-[#E7EAEE] bg-white" style={{ boxShadow: anel }}>
          <div className="min-h-0 flex-1 overflow-hidden">{areaDaMiniatura()}</div>
          <div className="flex items-center gap-2 px-3 py-1.5">
            <Icone className="h-4 w-4 shrink-0" style={{ color: def.cor }} aria-hidden="true" />
            <p className="min-w-0 flex-1 text-[15px] font-semibold leading-tight text-[#111]" data-titulo-do-cartao="">{linhaLegivel(e.titulo)}</p>
            <SinalVivo e={e} curto />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative" style={{ width: t.w, minHeight: t.h }} data-forma="bloco">{trocarEm("bottom-2 right-2")}{popover}
      <Preco e={e} />
      <div className={`flex items-center gap-3.5 rounded-[20px] border border-[#E7EAEE] bg-white px-4 ${imagem ? "py-2" : "py-3"}`} style={{ boxShadow: anel, minHeight: t.h }}>
        {imagem ? (
          <MidiaDoCriativo key={imagem} src={imagem} origemLocal={capaLocal?.origem} altura={Math.max(0, t.h - 18)} largura={t.w} fundo={def.fundo} Icone={Icone} cor={def.cor} />
        ) : (
          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl" style={{ background: def.fundo }}>
            <Icone className="h-7 w-7" style={{ color: def.cor }} aria-hidden="true" />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="text-[18px] font-semibold leading-tight text-[#111]" data-titulo-do-cartao="">{linhaLegivel(e.titulo)}</p>
          <p className="truncate text-[14px] text-[#4A5057]">{e.legenda || e.ferramenta || def.rotulo}</p>
          <Sinais e={e} temFilho={temFilho} />
        </div>
      </div>
    </div>
  );
}

function MidiaDoCriativo({ src, altura, largura, fundo, Icone, cor, origemLocal }: { origemLocal?: string; src: string; altura: number; largura: number; fundo: string; Icone: typeof Plus; cor: string }) {
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const [falhou, setFalhou] = useState(false);
  if (falhou) return <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl" style={{ background: fundo }} data-imagem-falhou="" title="Imagem do criativo indisponível"><Icone className="h-7 w-7" style={{ color: cor }} aria-hidden="true" /></span>;
  const w = natural ? larguraDaMidia(natural, altura, largura) : Math.min(altura, largura / 2);
  return <span className="block shrink-0 overflow-hidden rounded-md" data-raio="6" title={origemLocal !== undefined ? `Capa local da prévia: ${origemLocal}` : undefined} style={{ width: w, height: natural ? altura : w, background: fundo, borderRadius: 6 }} data-miniatura="criativo" data-proporcao={natural ? rotuloDaProporcao(natural.w, natural.h) : undefined}>
    <img data-capa-local={origemLocal !== undefined ? "" : undefined} src={src} alt="" draggable={false} loading="lazy" decoding="async" referrerPolicy="no-referrer" className="h-full w-full object-contain" style={{ objectFit: "contain" }} onLoad={ev => setNatural({ w: ev.currentTarget.naturalWidth, h: ev.currentTarget.naturalHeight })} onError={() => setFalhou(true)} />
  </span>;
}
