import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeft, Check, ChevronDown, ChevronRight, ChevronUp, Cloud, Loader2, PieChart, Plus, RefreshCw } from "lucide-react";
import { ehConflitoDeVersao, lerProjeto, salvarProjeto } from "@/lib/laboratorio/api";
import { textoDoErro } from "@/lib/mesa/api";
import { useSemRolagemDaPagina } from "@/lib/laboratorio/semRolagemDaPagina";
import { ETAPAS } from "../catalogo";
import { celulaLivre } from "../layout";
import { canvasDoMapa, mapaDoCanvas, nivelNoCaminho, trocarNivel } from "../persistencia";
import { filhoDeAnuncios, modeloPorId } from "../templates";
import { ofertaDoProduto, produtoDaAceleriq, produtosDaAceleriq } from "../dono";
import { lerContaDaAceleriq, lerCriativos, lerSitesDoDono, type AlvoDasFontes } from "../fontes";
import { ProvedorDeMiniaturas } from "../miniaturas";
import type { DonoDoMapa, EtapaDoMapa, MapaDoLab, NivelDoMapa, TipoDeEtapa, TomDaSeta } from "../tipos";
import QuadroDoMapa from "./QuadroDoMapa";
import PainelDaEtapa from "./PainelDaEtapa";
import PainelLateral from "./PainelLateral";

/**
 * Editor do mapa (canvas branco do Laboratório). Tela inteira: barra de cima
 * com voltar, breadcrumb dos canvas (pastas e subpastas), dono do produto e
 * estado do salvar; o canvas no meio; o painel à direita (etapa escolhida ou
 * a biblioteca/resumo). Salva sozinho em lab_projetos.canvas.
 */

interface Props {
  projetoId: string;
  clientes: { id: string; nome: string }[];
  onVoltar: () => void;
}

type Estado = "salvo" | "salvando" | "pendente" | "erro";

function remontar(mapa: MapaDoLab, oferta: MapaDoLab["oferta"] | null): NivelDoMapa {
  const modelo = modeloPorId(mapa.modelo);
  if (!modelo) return mapa.raiz;
  const novo = modelo.montar(oferta);
  // Mantém o que a pessoa já ligou (link, escolhas, imagem, estado) nas etapas de mesmo id.
  const antigas: Record<string, EtapaDoMapa> = {};
  for (const e of mapa.raiz.etapas) antigas[e.id] = e;
  return {
    ...novo,
    etapas: novo.etapas.map((e) => (antigas[e.id] ? { ...e, url: antigas[e.id].url, escolhas: antigas[e.id].escolhas, imagem: antigas[e.id].imagem, estado: antigas[e.id].estado } : e)),
    filhos: { ...novo.filhos, ...(mapa.raiz.filhos || {}) },
  };
}

