import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, FolderOpen, Globe, Megaphone, Trash2, X } from "lucide-react";
import { ETAPAS } from "../catalogo";
import { lerCampanhas, lerCriativos, lerGruposDeWhatsapp, lerPostsDaAgenda, lerResultados, lerSitesDoDono, sugerirLinks, numeroNaTela, type AlvoDasFontes } from "../fontes";
import type { EtapaDoMapa, MetricaDaEtapa, SetaDoMapa, TomDaSeta } from "../tipos";
import { useState } from "react";
import Janela from "./Janela";
import PreviaDoSite, { normalizarLink } from "./PreviaDoSite";

/**
 * Painel da etapa (à direita, por cima do canvas). Tudo que vem das mesas é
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

export default function PainelDaEtapa({ etapa: e, temFilho, alvo, clienteDaAgenda, clienteDaMesa, onMudar, onRemover, onAbrir, onFechar, outras, saidas, onLigar, onDesligar }: Props) {
  const def = ETAPAS[e.tipo];
  const Icone = def.icone;
  const mudar = (parcial: Partial<EtapaDoMapa>) => onMudar({ ...e, ...parcial });
  const escolher = (k: string, v: string) => mudar({ escolhas: { ...(e.escolhas || {}), [k]: v } });
  const temAlvo = !!(alvo.clienteId || alvo.contaExternaId);
  const ehAnuncio = ["anuncio", "facebook", "campanha", "conjunto", "publico", "remarketing", "resultado"].includes(e.tipo);
  const ehCriativo = e.tipo === "criativo";
  const ehWhats = e.tipo === "whatsapp_recuperacao" || e.tipo === "whatsapp_grupo";
  const campanhaEscolhida = (e.escolhas && e.escolhas.campanha) || null;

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
  const temPrincipal = !!def.previa || ehWhats || ehAnuncio || ehCriativo;
  const url = normalizarLink(e.url);
  const sugestoes = sugerirLinks(e, alvo.clienteId, sitesDoDono.data || []);
  const mesaAds = clienteDaMesa ? `/mesa-ads?client=${encodeURIComponent(clienteDaMesa)}` : "/mesa-ads";

  return (
    <Janela rotulo={e.titulo} onFechar={onFechar} larga={temPrincipal} dados={{ "data-painel-da-etapa": e.id }}>
      <div className="flex items-center gap-3 border-b border-[#EEF0F2] px-5 py-3.5">
        <span className="flex h-11 w-11 items-center justify-center rounded-2xl" style={{ background: def.fundo }}>
          <Icone className="h-5 w-5" style={{ color: def.cor }} aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[12.5px] uppercase tracking-[0.08em] text-[#6B7178]">{def.rotulo}</p>
          <p className="truncate text-[20px] font-semibold text-[#111]">{e.titulo}</p>
        </div>
        {temFilho ? (
          <button type="button" onClick={onAbrir} className="hidden h-10 items-center gap-2 rounded-full bg-[#111] px-4 text-[13px] font-semibold text-white hover:bg-[#2B2F33] sm:flex" data-abrir-filho="">
            <FolderOpen className="h-4 w-4" aria-hidden="true" /> Abrir o canvas de dentro
          </button>
        ) : null}
        <button type="button" onClick={onFechar} className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-[#F1F3F5]" aria-label="Fechar" data-fechar-janela="">
          <X className="h-5 w-5" />
        </button>
      </div>

      <div className={`grid min-h-0 flex-1 ${temPrincipal ? "lg:grid-cols-[minmax(0,1.7fr)_minmax(380px,1fr)]" : ""}`}>
        {temPrincipal ? (
          <div className="min-h-0 overflow-y-auto overscroll-contain border-[#EEF0F2] px-5 py-4 lg:border-r" data-coluna-principal="">
        {def.previa ? (
          <div className="mb-4" data-bloco-da-previa="">
            {url ? <PreviaDoSite url={url} /> : e.url ? <p className="rounded-xl bg-[#FFF6E5] px-3 py-2 text-[12.5px] text-[#8A6100]">Não entendi este link. Use algo como aceleriq.com ou https://…</p> : <div className="flex h-[220px] flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-[#D9DDE1] text-center text-[13px] text-[#6B7178]"><Globe className="h-6 w-6" aria-hidden="true" />Cole o link ao lado para ver a página aqui.</div>}
          </div>
        ) : null}

        {ehWhats ? (
          <div className="mb-4">
            <Campo rotulo="Número / grupo de WhatsApp">
              <select className={CAMPO} value={(e.escolhas && e.escolhas.whatsapp) || ""} onChange={(v) => escolher("whatsapp", v.target.value)}>
                <option value="">Escolha um dos que o painel já lista</option>
                {(grupos.data || []).map((g) => (
                  <option key={`${g.clienteId}:${g.destino}`} value={g.destino}>{g.destino}</option>
                ))}
              </select>
            </Campo>
            <Campo rotulo="Chat / roteiro da recuperação">
              <textarea className={`${CAMPO} min-h-[72px]`} value={(e.escolhas && e.escolhas.chat) || ""} onChange={(v) => escolher("chat", v.target.value)} placeholder="Ex.: 15 min após o abandono, lembrete com o link do checkout" />
            </Campo>
            <p className="text-[11.5px] text-[#6B7178]">Só anotação do mapa: nada é enviado daqui. {grupos.data && !grupos.data.length ? "O painel ainda não tem número ou grupo listado." : ""}</p>
          </div>
        ) : null}

        {ehAnuncio && e.tipo !== "resultado" ? (
          <div className="mb-4">
            <Campo rotulo="Campanha (Mesa Ads, leitura)">
              <select
                className={CAMPO}
                value={campanhaEscolhida || ""}
                onChange={(v) => {
                  const c = (campanhas.data || []).find((x) => x.campaignId === v.target.value);
                  mudar({ escolhas: { ...(e.escolhas || {}), campanha: v.target.value }, estado: c ? c.estado : null, titulo: e.tipo === "campanha" && c ? c.nome : e.titulo });
                }}
                disabled={!temAlvo}
              >
                <option value="">{temAlvo ? (campanhas.isLoading ? "Lendo campanhas…" : "Escolha uma campanha") : "Escolha o dono do mapa para ler as campanhas"}</option>
                {(campanhas.data || []).map((c) => (
                  <option key={c.id} value={c.campaignId}>{c.estado === "ACTIVE" ? "● " : ""}{c.nome} {c.estado ? `(${c.estado})` : ""}</option>
                ))}
              </select>
            </Campo>
            {campanhas.data && !campanhas.data.length ? <p className="-mt-2 mb-2 text-[12px] text-[#6B7178]">Nenhuma campanha lida para este dono.</p> : null}
          </div>
        ) : null}

        {ehCriativo ? (
          <div className="mb-4">
            <span className={ROTULO}>Criativo (puxado da Mesa Ads e da Agenda)</span>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
              {(criativos.data || []).slice(0, 24).map((c) => (
                <button
                  key={c.adId}
                  type="button"
                  onClick={() => mudar({ imagem: c.miniatura, titulo: c.nome.slice(0, 60), estado: c.estado, escolhas: { ...(e.escolhas || {}), anuncio: c.adId } })}
                  className={`overflow-hidden rounded-xl border text-left ${e.escolhas && e.escolhas.anuncio === c.adId ? "border-[#111] ring-2 ring-[#00A500]" : "border-[#E4E7EA]"}`}
                  title={c.nome}
                >
                  {c.miniatura ? <img src={c.miniatura} alt="" className="aspect-square w-full object-cover" loading="lazy" referrerPolicy="no-referrer" /> : <div className="aspect-square w-full bg-[#F1F3F5]" />}
                  <span className="block truncate px-1.5 py-1 text-[10.5px] text-[#3D4247]">{c.video ? "▶ " : ""}{c.nome}</span>
                </button>
              ))}
            </div>
            {(posts.data || []).length ? (
              <Campo rotulo="Ou um post da Agenda">
                <select className={CAMPO} value={(e.escolhas && e.escolhas.post) || ""} onChange={(v) => {
                  const p = (posts.data || []).find((x) => x.id === v.target.value);
                  mudar({ escolhas: { ...(e.escolhas || {}), post: v.target.value }, titulo: p ? p.titulo.slice(0, 60) : e.titulo });
                }}>
                  <option value="">Escolha um post</option>
                  {(posts.data || []).map((p) => (
                    <option key={p.id} value={p.id}>{p.titulo} {p.estado ? `· ${p.estado}` : ""}</option>
                  ))}
                </select>
              </Campo>
            ) : null}
            {!temAlvo ? <p className="text-[12px] text-[#6B7178]">Escolha o dono do mapa para puxar os criativos.</p> : criativos.data && !criativos.data.length ? <p className="text-[12px] text-[#6B7178]">Nenhum criativo lido para este dono.</p> : null}
          </div>
        ) : null}

        {ehAnuncio ? (
          <a href={mesaAds} className="mb-2 flex items-center justify-between rounded-2xl border border-[#E4E7EA] px-4 py-3 text-[13.5px] font-semibold text-[#111] hover:bg-[#F6F7F8]" data-acao-mesa-ads="">
            <span className="flex items-center gap-2"><Megaphone className="h-4 w-4" aria-hidden="true" /> Subir ou ajustar campanha na Mesa Ads</span>
            <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
          </a>
        ) : null}
        {ehAnuncio ? <p className="mb-4 text-[11.5px] text-[#6B7178]">Abre o fluxo da Mesa Ads, que já pede a aprovação. Daqui nada sobe nem muda verba.</p> : null}
          </div>
        ) : null}
        <div className="min-h-0 overflow-y-auto overscroll-contain px-5 py-4" data-coluna-de-detalhes="">
        {def.previa ? (
          <Campo rotulo={e.tipo === "pixel" ? "Link da página com o pixel" : "Link da página"}>
            <input className={CAMPO} value={e.url || ""} onChange={(v) => mudar({ url: v.target.value })} onBlur={() => { const n = normalizarLink(e.url); if (n && n !== e.url) mudar({ url: n }); }} onKeyDown={(k) => { if (k.key === "Enter") (k.target as HTMLInputElement).blur(); }} placeholder="aceleriq.com ou https://…" inputMode="url" data-campo-link="" />
            {sugestoes.length ? (
              <span className="mt-1.5 flex flex-wrap gap-1.5" data-sugestoes-de-link="">
                {sugestoes.map((g) => (
                  <button key={g.url} type="button" onClick={() => mudar({ url: g.url })} className="rounded-full border border-[#E4E7EA] px-2.5 py-1 text-[11.5px] text-[#3D4247] hover:border-[#00A500]">{g.rotulo}</button>
                ))}
              </span>
            ) : null}
          </Campo>
        ) : null}
        <Campo rotulo="Nome">
          <input className={CAMPO} value={e.titulo} onChange={(v) => mudar({ titulo: v.target.value })} />
        </Campo>
        <Campo rotulo="Legenda curta">
          <input className={CAMPO} value={e.legenda || ""} onChange={(v) => mudar({ legenda: v.target.value })} placeholder="O que acontece aqui" />
        </Campo>
        <div className="grid grid-cols-2 gap-2">
          <Campo rotulo="Preço">
            <input className={CAMPO} value={e.preco || ""} onChange={(v) => mudar({ preco: v.target.value || null, exemplo: false })} placeholder="sem preço" />
          </Campo>
          <Campo rotulo="Canal">
            <input className={CAMPO} value={e.canal || ""} onChange={(v) => mudar({ canal: v.target.value })} placeholder="—" />
          </Campo>
          <Campo rotulo="Ferramenta">
            <input className={CAMPO} value={e.ferramenta || ""} onChange={(v) => mudar({ ferramenta: v.target.value })} placeholder="—" />
          </Campo>
          <Campo rotulo="Motor / agente">
            <input className={CAMPO} value={e.motor || ""} onChange={(v) => mudar({ motor: v.target.value })} placeholder="—" />
          </Campo>
        </div>
        {e.exemplo && e.preco ? <p className="-mt-1 mb-3 rounded-xl bg-[#F1FBF1] px-3 py-2 text-[12px] text-[#007A00]">O preço {e.preco} é exemplo do modelo. Troque pelo real quando tiver.</p> : null}

        <Ligacoes outras={outras} saidas={saidas} onLigar={onLigar} onDesligar={onDesligar} />
        <div className="mb-4">
          <span className={ROTULO}>Números do fluxo (somente leitura)</span>
          <Metricas lista={metricasLidas && (e.tipo === "resultado" || e.tipo === "anuncio" || e.tipo === "campanha") ? metricasLidas : e.metricas && e.metricas.length ? e.metricas : [{ rotulo: "Pessoas", valor: null, fonte: "sem fonte" }]} />
          {r && r.ate ? <p className="mt-1.5 text-[11px] text-[#9AA0A6]">Último dia com dado: {r.ate.split("-").reverse().join("/")}. Gasto na moeda da conta.</p> : null}
        </div>

        </div>
      </div>

      <div className="flex items-center justify-between border-t border-[#EEF0F2] px-5 py-3">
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
