import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, BarChart3, Eye, FolderOpen, Globe, Loader2, Megaphone, Play, Settings2, Sparkles, Trash2, X } from "lucide-react";
import { CORES_LIVRES, ETAPAS, ICONES_LIVRES, visualDa } from "../catalogo";
import { lerCampanhas, lerCriativos, lerGruposDeWhatsapp, lerPostsDaAgenda, lerResultados, lerSitesDoDono, sugerirLinks, numeroNaTela, type AlvoDasFontes } from "../fontes";
import type { EtapaDoMapa, MapaDoLab, MetricaDaEtapa, SetaDoMapa, TomDaSeta } from "../tipos";
import { useState } from "react";
import Janela from "./Janela";
import GeradorDeCopy from "./GeradorDeCopy";
import AcoesDoFunil from "./AcoesDoFunil";
import { metricaAoVivo, useNumerosAoVivo } from "../ao-vivo";
import ImagemNitida from "./ImagemNitida";
import PreviaDoSite, { normalizarLink } from "./PreviaDoSite";
import SeletorDoAtivo from "./SeletorDoAtivo";
import { ativoDaEtapa, escolhaDaEtapa, linkDaEscolha } from "../ativos";
import { useLinksDoCliente } from "@/lib/linksDoCliente";

/**
 * Janela da etapa (v4): abre direto no CONTEÚDO (modo uso: a página grande, os criativos,
 * as campanhas). Copy com IA, Números e Configurar são abas. Vidro leve (branco ~92%). Tudo que vem das mesas é
 * leitura. Ações que mexem em anúncio levam ao fluxo da Mesa Ads, que já tem
 * aprovação; daqui nada sobe, nada é enviado e nenhuma verba muda.
 */

interface Props {
  etapa: EtapaDoMapa;
  temFilho: boolean;
  alvo: AlvoDasFontes;
  clienteDaAgenda: string | null;
  clienteDaMesa: string | null;
  onMudar: (e: EtapaDoMapa) => void;
  onRemover: () => void;
  onAbrir: () => void;
  onFechar: () => void;
  outras: EtapaDoMapa[];
  saidas: SetaDoMapa[];
  onLigar: (para: string, rotulo: string, tom: TomDaSeta) => void;
  onDesligar: (setaId: string) => void;
  mapa: MapaDoLab;
  /** Cliente cuja carteira de IA paga a copy (dono do mapa, ou a Aceleriq). */
  clienteDaIA: string | null;
}

const TONS: { valor: TomDaSeta; rotulo: string }[] = [
  { valor: "neutro", rotulo: "Segue" },
  { valor: "verde", rotulo: "Venda a mais (verde)" },
  { valor: "vermelho", rotulo: "Recusa (vermelho)" },
  { valor: "tracejado", rotulo: "Laço de volta (tracejado)" },
];

function Ligacoes({ outras, saidas, onLigar, onDesligar }: Pick<Props, "outras" | "saidas" | "onLigar" | "onDesligar">) {
  const [para, setPara] = useState("");
  const [rotulo, setRotulo] = useState("");
  const [tom, setTom] = useState<TomDaSeta>("neutro");
  const nome = (id: string) => (outras.find((o) => o.id === id) || { titulo: id }).titulo;
  return (
    <div className="mb-4" data-ligacoes="">
      <span className={ROTULO}>Para onde vai</span>
      <ul className="mb-2 space-y-1">
        {saidas.map((s) => (
          <li key={s.id} className="flex items-center justify-between rounded-xl bg-[#F6F7F8] px-3 py-2 text-[14px] text-[#2B2F33]">
            <span className="truncate">→ {nome(s.para)}{s.rotulo ? ` · ${s.rotulo}` : ""}</span>
            <button type="button" onClick={() => onDesligar(s.id)} className="ml-2 text-[#9AA0A6] hover:text-[#B4231A]" aria-label={`Tirar a seta para ${nome(s.para)}`}><X className="h-3.5 w-3.5" /></button>
          </li>
        ))}
        {!saidas.length ? <li className="text-[14px] text-[#9AA0A6]">Nenhuma seta saindo.</li> : null}
      </ul>
      <div className="grid grid-cols-2 gap-2">
        <select className={CAMPO} value={para} onChange={(v) => setPara(v.target.value)} aria-label="Ligar a">
          <option value="">Ligar a…</option>
          {outras.map((o) => <option key={o.id} value={o.id}>{o.titulo}</option>)}
        </select>
        <select className={CAMPO} value={tom} onChange={(v) => setTom(v.target.value as TomDaSeta)} aria-label="Tipo da seta">
          {TONS.map((t) => <option key={t.valor} value={t.valor}>{t.rotulo}</option>)}
        </select>
        <input className={CAMPO} value={rotulo} onChange={(v) => setRotulo(v.target.value)} placeholder="Valor na seta (ex.: +R$ 47)" />
        <button type="button" disabled={!para} onClick={() => { onLigar(para, rotulo, tom); setPara(""); setRotulo(""); }} className="rounded-xl bg-[#111] text-[13px] font-semibold text-white disabled:opacity-40">Ligar</button>
      </div>
    </div>
  );
}