export default function EditorDoMapa({ projetoId, clientes, onVoltar }: Props) {
  const consulta = useQuery({ queryKey: ["laboratorio", "projeto", projetoId, "mapa"], queryFn: () => lerProjeto(projetoId), staleTime: Infinity, refetchOnWindowFocus: false });
  const [mapa, setMapa] = useState<MapaDoLab | null>(null);
  const versao = useRef(0);
  const nome = useRef("");
  const [estado, setEstado] = useState<Estado>("salvo");
  const [caminho, setCaminho] = useState<string[]>([]);
  const [selecionada, setSelecionada] = useState<string | null>(null);
  const [lateral, setLateral] = useState<null | "etapas" | "resumo">(null);
  const [resumoAberto, setResumoAberto] = useState(true);
  useSemRolagemDaPagina(true);
  const sujo = useRef(false);

  useEffect(() => {
    if (!consulta.data || mapa) return;
    const m = mapaDoCanvas(consulta.data.projeto.canvas);
    versao.current = consulta.data.projeto.versao;
    nome.current = consulta.data.projeto.nome;
    if (m) setMapa(m);
  }, [consulta.data, mapa]);

  const salvar = useCallback(async (m: MapaDoLab) => {
    setEstado("salvando");
    try {
      const p = await salvarProjeto({ id: projetoId, nome: m.nome || nome.current, canvas: canvasDoMapa(m), versao: versao.current });
      versao.current = p.versao;
      sujo.current = false;
      setEstado("salvo");
    } catch (e) {
      setEstado("erro");
      toast.error(ehConflitoDeVersao(e) ? "Outra pessoa salvou este mapa antes. Recarregue para não perder nada." : textoDoErro(e, "Não consegui salvar o mapa agora."));
    }
  }, [projetoId]);

  // Salva sozinho 1,2 s depois da última mudança.
  useEffect(() => {
    if (!mapa || !sujo.current) return;
    setEstado("pendente");
    const id = window.setTimeout(() => salvar(mapa), 1200);
    return () => window.clearTimeout(id);
  }, [mapa, salvar]);

  const mudarMapa = (f: (m: MapaDoLab) => MapaDoLab) => {
    sujo.current = true;
    setMapa((m) => (m ? f(m) : m));
  };

  const nivel = mapa ? nivelNoCaminho(mapa.raiz, caminho) || mapa.raiz : null;
  const mudarNivel = (f: (n: NivelDoMapa) => NivelDoMapa) => mudarMapa((m) => {
    const atual = nivelNoCaminho(m.raiz, caminho) || m.raiz;
    return { ...m, raiz: trocarNivel(m.raiz, caminho, f(atual)) };
  });

  const titulosDoCaminho = useMemo(() => {
    if (!mapa) return [];
    const r: string[] = [];
    let n: NivelDoMapa | null = mapa.raiz;
    for (const id of caminho) {
      const e = n ? n.etapas.find((x) => x.id === id) : null;
      r.push(e ? e.titulo : id);
      n = n && n.filhos ? n.filhos[id] || null : null;
    }
    return r;
  }, [mapa, caminho]);

  const contaAceleriq = useQuery({ queryKey: ["lab-canvas", "conta-aceleriq"], queryFn: lerContaDaAceleriq, enabled: !!mapa && mapa.dono.tipo === "aceleriq", staleTime: Infinity });
  const clienteAceleriq = clientes.find((c) => /aceleriq/i.test(c.nome)) || null;
  const alvo: AlvoDasFontes = !mapa
    ? { clienteId: null, contaExternaId: null }
    : mapa.dono.tipo === "cliente"
      ? { clienteId: mapa.dono.clienteId, contaExternaId: null }
      : mapa.dono.tipo === "aceleriq"
        ? { clienteId: null, contaExternaId: contaAceleriq.data || null }
        : { clienteId: null, contaExternaId: null };
  const sitesDoDono = useQuery({ queryKey: ["lab-canvas", "sites", mapa?.dono.tipo === "cliente" ? mapa.dono.clienteId : null], queryFn: () => lerSitesDoDono(mapa && mapa.dono.tipo === "cliente" ? mapa.dono.clienteId : null), enabled: !!mapa && mapa.dono.tipo !== "livre", staleTime: 300_000 });
  const criativosDoDono = useQuery({ queryKey: ["lab-canvas", "criativos", alvo, null], queryFn: () => lerCriativos(alvo, null), enabled: !!(alvo.clienteId || alvo.contaExternaId), staleTime: 60_000 });
  const miniaturas = useMemo(() => ({
    siteSugerido: (sitesDoDono.data && sitesDoDono.data[0] && sitesDoDono.data[0].url) || (mapa && mapa.dono.tipo !== "cliente" ? "https://aceleriq.com" : null),
    criativos: (criativosDoDono.data || []).map((c) => c.miniatura).filter((x): x is string => !!x).slice(0, 6),
  }), [sitesDoDono.data, criativosDoDono.data, mapa]);
  const clienteDaAgenda = mapa && mapa.dono.tipo === "cliente" ? mapa.dono.clienteId : mapa && mapa.dono.tipo === "aceleriq" ? clienteAceleriq?.id || null : null;

  const abrir = (id: string) => {
    if (!nivel) return;
    const e = nivel.etapas.find((x) => x.id === id);
    if (!e) return;
    if (!(nivel.filhos && nivel.filhos[id])) {
      if (!ETAPAS[e.tipo].abreFilho) return;
      mudarNivel((n) => ({ ...n, filhos: { ...(n.filhos || {}), [id]: filhoDeAnuncios(id) } }));
    }
    setSelecionada(null);
    setCaminho((c) => [...c, id]);
  };

  const adicionar = (tipo: TipoDeEtapa) => {
    if (!nivel) return;
    const id = `${tipo}_${Date.now().toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`;
    const cel = celulaLivre(nivel, nivel.etapas.length ? Math.max(...nivel.etapas.map((e) => e.coluna)) : 0);
    const def = ETAPAS[tipo];
    const nova: EtapaDoMapa = { id, tipo, titulo: def.rotulo, coluna: cel.coluna, linha: cel.linha, canal: def.canal, ferramenta: def.ferramenta, motor: def.motor, metricas: [{ rotulo: "Pessoas", valor: null, fonte: "sem fonte" }] };
    mudarNivel((n) => ({ ...n, etapas: [...n.etapas, nova] }));
    setSelecionada(id);
    setLateral(null);
  };

  const mudarDono = (valor: string) => {
    if (!mapa) return;
    let dono: DonoDoMapa = { tipo: "livre" };
    let oferta = mapa.oferta;
    if (valor.startsWith("aceleriq:")) {
      const id = valor.slice(9);
      dono = { tipo: "aceleriq", produtoId: id };
      oferta = ofertaDoProduto(produtoDaAceleriq(id)) || mapa.oferta;
    } else if (valor.startsWith("cliente:")) {
      const id = valor.slice(8);
      dono = { tipo: "cliente", clienteId: id, nome: (clientes.find((c) => c.id === id) || { nome: "Cliente" }).nome };
    }
    mudarMapa((m) => {
      const base = { ...m, dono, oferta };
      return dono.tipo === "aceleriq" ? { ...base, raiz: remontar(base, oferta) } : base;
    });
    setCaminho([]);
    setSelecionada(null);
    if (dono.tipo === "aceleriq") toast.success("Canvas preenchido com objetivo, produto, preço e entregas do produto.");
  };

  if (consulta.isLoading || (consulta.data && !mapa && mapaDoCanvas(consulta.data.projeto.canvas))) {
    return <div className="flex h-[70vh] items-center justify-center bg-white text-[#6B7178]"><Loader2 className="mr-2 h-5 w-5 animate-spin" /> Abrindo o mapa…</div>;
  }
  if (consulta.error || !mapa || !nivel) {
    return (
      <div className="flex h-[70vh] flex-col items-center justify-center gap-3 bg-white text-[#3D4247]">
        <p>{consulta.error ? textoDoErro(consulta.error, "Não consegui abrir o mapa.") : "Este projeto não é um mapa no formato novo."}</p>
        <button type="button" onClick={onVoltar} className="rounded-full bg-[#111] px-4 py-2 text-[13px] font-semibold text-white">Voltar</button>
      </div>
    );
  }

  const etapa = selecionada ? nivel.etapas.find((e) => e.id === selecionada) || null : null;
  const valorDoDono = mapa.dono.tipo === "aceleriq" ? `aceleriq:${mapa.dono.produtoId || ""}` : mapa.dono.tipo === "cliente" ? `cliente:${mapa.dono.clienteId}` : "livre";
  const EstadoIcone = estado === "salvando" ? Loader2 : estado === "salvo" ? Check : estado === "erro" ? RefreshCw : Cloud;

  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-white text-[#111]" style={{ paddingTop: "env(safe-area-inset-top)" }} data-editor-do-mapa="" data-nivel={caminho.join("/") || "raiz"}>
      <header className="flex min-h-[52px] flex-wrap items-center gap-x-3 gap-y-1 border-b border-[#EEF0F2] px-3 py-1.5 sm:px-4" data-barra-do-editor="">
        <button type="button" onClick={caminho.length ? () => { setCaminho((c) => c.slice(0, -1)); setSelecionada(null); } : onVoltar} className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-[#F1F3F5]" aria-label={caminho.length ? "Voltar um nível" : "Voltar ao Laboratório"}>
          <ArrowLeft className="h-5 w-5" />
        </button>
        <nav className="flex min-w-0 flex-1 items-center gap-1 text-[14px]" aria-label="Caminho dos canvas" data-breadcrumb="">
          <button type="button" onClick={() => { setCaminho([]); setSelecionada(null); }} className={`truncate rounded-full px-2.5 py-1 ${caminho.length ? "text-[#6B7178] hover:bg-[#F1F3F5]" : "font-semibold text-[#111]"}`}>
            {mapa.nome}
          </button>
          {titulosDoCaminho.map((t, i) => (
            <span key={`${t}-${i}`} className="flex min-w-0 items-center gap-1">
              <ChevronRight className="h-4 w-4 shrink-0 text-[#B0B6BC]" aria-hidden="true" />
              <button type="button" onClick={() => { setCaminho((c) => c.slice(0, i + 1)); setSelecionada(null); }} className={`truncate rounded-full px-2.5 py-1 ${i === titulosDoCaminho.length - 1 ? "font-semibold text-[#111]" : "text-[#6B7178] hover:bg-[#F1F3F5]"}`}>
                {t}
              </button>
            </span>
          ))}
        </nav>
        <label className="flex items-center gap-2 rounded-full border border-[#E4E7EA] py-1 pl-3 pr-1 text-[12.5px] text-[#6B7178]" title="Dono do produto: com a Aceleriq, o canvas se preenche com objetivo, produto, preço e entregas">
          Dono
          <select value={valorDoDono} onChange={(e) => mudarDono(e.target.value)} className="max-w-[220px] rounded-full bg-[#F6F7F8] px-2 py-1.5 text-[13px] font-medium text-[#111] outline-none" aria-label="Dono do produto" data-dono="">
            <optgroup label="Aceleriq">
              {produtosDaAceleriq().map((p) => <option key={p.produto.id} value={`aceleriq:${p.produto.id}`}>Aceleriq · {p.produto.nome}</option>)}
            </optgroup>
            <optgroup label="Clientes">
              {clientes.map((c) => <option key={c.id} value={`cliente:${c.id}`}>{c.nome}</option>)}
            </optgroup>
            <option value="livre">Livre</option>
          </select>
        </label>
        <span className="flex items-center gap-1.5 px-2 text-[12px] text-[#6B7178]" aria-live="polite" data-estado-do-salvar={estado}>
          <EstadoIcone className={`h-4 w-4 ${estado === "salvando" ? "animate-spin" : ""} ${estado === "erro" ? "text-[#B4231A]" : ""}`} aria-hidden="true" />
          {estado === "salvo" ? "Salvo" : estado === "salvando" ? "Salvando" : estado === "erro" ? "Não salvou" : "Alterado"}
        </span>
        <button type="button" onClick={() => { setLateral("etapas"); setSelecionada(null); }} className="flex h-10 items-center gap-1.5 rounded-full bg-[#00A500] px-4 text-[13px] font-semibold text-white hover:bg-[#008F00]" data-abrir-biblioteca="">
          <Plus className="h-4 w-4" aria-hidden="true" /> Etapa
        </button>
        <button type="button" onClick={() => { setLateral("resumo"); setSelecionada(null); }} className="flex h-10 items-center gap-1.5 rounded-full border border-[#E4E7EA] px-3.5 text-[13px] font-medium text-[#111] hover:bg-[#F6F7F8]" data-abrir-resumo="">
          <PieChart className="h-4 w-4" aria-hidden="true" /> Resumo
        </button>
        <button type="button" onClick={() => setResumoAberto((v) => !v)} aria-pressed={resumoAberto} className="flex h-10 w-10 items-center justify-center rounded-full text-[#3D4247] hover:bg-[#F1F3F5]" aria-label={resumoAberto ? "Recolher a faixa de produto e números" : "Mostrar a faixa de produto e números"} title={resumoAberto ? "Recolher a faixa de produto e números" : "Mostrar produto, entrada e objetivo"} data-alternar-faixa="">
          {resumoAberto ? <ChevronUp className="h-5 w-5" /> : <ChevronDown className="h-5 w-5" />}
        </button>
        {resumoAberto && ((nivel.chips && nivel.chips.length) || mapa.oferta.produto) ? (
          <div className="order-last flex w-full flex-wrap items-baseline gap-x-5 gap-y-1 border-t border-[#F1F3F5] pt-1.5 text-[13.5px] text-[#3D4247]" data-resumo-do-topo="">
            {mapa.oferta.produto ? (
              <span data-oferta-do-mapa=""><span className="text-[#6B7178]">{mapa.dono.tipo === "aceleriq" ? "Produto da Aceleriq" : mapa.dono.tipo === "cliente" ? mapa.dono.nome : "Produto"}:</span> <b className="text-[#111]">{mapa.oferta.produto}</b>{mapa.oferta.preco ? <span> · {mapa.oferta.preco}</span> : null}</span>
            ) : null}
            {(nivel.chips || []).map((c) => (
              <span key={c.rotulo} title={`fonte: ${c.fonte}`}>
                <span className="text-[#6B7178]">{c.rotulo}:</span> <b className={c.valor ? "text-[#111]" : "font-normal italic text-[#9AA0A6]"}>{c.valor ?? "sem dado"}</b>
                {c.fonte === "exemplo" ? <span className="ml-1 text-[11px] font-medium text-[#5A9A5A]">ex.</span> : null}
              </span>
            ))}
          </div>
        ) : null}
      </header>
      <div className="relative min-h-0 flex-1">
        <ProvedorDeMiniaturas value={miniaturas}>
        <QuadroDoMapa
          nivel={nivel}
          selecionada={selecionada}
          onClicar={(id) => { setLateral(null); setSelecionada(id); }}
          onAbrirCanvas={abrir}
          onFundo={() => setSelecionada(null)}
          onMover={(novas) => mudarNivel((n) => ({ ...n, etapas: n.etapas.map((e) => (novas[e.id] ? { ...e, x: novas[e.id].x, y: novas[e.id].y } : e)) }))}
          chaveDoAjuste={caminho.join("/")}
        />
        </ProvedorDeMiniaturas>
        {etapa ? (
            <PainelDaEtapa
              etapa={etapa}
              temFilho={!!(nivel.filhos && nivel.filhos[etapa.id]) || !!ETAPAS[etapa.tipo].abreFilho}
              alvo={alvo}
              clienteDaAgenda={clienteDaAgenda}
              clienteDaMesa={mapa.dono.tipo === "cliente" ? mapa.dono.clienteId : clienteAceleriq?.id || null}
              onMudar={(nova) => mudarNivel((n) => ({ ...n, etapas: n.etapas.map((e) => (e.id === nova.id ? nova : e)) }))}
              onRemover={() => { mudarNivel((n) => ({ ...n, etapas: n.etapas.filter((e) => e.id !== etapa.id), setas: n.setas.filter((s) => s.de !== etapa.id && s.para !== etapa.id) })); setSelecionada(null); }}
              onAbrir={() => abrir(etapa.id)}
              onFechar={() => setSelecionada(null)}
              outras={nivel.etapas.filter((e) => e.id !== etapa.id)}
              saidas={nivel.setas.filter((s) => s.de === etapa.id)}
              onLigar={(para: string, rotulo: string, tom: TomDaSeta) => mudarNivel((n) => (n.setas.some((s) => s.de === etapa.id && s.para === para) ? n : { ...n, setas: [...n.setas, { id: `${etapa.id}__${para}`, de: etapa.id, para, rotulo: rotulo || undefined, tom }] }))}
              onDesligar={(sid) => mudarNivel((n) => ({ ...n, setas: n.setas.filter((s) => s.id !== sid) }))}
            />
        ) : null}
        {lateral ? <PainelLateral mapa={mapa} abaInicial={lateral} onAdicionar={adicionar} onFechar={() => setLateral(null)} /> : null}
      </div>
    </div>
  );
}
