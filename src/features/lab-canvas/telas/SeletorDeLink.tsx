import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRight, AtSign, Check, ChevronDown, Copy, Globe, Link2, Loader2, MessageCircle, Search, ShoppingCart, Users } from "lucide-react";
import { toast } from "sonner";
import { useLinksDoCliente, useSalvarLinks } from "@/lib/linksDoCliente";
import { urlValida } from "../../../../supabase/functions/mcp-server/modulos/links-do-cliente";
import { campoDaEtapa } from "../campos-de-link";
import { escolhaDaEtapa, escolhasComAtivo, linkDaEscolha, type ProdutoParaPreencher } from "../ativos";
import { useFontesDeLinks } from "../fontes-de-links";
import { categoriaDoLink, chaveDoLink, opcoesDoCampo, promoverParaBase, ROTULO_DA_ORIGEM, type CategoriaDoLink, type OpcaoDeLink, type OrigemDoLink } from "../opcoes-de-link";
import { useCaptura } from "../ganchos-de-captura";
import type { AlvoDasFontes } from "../fontes";
import type { EtapaDoMapa } from "../tipos";

/**
 * Leva D (t147u): UM seletor de link por nó (site, página, checkout, grupo, rede). Junta a base
 * do cliente e tudo que o painel já conhece (anúncios, perfil, sites da casa, outros mapas,
 * produtos da Aceleriq), com busca, miniatura e a origem de cada item. "Site da Aceleriq" e
 * "colar link" moram no mesmo seletor. Item detectado vira base com um clique.
 */

interface Props {
  etapa: EtapaDoMapa;
  clienteId: string | null;
  alvo: AlvoDasFontes;
  ehAceleriq: boolean;
  onMudar: (parcial: Partial<EtapaDoMapa>) => void;
  /** Escolheu um produto (página/checkout): o editor preenche os nós ligados que estão vazios. */
  onProduto?: (p: ProdutoParaPreencher) => void;
}

const dominio = (u: string) => u.replace(/^https?:\/\/(www\.)?/, "").replace(/\/+$/, "");

const ICONE: Record<CategoriaDoLink, typeof Globe> = { pagina: Globe, checkout: ShoppingCart, grupo: Users, whatsapp: MessageCircle, rede: AtSign };

function Miniatura({ op, captura }: { op: Pick<OpcaoDeLink, "link" | "categoria" | "miniatura">; captura: boolean }) {
  const quer = captura && !op.miniatura && (op.categoria === "pagina" || op.categoria === "checkout");
  const { src } = useCaptura(quer ? op.link : null, quer);
  const img = op.miniatura || src;
  const Icone = ICONE[op.categoria];
  return (
    <span className="flex h-9 w-12 shrink-0 items-center justify-center overflow-hidden rounded-md bg-white ring-1 ring-black/[0.06]" data-miniatura-do-link={img ? "imagem" : "icone"}>
      {img ? <img src={img} alt="" className="h-full w-full object-cover object-top" referrerPolicy="no-referrer" draggable={false} /> : <Icone className="h-4 w-4 text-[#6B7178]" aria-hidden="true" />}
    </span>
  );
}

function Origem({ origem }: { origem: OrigemDoLink }) {
  const base = origem === "base";
  return <span className={`ml-1.5 shrink-0 rounded-full px-1.5 text-[11px] font-medium ${base ? "bg-[#E8F7E8] text-[#007A00]" : "bg-[#EEF0F2] text-[#4A5057]"}`} data-origem-do-link={origem}>{ROTULO_DA_ORIGEM[origem]}</span>;
}