const CAMPO = "h-12 w-full rounded-xl border border-[#E4E7EA] bg-white px-3.5 text-[15px] text-[#111] outline-none placeholder:text-[#9AA0A6] focus:border-[#111] focus:ring-2 focus:ring-[#00A500]/50";
const ROTULO = "mb-1.5 block text-[12.5px] font-semibold uppercase tracking-[0.06em] text-[#5B6168]";

function Campo({ rotulo, children }: { rotulo: string; children: React.ReactNode }) {
  return (
    <label className="mb-3 block">
      <span className={ROTULO}>{rotulo}</span>
      {children}
    </label>
  );
}

function Metricas({ lista }: { lista: MetricaDaEtapa[] }) {
  return (
    <div className="grid grid-cols-2 gap-2">
      {lista.map((m) => (
        <div key={m.rotulo} className="rounded-2xl bg-[#F6F7F8] px-3 py-2.5" title={`fonte: ${m.fonte}`}>
          <p className="text-[13px] text-[#6B7178]">{m.rotulo}</p>
          <p className={`text-[20px] font-semibold tabular-nums ${m.valor ? "text-[#111]" : "text-[15px] font-normal italic text-[#9AA0A6]"}`}>{m.valor ?? "sem dado"}</p>
          <p className="text-[12px] text-[#9AA0A6]">{m.fonte}</p>
        </div>
      ))}
    </div>
  );
}

export default function PainelDaEtapa({ etapa: e, temFilho, alvo, clienteDaAgenda, clienteDaMesa, onMudar, onRemover, onAbrir, onFechar, outras, saidas, onLigar, onDesligar, mapa, clienteDaIA }: Props) {
  const def = ETAPAS[e.tipo];
  const visual = visualDa(e);
  const Icone = visual.icone;
  const [aba, setAba] = useState<Aba>("conteudo");
  const mudar = (parcial: Partial<EtapaDoMapa>) => onMudar({ ...e, ...parcial });
  const escolher = (k: string, v: string) => mudar({ escolhas: { ...(e.escolhas || {}), [k]: v } });
  const temAlvo = !!(alvo.clienteId || alvo.contaExternaId);
  const ehAnuncio = ["anuncio", "facebook", "campanha", "conjunto", "publico", "remarketing", "resultado"].includes(e.tipo);
  const ehCriativo = e.tipo === "criativo";
  const ehWhats = e.tipo === "whatsapp_recuperacao" || e.tipo === "whatsapp_grupo";
  const campanhaEscolhida = (e.escolhas && e.escolhas.campanha) || null;
  // Leva C: produto, grupo ou rede da base do cliente (o link vem de lá).
  const temAtivo = !!ativoDaEtapa(e.tipo);
  const base = useLinksDoCliente(temAtivo ? clienteDaIA : null);
  const ativoVivo = temAtivo ? linkDaEscolha(escolhaDaEtapa(e), base.links, base.redes) : null;
  const seletorDoAtivo = temAtivo ? <SeletorDoAtivo etapa={e} clienteId={clienteDaIA} onMudar={(p) => onMudar({ ...e, ...p })} semLink={!!def.previa} /> : null;

  const campanhas = useQuery({ queryKey: ["lab-canvas", "campanhas", alvo], queryFn: () => lerCampanhas(alvo), enabled: ehAnuncio && temAlvo, staleTime: 60_000 });
  const criativos = useQuery({ queryKey: ["lab-canvas", "criativos", alvo, campanhaEscolhida], queryFn: () => lerCriativos(alvo, campanhaEscolhida), enabled: (ehCriativo || e.tipo === "anuncio") && temAlvo, staleTime: 60_000 });
  const posts = useQuery({ queryKey: ["lab-canvas", "agenda", clienteDaAgenda], queryFn: () => lerPostsDaAgenda(clienteDaAgenda), enabled: ehCriativo && !!clienteDaAgenda, staleTime: 60_000 });
  const resultados = useQuery({ queryKey: ["lab-canvas", "resultados", alvo, campanhaEscolhida], queryFn: () => lerResultados(alvo, campanhaEscolhida), enabled: (e.tipo === "resultado" || e.tipo === "anuncio" || e.tipo === "campanha") && temAlvo, staleTime: 60_000 });
  const sitesDoDono = useQuery({ queryKey: ["lab-canvas", "sites", alvo.clienteId], queryFn: () => lerSitesDoDono(alvo.clienteId), enabled: !!def.previa, staleTime: 300_000 });
  const grupos = useQuery({ queryKey: ["lab-canvas", "grupos-whats"], queryFn: lerGruposDeWhatsapp, enabled: ehWhats, staleTime: 300_000 });

  const r = resultados.data;
  const metricasLidas: MetricaDaEtapa[] | null = r
    ? [
      { rotulo: "Gasto (30 dias)", valor: r.gasto === null ? null : numeroNaTela(r.gasto, 2), fonte: "Mesa Ads" },
      { rotulo: "Cliques", valor: r.cliques === null ? null : numeroNaTela(r.cliques), fonte: "Mesa Ads" },
      { rotulo: "Conversas", valor: r.conversas === null ? null : numeroNaTela(r.conversas), fonte: "Mesa Ads" },
      { rotulo: "Custo por conversa", valor: r.gasto !== null && r.conversas ? numeroNaTela(r.gasto / r.conversas, 2) : null, fonte: "Mesa Ads" },
    ]
    : null;
  const url = normalizarLink(e.url);
  const sugestoes = sugerirLinks(e, alvo.clienteId, sitesDoDono.data || []);
  const mesaAds = clienteDaMesa ? `/mesa-ads?client=${encodeURIComponent(clienteDaMesa)}` : "/mesa-ads";
  const vizinhos = [...saidas.map((s) => (outras.find((o) => o.id === s.para) || { titulo: "" }).titulo)].filter(Boolean);
  const metricas = metricasLidas && (e.tipo === "resultado" || e.tipo === "anuncio" || e.tipo === "campanha") ? metricasLidas : e.metricas && e.metricas.length ? e.metricas : [{ rotulo: "Pessoas", valor: null, fonte: "sem fonte" }];
  const campanhaAtual = (campanhas.data || []).find((c) => c.campaignId === campanhaEscolhida) || null;
  const criativoAtual = (criativos.data || []).find((c) => e.escolhas && c.adId === e.escolhas.anuncio) || null;

  const campoDoLink = (
    <div className="flex items-center gap-2 rounded-2xl border border-[#E4E7EA] bg-white px-2 py-1.5" data-barra-do-link="">
      <Globe className="ml-1.5 h-4 w-4 shrink-0 text-[#6B7178]" aria-hidden="true" />
      <input
        className="h-9 min-w-0 flex-1 bg-transparent px-1 text-[14.5px] text-[#111] outline-none placeholder:text-[#8A9097]"
        value={e.url || ""}
        onChange={(v) => mudar({ url: v.target.value })}
        onBlur={() => { const n = normalizarLink(e.url); if (n && n !== e.url) mudar({ url: n }); }}
        onKeyDown={(k) => { if (k.key === "Enter") (k.target as HTMLInputElement).blur(); }}
        placeholder={e.tipo === "pixel" ? "Link da página com o pixel (aceleriq.com ou https://…)" : "Cole o link da página (aceleriq.com ou https://…)"}
        inputMode="url"
        aria-label="Link da página"
        data-campo-link=""
      />
      {sugestoes.length && !url ? (
        <span className="flex shrink-0 gap-1.5" data-sugestoes-de-link="">
          {sugestoes.slice(0, 3).map((g) => (
            <button key={g.url} type="button" onClick={() => mudar({ url: g.url })} className="rounded-full border border-[#E4E7EA] px-2.5 py-1 text-[12px] text-[#2B2F33] hover:border-[#00A500]">{g.rotulo}</button>
          ))}
        </span>
      ) : null}
    </div>
  );

  // ---------------------------------------------------------------- aba Conteúdo (uso)
  const conteudo = (
    <div className="grid grid-cols-12 gap-x-5 gap-y-4" data-aba-conteudo="">
      {def.previa ? (
        <>
          <div className="col-span-12 xl:col-span-9" data-bloco-da-previa="">
            {seletorDoAtivo ? <div className="mb-3">{seletorDoAtivo}</div> : null}
            <div className="mb-3">{campoDoLink}</div>
            {url ? <PreviaDoSite url={url} /> : e.url ? <p className="rounded-xl bg-[#FFF6E5] px-3 py-2 text-[13px] text-[#7A5600]">Não entendi este link. Use algo como aceleriq.com ou https://…</p> : <div className="flex h-[min(52dvh,460px)] flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-[#C9CED4] bg-white/60 text-center text-[14px] text-[#4A5057]"><Globe className="h-7 w-7" aria-hidden="true" />Cole o link acima para ver a página aqui, grande.</div>}
          </div>
          <div className="col-span-12 space-y-3 xl:col-span-3">
            <Resumo e={e} def={def.rotulo} />
            <CopyAplicada copy={e.copy} onGerar={() => setAba("copy")} />
            <Saidas saidas={saidas} outras={outras} />
          </div>
        </>
      ) : null}

      {ehAnuncio && e.tipo !== "resultado" ? (
        <section className="col-span-12 xl:col-span-8" aria-label="Campanhas da Mesa Ads">
          <Titulo texto="Campanhas (Mesa Ads, leitura)" extra={campanhas.isFetching ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-label="Lendo" /> : null} />
          {!temAlvo ? <Aviso texto="Escolha o dono do mapa no topo para ler as campanhas." /> : campanhas.isLoading ? <Esqueleto n={3} /> : (campanhas.data || []).length ? (
            <div className="grid grid-cols-1 gap-2 md:grid-cols-2" data-lista-de-campanhas="">
              {(campanhas.data || []).slice(0, 12).map((c) => {
                const ativa = c.campaignId === campanhaEscolhida;
                return (
                  <button key={c.id} type="button" onClick={() => mudar({ escolhas: { ...(e.escolhas || {}), campanha: c.campaignId }, estado: c.estado, titulo: e.tipo === "campanha" ? c.nome : e.titulo })} className={`flex items-center gap-3 rounded-2xl border px-3.5 py-3 text-left ${ativa ? "border-[#111] bg-white ring-2 ring-[#00A500]/60" : "border-[#E4E7EA] bg-white/80 hover:border-[#9AA1A9]"}`} data-campanha={c.campaignId}>
                    <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${c.estado === "ACTIVE" ? "bg-[#00A500]" : "bg-[#C9CED4]"}`} aria-hidden="true" />
                    <span className="min-w-0 flex-1"><span className="block truncate text-[14.5px] font-semibold text-[#111]">{c.nome}</span><span className="text-[12.5px] text-[#4A5057]">{c.estado || "sem estado"}</span></span>
                  </button>
                );
              })}
            </div>
          ) : <Aviso texto="Nenhuma campanha lida para este dono." />}
        </section>
      ) : null}
      {ehAnuncio ? (
        <div className={`col-span-12 space-y-3 ${e.tipo === "resultado" ? "" : "xl:col-span-4 xl:row-span-2"}`}>
          <Titulo texto={campanhaAtual ? `Números · ${campanhaAtual.nome}` : "Números (30 dias)"} />
          <Metricas lista={metricas} />
          {r && r.ate ? <p className="text-[12px] text-[#4A5057]">Último dia com dado: {r.ate.split("-").reverse().join("/")}. Gasto na moeda da conta.</p> : null}
          <a href={mesaAds} className="flex items-center justify-between rounded-2xl border border-[#E4E7EA] bg-white px-4 py-3 text-[14px] font-semibold text-[#111] hover:bg-[#F6F7F8]" data-acao-mesa-ads="">
            <span className="flex items-center gap-2"><Megaphone className="h-4 w-4" aria-hidden="true" /> Subir ou ajustar na Mesa Ads</span>
            <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
          </a>
          <p className="text-[12px] text-[#4A5057]">Abre o fluxo da Mesa Ads, que já pede a aprovação. Daqui nada sobe nem muda verba.</p>
        </div>
      ) : null}

      {(ehCriativo || e.tipo === "anuncio") ? (
        <section className={`col-span-12 ${e.tipo === "anuncio" ? "xl:col-span-8" : ""}`} aria-label="Criativos">
          <Titulo texto={ehCriativo ? "Criativo (Mesa Ads e Agenda)" : "Criativos desta campanha"} extra={criativos.isFetching ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-label="Lendo" /> : null} />
          {ehCriativo && (criativoAtual || e.imagem) ? (
            <div className="mb-3 flex gap-4 rounded-2xl border border-[#E4E7EA] bg-white p-3" data-criativo-escolhido="">
              <img src={(criativoAtual && criativoAtual.miniatura) || e.imagem || ""} alt="" className="h-[min(38dvh,320px)] max-w-[50%] rounded-xl object-contain" referrerPolicy="no-referrer" />
              <div className="min-w-0 py-1"><p className="text-[16px] font-semibold text-[#111]">{(criativoAtual && criativoAtual.nome) || e.titulo}</p><p className="text-[13px] text-[#4A5057]">{(criativoAtual && criativoAtual.estado) || e.estado || ""}</p></div>
            </div>
          ) : null}
          {!temAlvo ? <Aviso texto="Escolha o dono do mapa para puxar os criativos." /> : criativos.isLoading ? <Esqueleto n={6} grade /> : (criativos.data || []).length ? (
            <div className={`grid grid-cols-3 gap-2.5 sm:grid-cols-4 ${e.tipo === "anuncio" ? "" : "lg:grid-cols-6"}`} data-grade-de-criativos="">
              {(criativos.data || []).slice(0, 24).map((c) => (
                <button
                  key={c.adId}
                  type="button"
                  onClick={() => mudar({ imagem: c.miniatura, titulo: ehCriativo ? c.nome.slice(0, 60) : e.titulo, estado: ehCriativo ? c.estado : e.estado, escolhas: { ...(e.escolhas || {}), anuncio: c.adId } })}
                  className={`overflow-hidden rounded-2xl border bg-white text-left ${e.escolhas && e.escolhas.anuncio === c.adId ? "border-[#111] ring-2 ring-[#00A500]" : "border-[#E4E7EA] hover:border-[#9AA1A9]"}`}
                  title={c.nome}
                >
                  {c.miniatura ? <span className="block aspect-square w-full"><ImagemNitida src={c.miniatura} lado={180} fundo="#F1F3F5" /></span> : <span className="block aspect-square w-full bg-[#F1F3F5]" />}
                  <span className="block truncate px-2 py-1.5 text-[12px] text-[#2B2F33]">{c.video ? "▶ " : ""}{c.nome}</span>
                </button>
              ))}
            </div>
          ) : <Aviso texto="Nenhum criativo lido para este dono." />}
          {ehCriativo && (posts.data || []).length ? (
            <div className="mt-3 max-w-[560px]">
              <Campo rotulo="Ou um post da Agenda">
                <select className={CAMPO} value={(e.escolhas && e.escolhas.post) || ""} onChange={(v) => {
                  const p = (posts.data || []).find((x) => x.id === v.target.value);
                  mudar({ escolhas: { ...(e.escolhas || {}), post: v.target.value }, titulo: p ? p.titulo.slice(0, 60) : e.titulo });
                }}>
                  <option value="">Escolha um post</option>
                  {(posts.data || []).map((p) => <option key={p.id} value={p.id}>{p.titulo} {p.estado ? `· ${p.estado}` : ""}</option>)}
                </select>
              </Campo>
            </div>
          ) : null}
        </section>
      ) : null}

      {ehWhats ? (
        <>
          <section className="col-span-12 lg:col-span-7" aria-label="Conversa">
            <Titulo texto="Como a conversa fica" />
            <div className="rounded-2xl bg-[#EFEAE2] p-4" data-previa-do-whats="">
              <div className="ml-auto max-w-[80%] rounded-2xl rounded-tr-sm bg-[#D9FDD3] px-3.5 py-2.5 text-[14.5px] leading-relaxed text-[#111] shadow-sm">
                {(e.copy && e.copy.whatsapp) || (e.escolhas && e.escolhas.chat) || <span className="italic text-[#4A5057]">Ainda sem mensagem. Gere em “Copy com IA” ou escreva o roteiro ao lado.</span>}
              </div>
              <p className="mt-2 text-right text-[11.5px] text-[#4A5057]">{(ativoVivo && ativoVivo.rotulo) || (e.escolhas && e.escolhas.whatsapp) || "número ou grupo não escolhido"}</p>
            </div>
            <p className="mt-2 text-[12px] text-[#4A5057]">Só anotação do mapa: nada é enviado daqui.</p>
          </section>
          <div className="col-span-12 lg:col-span-5">
            {seletorDoAtivo ? <div className="mb-3">{seletorDoAtivo}</div> : null}
            {/* Leva C: com grupo da base escolhido, o seletor antigo (destinos do painel) sai da frente. */}
            {!ativoVivo ? (
              <Campo rotulo="Número / grupo de WhatsApp (leitura)">
                <select className={CAMPO} value={(e.escolhas && e.escolhas.whatsapp) || ""} onChange={(v) => escolher("whatsapp", v.target.value)}>
                  <option value="">{grupos.isLoading ? "Lendo…" : "Escolha um dos que o painel já lista"}</option>
                  {(grupos.data || []).map((g) => <option key={`${g.clienteId}:${g.destino}`} value={g.destino}>{g.destino}</option>)}
                </select>
              </Campo>
            ) : null}
            <Campo rotulo="Roteiro da recuperação">
              <textarea className={`${CAMPO} h-auto min-h-[96px] py-2.5`} value={(e.escolhas && e.escolhas.chat) || ""} onChange={(v) => escolher("chat", v.target.value)} placeholder="Ex.: 15 min após o abandono, lembrete com o link do checkout" />
            </Campo>
            {!ativoVivo && grupos.data && !grupos.data.length ? <Aviso texto="O painel ainda não tem número ou grupo listado." /> : null}
          </div>
        </>
      ) : null}

      {seletorDoAtivo && !def.previa && !ehWhats ? <div className="col-span-12 xl:col-span-6">{seletorDoAtivo}</div> : null}
      {!def.previa && !ehAnuncio && !ehCriativo && !ehWhats ? (
        <>
          <section className="col-span-12 lg:col-span-7"><CopyAplicada copy={e.copy} onGerar={() => setAba("copy")} grande /></section>
          <div className="col-span-12 space-y-3 lg:col-span-5">
            <Resumo e={e} def={def.rotulo} />
            {/* Leva C: sem número nenhum, o cartão "sem dado · sem fonte" sai (fica na aba Números). */}
            {metricas.some((m) => m.valor) ? <Metricas lista={metricas} /> : null}
            <Saidas saidas={saidas} outras={outras} />
          </div>
        </>
      ) : null}
      {(ehAnuncio || ehCriativo || ehWhats) && e.copy ? <section className="col-span-12"><CopyAplicada copy={e.copy} onGerar={() => setAba("copy")} /></section> : null}
    </div>
  );

  // ---------------------------------------------------------------- aba Configurar
  const configurar = (
    <div className="grid grid-cols-12 gap-x-5 gap-y-1" data-aba-configurar="">
      <section className="col-span-12 lg:col-span-6">
        {def.previa ? <div className="mb-3"><span className={ROTULO}>{e.tipo === "pixel" ? "Link da página com o pixel" : "Link da página"}</span>{campoDoLink}</div> : null}
        <Campo rotulo="Nome"><input className={CAMPO} value={e.titulo} onChange={(v) => mudar({ titulo: v.target.value })} /></Campo>
        <Campo rotulo="Legenda curta"><input className={CAMPO} value={e.legenda || ""} onChange={(v) => mudar({ legenda: v.target.value })} placeholder="O que acontece aqui" /></Campo>
        <div className="grid grid-cols-2 gap-x-3">
          <Campo rotulo="Preço"><input className={CAMPO} value={e.preco || ""} onChange={(v) => mudar({ preco: v.target.value || null, exemplo: false })} placeholder="sem preço" /></Campo>
          <Campo rotulo="Canal"><input className={CAMPO} value={e.canal || ""} onChange={(v) => mudar({ canal: v.target.value })} placeholder="—" /></Campo>
          <Campo rotulo="Ferramenta"><input className={CAMPO} value={e.ferramenta || ""} onChange={(v) => mudar({ ferramenta: v.target.value })} placeholder="—" /></Campo>
          <Campo rotulo="Motor / agente"><input className={CAMPO} value={e.motor || ""} onChange={(v) => mudar({ motor: v.target.value })} placeholder="—" /></Campo>
        </div>
        {e.exemplo && e.preco ? <p className="mb-3 rounded-xl bg-[#F1FBF1] px-3 py-2 text-[12.5px] text-[#007A00]">O preço {e.preco} é exemplo do modelo. Troque pelo real quando tiver.</p> : null}
        {ehAnuncio && e.tipo !== "resultado" ? (
          <Campo rotulo="Campanha (Mesa Ads, leitura)">
            <select className={CAMPO} value={campanhaEscolhida || ""} onChange={(v) => { const c = (campanhas.data || []).find((x) => x.campaignId === v.target.value); mudar({ escolhas: { ...(e.escolhas || {}), campanha: v.target.value }, estado: c ? c.estado : null }); }} disabled={!temAlvo}>
              <option value="">{temAlvo ? "Escolha uma campanha" : "Escolha o dono do mapa"}</option>
              {(campanhas.data || []).map((c) => <option key={c.id} value={c.campaignId}>{c.nome}</option>)}
            </select>
          </Campo>
        ) : null}
      </section>
      <section className="col-span-12 lg:col-span-6">
        <Aparencia e={e} onMudar={mudar} />
        <Ligacoes outras={outras} saidas={saidas} onLigar={onLigar} onDesligar={onDesligar} />
      </section>
    </div>
  );

  const ABAS: { id: Aba; rotulo: string; Icone: typeof Eye }[] = [
    { id: "conteudo", rotulo: "Conteúdo", Icone: Eye },
    { id: "copy", rotulo: "Copy com IA", Icone: Sparkles },
    { id: "numeros", rotulo: "Números", Icone: BarChart3 },
    { id: "acoes", rotulo: "Rodar", Icone: Play },
    { id: "configurar", rotulo: "Configurar", Icone: Settings2 },
  ];

  return (
    <Janela rotulo={e.titulo} onFechar={onFechar} larga dados={{ "data-painel-da-etapa": e.id, "data-aba": aba }}>
      <div className="sticky top-0 z-10 border-b border-black/[0.06] bg-white/70 px-5 pt-3.5 backdrop-blur-xl">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl" style={{ background: visual.fundo }}>
            <Icone className="h-5 w-5" style={{ color: visual.cor }} aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[12px] font-medium uppercase tracking-[0.08em] text-[#4A5057]">{def.rotulo}</p>
            <p className="truncate text-[20px] font-semibold leading-tight text-[#111]">{e.titulo}</p>
          </div>
          {temFilho ? (
            <button type="button" onClick={onAbrir} className="hidden h-10 items-center gap-2 rounded-full bg-[#111] px-4 text-[13px] font-semibold text-white hover:bg-[#2B2F33] sm:flex" data-abrir-filho="">
              <FolderOpen className="h-4 w-4" aria-hidden="true" /> Abrir o canvas de dentro
            </button>
          ) : null}
          <button type="button" onClick={onFechar} className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-black/[0.05]" aria-label="Fechar" data-fechar-janela="">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="mt-3 flex gap-1" role="tablist" aria-label="Seções da etapa">
          {ABAS.map((a) => (
            <button
              key={a.id}
              type="button"
              role="tab"
              aria-selected={aba === a.id}
              onClick={() => setAba(a.id)}
              className={`-mb-px flex h-10 items-center gap-1.5 border-b-2 px-3.5 text-[14px] ${aba === a.id ? "border-[#111] font-semibold text-[#111]" : "border-transparent text-[#4A5057] hover:text-[#111]"}`}
              data-aba-botao={a.id}
            >
              <a.Icone className="h-4 w-4" aria-hidden="true" />{a.rotulo}
            </button>
          ))}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5" role="tabpanel" data-coluna-principal="">
        {aba === "conteudo" ? conteudo : null}
        {aba === "copy" ? <GeradorDeCopy etapa={e} mapa={mapa} clienteId={clienteDaIA} vizinhos={vizinhos} onAplicar={(copy) => mudar({ copy })} /> : null}
        {aba === "numeros" ? (
          <div className="grid grid-cols-12 gap-5" data-aba-numeros="">
            <section className="col-span-12 lg:col-span-7">
              <NumerosAoVivo e={e} />
              <Titulo texto="Números do fluxo (somente leitura)" />
              <Metricas lista={metricas} />
              {r && r.ate ? <p className="mt-2 text-[12px] text-[#4A5057]">Último dia com dado: {r.ate.split("-").reverse().join("/")}. Gasto na moeda da conta.</p> : null}
            </section>
            <div className="col-span-12 lg:col-span-5"><Saidas saidas={saidas} outras={outras} /></div>
          </div>
        ) : null}
        {aba === "acoes" ? <AcoesDoFunil etapa={e} mapa={mapa} clienteId={clienteDaAgenda} mesaAds={mesaAds} onMudar={mudar} onIrParaCopy={() => setAba("copy")} /> : null}
        {aba === "configurar" ? configurar : null}
      </div>

      <div className="flex items-center justify-between border-t border-black/[0.06] bg-white/60 px-5 py-3 backdrop-blur-xl">
        <button type="button" onClick={onRemover} className="flex items-center gap-1.5 rounded-full px-3 py-2 text-[13px] text-[#B4231A] hover:bg-[#FFF1EE]">
          <Trash2 className="h-4 w-4" aria-hidden="true" /> Remover etapa
        </button>
        <div className="flex items-center gap-2">
          {temFilho ? <button type="button" onClick={onAbrir} className="flex h-10 items-center gap-2 rounded-full border border-[#E4E7EA] px-4 text-[13px] font-semibold text-[#111] hover:bg-[#F6F7F8] sm:hidden"><FolderOpen className="h-4 w-4" aria-hidden="true" /> Abrir por dentro</button> : null}
          <button type="button" onClick={onFechar} className="h-10 rounded-full bg-[#00A500] px-5 text-[13px] font-semibold text-white hover:bg-[#008F00]">Pronto</button>
        </div>
      </div>
    </Janela>
  );
}

type Aba = "conteudo" | "copy" | "numeros" | "acoes" | "configurar";

function Titulo({ texto, extra }: { texto: string; extra?: React.ReactNode }) {
  return <p className="mb-2 flex items-center gap-2 text-[12.5px] font-semibold uppercase tracking-[0.06em] text-[#4A5057]">{texto}{extra}</p>;
}
function Aviso({ texto }: { texto: string }) {
  return <p className="rounded-xl bg-white/70 px-3 py-2.5 text-[13.5px] text-[#4A5057]">{texto}</p>;
}
function Esqueleto({ n, grade }: { n: number; grade?: boolean }) {
  return <div className={grade ? "grid grid-cols-3 gap-2.5 sm:grid-cols-6" : "grid grid-cols-1 gap-2 md:grid-cols-2"}>{Array.from({ length: n }, (_, i) => <div key={i} className={`animate-pulse rounded-2xl bg-[#E9ECEF] ${grade ? "aspect-square" : "h-16"}`} />)}</div>;
}
function Resumo({ e, def }: { e: EtapaDoMapa; def: string }) {
  const linhas = [["Etapa", def], ["Preço", e.preco || "—"], ["Canal", e.canal || "—"], ["Ferramenta", e.ferramenta || "—"]];
  return (
    <div className="rounded-2xl border border-[#E4E7EA] bg-white/80 p-4">
      {e.legenda ? <p className="mb-2 text-[14px] leading-relaxed text-[#2B2F33]">{e.legenda}</p> : null}
      <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[13px]">
        {linhas.map(([k, v]) => <div key={k} className="contents"><dt className="text-[#4A5057]">{k}</dt><dd className="truncate text-right font-medium text-[#111]">{v}</dd></div>)}
      </dl>
    </div>
  );
}
function Saidas({ saidas, outras }: { saidas: SetaDoMapa[]; outras: EtapaDoMapa[] }) {
  const nome = (id: string) => (outras.find((o) => o.id === id) || { titulo: id }).titulo;
  return (
    <div className="rounded-2xl border border-[#E4E7EA] bg-white/80 p-4">
      <p className="mb-1.5 text-[12px] font-semibold uppercase tracking-[0.06em] text-[#4A5057]">Para onde vai</p>
      {saidas.length ? <ul className="space-y-1 text-[13.5px] text-[#2B2F33]">{saidas.map((s) => <li key={s.id} className="truncate">→ {nome(s.para)}{s.rotulo || s.valor ? <span className="text-[#4A5057]"> · {[s.rotulo, s.valor].filter(Boolean).join(" · ")}</span> : null}</li>)}</ul> : <p className="text-[13px] text-[#4A5057]">Nenhuma conexão. Arraste a bolinha verde do cartão até outra etapa.</p>}
    </div>
  );
}
function CopyAplicada({ copy, onGerar, grande }: { copy?: EtapaDoMapa["copy"]; onGerar: () => void; grande?: boolean }) {
  if (!copy) {
    return (
      <button type="button" onClick={onGerar} className={`flex w-full items-center gap-3 rounded-2xl border border-dashed border-[#B9A8EE] bg-[#F7F4FF] p-4 text-left hover:bg-[#F1ECFF] ${grande ? "min-h-[160px] justify-center" : ""}`} data-ir-para-copy="">
        <Sparkles className="h-5 w-5 shrink-0 text-[#5B3CC4]" aria-hidden="true" />
        <span><span className="block text-[14.5px] font-semibold text-[#2B2F33]">Gerar a copy desta etapa com IA</span><span className="text-[12.5px] text-[#4A5057]">Headline, bullets, CTA, e-mail, WhatsApp ou anúncio, com o contexto do funil.</span></span>
      </button>
    );
  }
  return (
    <div className="rounded-2xl border border-[#E4E7EA] bg-white/85 p-4" data-copy-aplicada="">
      <div className="mb-2 flex items-center justify-between"><p className="text-[12px] font-semibold uppercase tracking-[0.06em] text-[#5B3CC4]">Copy do nó</p><button type="button" onClick={onGerar} className="text-[12.5px] font-medium text-[#5B3CC4] hover:underline">Editar / gerar de novo</button></div>
      {copy.headline ? <p className="text-[17px] font-semibold leading-snug text-[#111]">{copy.headline}</p> : null}
      {copy.bullets && copy.bullets.length ? <ul className="mt-2 list-disc space-y-0.5 pl-5 text-[14px] text-[#2B2F33]">{copy.bullets.map((b) => <li key={b}>{b}</li>)}</ul> : null}
      {copy.anuncio ? <p className="mt-2 whitespace-pre-wrap text-[14px] leading-relaxed text-[#2B2F33]">{copy.anuncio}</p> : null}
      {copy.email ? <p className="mt-2 whitespace-pre-wrap text-[14px] leading-relaxed text-[#2B2F33]">{copy.email}</p> : null}
      {copy.whatsapp && !copy.anuncio ? <p className="mt-2 whitespace-pre-wrap text-[14px] text-[#2B2F33]">{copy.whatsapp}</p> : null}
      {copy.cta ? <span className="mt-3 inline-flex rounded-full bg-[#111] px-4 py-1.5 text-[13px] font-semibold text-white">{copy.cta}</span> : null}
    </div>
  );
}
function Aparencia({ e, onMudar }: { e: EtapaDoMapa; onMudar: (p: Partial<EtapaDoMapa>) => void }) {
  return (
    <div className="mb-4" data-aparencia="">
      <span className={ROTULO}>Aparência no canvas</span>
      <div className="flex flex-wrap items-center gap-1.5">
        <button type="button" onClick={() => onMudar({ cor: null })} className={`h-8 rounded-full border px-2.5 text-[12px] ${!e.cor ? "border-[#111] font-semibold" : "border-[#D9DDE1]"}`}>Padrão</button>
        {CORES_LIVRES.map((c) => <button key={c.cor} type="button" aria-label={c.nome} title={c.nome} onClick={() => onMudar({ cor: c.cor })} className={`h-8 w-8 rounded-full border-2 ${e.cor === c.cor ? "border-[#111]" : "border-white shadow-sm"}`} style={{ background: `linear-gradient(135deg, ${c.fundo} 50%, ${c.cor} 50%)` }} />)}
      </div>
      <div className="mt-2 flex flex-wrap gap-1">
        {Object.entries(ICONES_LIVRES).map(([k, I]) => <button key={k} type="button" aria-label={k} title={k} onClick={() => onMudar({ icone: e.icone === k ? null : k })} className={`flex h-9 w-9 items-center justify-center rounded-xl ${e.icone === k ? "bg-[#111] text-white" : "text-[#2B2F33] hover:bg-[#EEF0F2]"}`}><I className="h-[18px] w-[18px]" aria-hidden="true" /></button>)}
      </div>
      <div className="mt-2 inline-flex rounded-full border border-[#E4E7EA] bg-white p-0.5" role="radiogroup" aria-label="Tamanho">
        {(["compacto", "normal", "grande"] as const).map((t) => <button key={t} type="button" role="radio" aria-checked={(e.tamanho || "normal") === t} onClick={() => onMudar({ tamanho: t === "normal" ? undefined : t })} className={`h-8 rounded-full px-3 text-[12.5px] capitalize ${(e.tamanho || "normal") === t ? "bg-[#111] font-semibold text-white" : "text-[#2B2F33]"}`}>{t}</button>)}
      </div>
    </div>
  );
}

function NumerosAoVivo({ e }: { e: EtapaDoMapa }) {
  const v = useNumerosAoVivo();
  const m = metricaAoVivo(e, v);
  if (!v || !m) return null;
  const vd = v.vendas;
  const vendas = vd && vd.estado !== "conectar" && ["checkout", "comprou", "obrigado", "whatsapp_recuperacao"].includes(e.tipo);
  return (
    <div className="mb-5" data-numeros-ao-vivo="">
      <Titulo texto="Ao vivo (atualiza a cada 60 s)" extra={v.buscando ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-label="Lendo" /> : <span className="h-2 w-2 animate-pulse rounded-full bg-[#00A500]" aria-hidden="true" />} />
      {m.fonte === "conectar" ? (
        <a href={m.conectar} className="flex items-center justify-between rounded-2xl border border-dashed border-[#B9BFC6] bg-white/70 px-4 py-3 text-[14px] text-[#2B2F33] hover:border-[#111]" data-conectar-fonte={m.rotulo}>
          <span><b>{m.rotulo}</b>: sem fonte no painel ainda. Conectar</span><ArrowUpRight className="h-4 w-4" aria-hidden="true" />
        </a>
      ) : vendas && vd ? (
        <Metricas lista={[
          { rotulo: "Compras aprovadas", valor: numeroNaTela(vd.compras), fonte: vd.gateways.join(", ") || "vendas" },
          { rotulo: "Receita", valor: vd.receita === null ? null : `R$ ${numeroNaTela(vd.receita, 2)}`, fonte: vd.gateways.join(", ") || "vendas" },
          { rotulo: "Pix/boleto gerados", valor: numeroNaTela(vd.pix + vd.boletos), fonte: vd.gateways.join(", ") || "vendas" },
          { rotulo: "Carrinhos abandonados", valor: numeroNaTela(vd.carrinhos), fonte: vd.gateways.join(", ") || "vendas" },
          { rotulo: "Reembolsos", valor: numeroNaTela(vd.reembolsos), fonte: vd.gateways.join(", ") || "vendas" },
          { rotulo: "Vendas lançadas (Mesa Ads)", valor: numeroNaTela(vd.manuais), fonte: "ads_sales" },
        ]} />
      ) : <Metricas lista={[m]} />}
    </div>
  );
}