export default function SeletorDeLink({ etapa: e, clienteId, alvo, ehAceleriq, onMudar, onProduto }: Props) {
  const campo = campoDaEtapa(e.tipo);
  const { links, redes, carregando } = useLinksDoCliente(clienteId);
  const salvar = useSalvarLinks(clienteId);
  const [aberto, setAberto] = useState(false);
  const [busca, setBusca] = useState("");
  const [colado, setColado] = useState("");
  const [salvando, setSalvando] = useState<string | null>(null);
  const caixa = useRef<HTMLDivElement>(null);
  const { detectados, carregando: lendo } = useFontesDeLinks(clienteId, alvo, ehAceleriq, !!campo);

  useEffect(() => {
    if (!aberto) return;
    const fora = (ev: MouseEvent) => { if (caixa.current && !caixa.current.contains(ev.target as Node)) setAberto(false); };
    const esc = (ev: KeyboardEvent) => { if (ev.key === "Escape") { ev.stopPropagation(); setAberto(false); } };
    document.addEventListener("mousedown", fora);
    document.addEventListener("keydown", esc, true);
    return () => { document.removeEventListener("mousedown", fora); document.removeEventListener("keydown", esc, true); };
  }, [aberto]);

  const grupos = useMemo(() => (campo ? opcoesDoCampo(campo, links, redes, detectados, busca) : { daBase: [], detectadas: [], total: 0 }), [campo, links, redes, detectados, busca]);
  if (!campo) return null;

  const escolha = escolhaDaEtapa(e);
  const vivo = linkDaEscolha(escolha, links, redes);
  const url = urlValida(e.url || "");
  const todas = [...grupos.daBase, ...grupos.detectadas];
  const atual: OpcaoDeLink | null = escolha && vivo && vivo.link
    ? { chave: `base:${escolha.id}`, link: vivo.link, rotulo: vivo.rotulo, origem: "base", categoria: categoriaDoLink(vivo.link) }
    : url ? (todas.find((o) => chaveDoLink(o.link) === chaveDoLink(url)) || { chave: "atual", link: url, rotulo: dominio(url), origem: ((e.escolhas && e.escolhas.link_origem) as OrigemDoLink) || "colado", categoria: categoriaDoLink(url) }) : null;
  const atualNaBase = !!atual && (atual.origem === "base" || atual.origem === "conexao");

  const usar = (op: Pick<OpcaoDeLink, "link" | "origem" | "escolha" | "par">) => {
    if (op.escolha) {
      const esc = escolhasComAtivo(e, op.escolha);
      delete esc.link_origem;
      onMudar({ url: op.link, escolhas: esc });
    } else {
      onMudar({ url: op.link, escolhas: { ...escolhasComAtivo(e, null), link_origem: op.origem } });
    }
    if (onProduto && (campo.tipo === "pagina" || campo.tipo === "checkout")) {
      if (op.escolha && op.escolha.tipo === "produto") { const p = links.produtos.find((x) => x.id === op.escolha!.id); if (p) onProduto({ id: p.id, landing: p.landing, checkout: p.checkout }); }
      else if (op.par) onProduto({ landing: op.par.landing, checkout: op.par.checkout });
    }
    setAberto(false);
    setBusca("");
  };

  const salvarNaBase = async (op: Pick<OpcaoDeLink, "chave" | "link" | "rotulo" | "par">) => {
    const r = promoverParaBase(links, campo, op);
    if (!r) { toast.error("Link inválido."); return; }
    setSalvando(op.chave);
    try {
      await salvar(r.links);
      const esc = escolhasComAtivo(e, r.escolha);
      delete esc.link_origem;
      onMudar({ url: urlValida(op.link) || op.link, escolhas: esc });
      toast.success("Salvo na base do cliente. Todo nó passa a puxar daqui.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não deu para salvar na base.");
    } finally {
      setSalvando(null);
    }
  };

  const linkColado = urlValida(colado);
  const cadastro = clienteId ? `/clientes?client=${encodeURIComponent(clienteId)}&section=links` : "/clientes";
  const nada = !carregando && !lendo && grupos.total === 0;
  const contagem = grupos.daBase.length + grupos.detectadas.length;

  const linha = (op: OpcaoDeLink, i: number) => {
    const marcada = !!atual && chaveDoLink(atual.link) === chaveDoLink(op.link);
    return (
      <li key={op.chave} className="flex items-center" data-opcao-de-link={op.chave} data-origem={op.origem}>
        <button type="button" onClick={() => usar(op)} className={`flex min-w-0 flex-1 items-center rounded-lg px-2 py-1.5 text-left hover:bg-[#F3F5F6] ${marcada ? "bg-[#F1FBF1]" : ""}`}>
          <Miniatura op={op} captura={i < 6} />
          <span className="ml-2.5 min-w-0 flex-1">
            <span className="flex min-w-0 items-center"><span className="truncate text-[13px] font-semibold text-[#111]">{op.rotulo}</span><Origem origem={op.origem} /></span>
            <span className="block truncate text-[12px] text-[#4A5057]">{dominio(op.link)}</span>
          </span>
          {marcada ? <Check className="ml-2 h-4 w-4 shrink-0 text-[#00A500]" aria-label="escolhido" /> : null}
        </button>
        {op.podeSalvar && clienteId ? (
          <button type="button" onClick={() => void salvarNaBase(op)} disabled={salvando === op.chave} className="ml-1 shrink-0 rounded-full border border-[#D9DDE1] bg-white px-2 py-1 text-[11px] font-semibold text-[#007A00] hover:border-[#00A500] disabled:opacity-50" data-salvar-na-base={op.chave}>
            {salvando === op.chave ? "Salvando…" : "Salvar na base"}
          </button>
        ) : null}
      </li>
    );
  };

  return (
    <div ref={caixa} className="relative rounded-xl bg-[#F6F7F8] p-3" data-seletor-de-link={campo.tipo}>
      <div className="mb-2 flex items-center justify-between">
        <span className="flex items-center text-[13px] font-semibold text-[#2B2F33]"><Link2 className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />{campo.rotulo}</span>
        <a href={cadastro} className="text-[12px] font-semibold text-[#007A00] hover:underline" data-cadastrar-na-base="">{links.produtos.length || links.grupos.length || links.redes.length ? "Editar na base" : "Cadastrar na base"}</a>
      </div>

      <button type="button" onClick={() => setAberto((v) => !v)} className="flex h-14 w-full items-center rounded-xl border border-[#E4E7EA] bg-white px-2.5 text-left hover:border-[#9AA1A9] focus:outline-none focus:ring-2 focus:ring-[#00A500]/50" aria-expanded={aberto} aria-haspopup="listbox" data-abrir-seletor-de-link="">
        {atual ? (
          <>
            <Miniatura op={atual} captura />
            <span className="ml-2.5 min-w-0 flex-1">
              <span className="flex min-w-0 items-center"><span className="truncate text-[14px] font-semibold text-[#111]">{atual.rotulo}</span><Origem origem={atual.origem} /></span>
              <span className="block truncate text-[12px] text-[#4A5057]" data-link-escolhido="">{atual.link}</span>
            </span>
          </>
        ) : (
          <span className="min-w-0 flex-1 px-1 text-[14px] text-[#4A5057]">
            {carregando || lendo ? <span className="flex items-center"><Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden="true" />Procurando no painel…</span> : nada ? "Cole um link ou cadastre na base" : `Escolher (${contagem} encontrado${contagem === 1 ? "" : "s"} no painel)`}
          </span>
        )}
        <ChevronDown className={`ml-2 h-4 w-4 shrink-0 text-[#6B7178] transition-transform ${aberto ? "rotate-180" : ""}`} aria-hidden="true" />
      </button>

      {atual ? (
        <div className="mt-2 flex items-center justify-end">
          {!atualNaBase && clienteId ? <button type="button" onClick={() => void salvarNaBase(atual)} disabled={!!salvando} className="mr-auto rounded-full border border-[#D9DDE1] bg-white px-2.5 py-1 text-[12px] font-semibold text-[#007A00] hover:border-[#00A500] disabled:opacity-50" data-salvar-atual-na-base="">{salvando ? "Salvando…" : "Salvar na base"}</button> : null}
          <button type="button" className="rounded-lg p-1.5 text-[#4A5057] hover:bg-white" aria-label="Copiar o link" onClick={() => { void navigator.clipboard?.writeText(atual.link).then(() => toast.success("Link copiado")).catch(() => undefined); }}><Copy className="h-3.5 w-3.5" /></button>
          <a href={atual.link} target="_blank" rel="noopener noreferrer" className="ml-1 rounded-lg p-1.5 text-[#4A5057] hover:bg-white" aria-label="Abrir o link"><ArrowUpRight className="h-3.5 w-3.5" /></a>
        </div>
      ) : null}

      {aberto ? (
        <div className="absolute left-3 right-3 top-[92px] z-30 rounded-xl border border-[#E4E7EA] bg-white p-2 shadow-[0_18px_50px_-18px_rgba(17,17,17,.35)]" role="listbox" data-lista-de-links="">
          <label className="flex items-center rounded-lg border border-[#E4E7EA] px-2.5">
            <Search className="h-4 w-4 shrink-0 text-[#6B7178]" aria-hidden="true" />
            <input autoFocus value={busca} onChange={(v) => setBusca(v.target.value)} placeholder="Buscar por nome, domínio ou origem" className="h-10 min-w-0 flex-1 bg-transparent px-2 text-[14px] outline-none" data-busca-de-link="" aria-label="Buscar link" />
          </label>
          <div className="mt-1 max-h-[min(46dvh,380px)] overflow-y-auto overscroll-contain">
            {grupos.daBase.length ? (
              <>
                <p className="px-2 pb-1 pt-2 text-[12px] font-semibold text-[#4A5057]">Da base do cliente</p>
                <ul>{grupos.daBase.map((op, i) => linha(op, i))}</ul>
              </>
            ) : null}
            {grupos.detectadas.length ? (
              <>
                <p className="px-2 pb-1 pt-2 text-[12px] font-semibold text-[#4A5057]">Encontrados no painel</p>
                <ul>{grupos.detectadas.map((op, i) => linha(op, i + grupos.daBase.length))}</ul>
              </>
            ) : null}
            {lendo ? <p className="flex items-center px-2 py-2 text-[12px] text-[#4A5057]"><Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden="true" />Procurando mais fontes…</p> : null}
            {!grupos.daBase.length && !grupos.detectadas.length && !lendo ? (
              <p className="px-2 py-3 text-[13px] text-[#4A5057]" data-nada-encontrado="">{busca ? "Nada com essa busca." : "O painel ainda não conhece nenhum link deste tipo para este cliente. Cole abaixo ou cadastre na base."}</p>
            ) : null}
          </div>
          <div className="mt-1 border-t border-black/[0.06] px-1 pt-2">
            <p className="px-1 pb-1 text-[12px] font-semibold text-[#4A5057]">Colar link</p>
            <div className="flex items-center">
              <input value={colado} onChange={(v) => setColado(v.target.value)} onKeyDown={(k) => { if (k.key === "Enter" && linkColado) usar({ link: linkColado, origem: "colado" }); }} placeholder="aceleriq.com ou https://…" inputMode="url" className="h-10 min-w-0 flex-1 rounded-lg border border-[#E4E7EA] px-2.5 text-[14px] outline-none focus:border-[#111]" data-colar-link="" aria-label="Colar link" />
              <button type="button" disabled={!linkColado} onClick={() => linkColado && usar({ link: linkColado, origem: "colado" })} className="ml-1.5 h-10 rounded-lg bg-[#111] px-3 text-[13px] font-semibold text-white disabled:opacity-40" data-usar-link="">Usar</button>
              {clienteId ? <button type="button" disabled={!linkColado || !!salvando} onClick={() => linkColado && void salvarNaBase({ chave: "colado", link: linkColado, rotulo: dominio(linkColado) })} className="ml-1.5 h-10 rounded-lg border border-[#D9DDE1] px-3 text-[13px] font-semibold text-[#007A00] disabled:opacity-40" data-usar-e-salvar="">Usar e salvar na base</button> : null}
            </div>
            {colado && !linkColado ? <p className="mt-1 px-1 text-[12px] text-[#7A5600]">Não entendi este link. Use algo como aceleriq.com ou https://…</p> : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
