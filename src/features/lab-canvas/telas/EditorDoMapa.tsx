import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeft, Check, ChevronDown, ChevronRight, ChevronUp, Cloud, Loader2, PieChart, Plus, Redo2, RefreshCw, StickyNote, Type, Undo2 } from "lucide-react";
import { ehConflitoDeVersao, lerProjeto, salvarProjeto } from "@/lib/laboratorio/api";
import { textoDoErro } from "@/lib/mesa/api";
import { useSemRolagemDaPagina } from "@/lib/laboratorio/semRolagemDaPagina";
import { ETAPAS } from "../catalogo";
import { celulaLivre } from "../layout";
import { canvasDoMapa, mapaDoCanvas, nivelNoCaminho, trocarNivel } from "../persistencia";
import { filhoDeAnuncios, modeloPorId } from "../templates";
import { ofertaDoProduto, produtoDaAceleriq, produtosDaAceleriq } from "../dono";
import { rotaV4 } from "@/lib/comercial/rotasV4";
import { lerContaDaAceleriq, lerCriativos, lerSitesDoDono, type AlvoDasFontes } from "../fontes";
import { capaLocalDa, lerCapasLocais } from "../capas-locais";
import { ProvedorDeMiniaturas } from "../miniaturas";
import { ContextoAoVivo, chipsAoVivo, useAoVivo, type AoVivo } from "../ao-vivo";
import { useFunilAoVivo } from "../funil-ao-vivo";
import type { DonoDoMapa, EtapaDoMapa, MapaDoLab, NivelDoMapa, TipoDeEtapa, TomDaSeta } from "../tipos";
import QuadroDoMapa from "./QuadroDoMapa";
import { organizarNivel } from "../notas";
import PainelDaEtapa from "./PainelDaEtapa";
import PainelLateral from "./PainelLateral";
import { useLinksDoCliente } from "@/lib/linksDoCliente";
import { nivelComLinksVivos, preencherComProduto, produtoDoMapa, propagarProduto } from "../ativos";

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

  // Desfazer/refazer (Ctrl+Z, Ctrl+Shift+Z / Ctrl+Y): pilha do mapa inteiro, mudanças seguidas
  // (digitação, arrasto) dentro de 400 ms viram um passo só.
  const mapaAtual = useRef<MapaDoLab | null>(null);
  mapaAtual.current = mapa;
  const historia = useRef<{ passado: MapaDoLab[]; futuro: MapaDoLab[]; ultimo: number }>({ passado: [], futuro: [], ultimo: 0 });
  const [, setPassos] = useState(0);
  const mudarMapa = (f: (m: MapaDoLab) => MapaDoLab) => {
    const atual = mapaAtual.current;
    if (!atual) return;
    const h = historia.current;
    const agora = Date.now();
    if (agora - h.ultimo > 400) { h.passado = [...h.passado.slice(-79), atual]; h.futuro = []; setPassos((x) => x + 1); }
    h.ultimo = agora;
    sujo.current = true;
    const novo = f(atual);
    mapaAtual.current = novo;
    setMapa(novo);
  };
  const desfazer = useCallback(() => {
    const h = historia.current;
    const atual = mapaAtual.current;
    if (!h.passado.length || !atual) return;
    const anterior = h.passado[h.passado.length - 1];
    h.passado = h.passado.slice(0, -1);
    h.futuro = [atual, ...h.futuro].slice(0, 80);
    h.ultimo = 0;
    sujo.current = true;
    mapaAtual.current = anterior;
    setMapa(anterior);
    setPassos((x) => x + 1);
  }, []);
  const refazer = useCallback(() => {
    const h = historia.current;
    const atual = mapaAtual.current;
    if (!h.futuro.length || !atual) return;
    const proximo = h.futuro[0];
    h.futuro = h.futuro.slice(1);
    h.passado = [...h.passado, atual].slice(-80);
    h.ultimo = 0;
    sujo.current = true;
    mapaAtual.current = proximo;
    setMapa(proximo);
    setPassos((x) => x + 1);
  }, []);
  useEffect(() => {
    const tecla = (ev: KeyboardEvent) => {
      const el = ev.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable)) return;
      if (!(ev.ctrlKey || ev.metaKey)) return;
      const k = ev.key.toLowerCase();
      if (k === "z" && !ev.shiftKey) { ev.preventDefault(); desfazer(); }
      else if ((k === "z" && ev.shiftKey) || k === "y") { ev.preventDefault(); refazer(); }
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [desfazer, refazer]);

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
  const consultaCapas = useQuery({ queryKey: ["lab-canvas", "capas-locais"], queryFn: lerCapasLocais, staleTime: Infinity });
  const capasLocais = useMemo(() => {
    const resultado: Record<string, { imagem: string; origem: string }> = {};
    // O nível aberto inclui também os canvas internos, sem misturar ids de outros níveis.
    for (const e of nivel?.etapas || []) {
      const capas = consultaCapas.data || [];
      const imagem = capaLocalDa(e, projetoId, capas);
      const capa = capas.find(c => c.projeto === projetoId && c.etapa === e.id && c.arquivo === e.escolhas?.arquivo && c.imagem === imagem);
      if (imagem && capa) resultado[e.id] = { imagem, origem: capa.origem };
    }
    return resultado;
  }, [nivel, projetoId, consultaCapas.data]);
  const miniaturas = useMemo(() => ({
    capasLocais,
    siteSugerido: (sitesDoDono.data && sitesDoDono.data[0] && sitesDoDono.data[0].url) || (mapa && mapa.dono.tipo !== "cliente" ? "https://aceleriq.com" : null),
    criativos: (criativosDoDono.data || []).map((c) => c.miniatura).filter((x): x is string => !!x).slice(0, 6),
  }), [sitesDoDono.data, criativosDoDono.data, mapa, capasLocais]);
  const clienteDaAgenda = mapa && mapa.dono.tipo === "cliente" ? mapa.dono.clienteId : mapa && mapa.dono.tipo === "aceleriq" ? clienteAceleriq?.id || null : null;
  // Leva C: os nós ligados a um ativo da base mostram o link de hoje (mudou no cadastro, muda aqui).
  const clienteDaIA = mapa ? (mapa.dono.tipo === "cliente" ? mapa.dono.clienteId : clienteAceleriq?.id || null) : null;
  const linksDaBase = useLinksDoCliente(clienteDaIA);
  const nivelVisto = useMemo(() => (nivel ? nivelComLinksVivos(nivel, linksDaBase.links, linksDaBase.redes) : null), [nivel, linksDaBase.links, linksDaBase.redes]);
  // Números ao vivo (leitura, a cada 60 s): Mesa Ads, vendas do gateway, Agenda e WhatsApp.
  const aoVivo = useAoVivo({ alvo, clienteId: clienteDaAgenda, ehAceleriq: !!mapa && mapa.dono.tipo === "aceleriq" }, !!mapa && mapa.dono.tipo !== "livre");

  // INF-28: nós ao vivo (CRM, Rafael, n8n) só no primeiro nível dos mapas de funil. Leitura; o produto vem do grupo (lab_grupo_sementes).
  const funilAoVivo = useFunilAoVivo(projetoId, !!mapa && mapa.tipo !== "projeto" && mapa.dono.tipo !== "livre");
  const slugDoFunil = funilAoVivo.produto.estado === "ok" ? funilAoVivo.produto.dados : null;
  const produtoDoFunil = slugDoFunil ? produtoDaAceleriq(slugDoFunil) : null;
  const nomeDoProduto = produtoDoFunil ? produtoDoFunil.produto.nome.replace(/\s*\([^()]*\)\s*$/, "").trim() || produtoDoFunil.produto.nome : slugDoFunil || "";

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

  const novoId = (tipo: string) => `${tipo}_${Date.now().toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`;
  /** Onde nasce uma etapa nova: na grade, ou (se o nível já tem posições livres) à direita de tudo. */
  const lugarNovo = (n: NivelDoMapa): Pick<EtapaDoMapa, "coluna" | "linha" | "x" | "y"> => {
    const cel = celulaLivre(n, n.etapas.length ? Math.max(...n.etapas.map((e) => e.coluna)) : 0);
    const livres = n.etapas.filter((e) => typeof e.x === "number" && typeof e.y === "number");
    if (!livres.length) return cel;
    const x = Math.max(...livres.map((e) => e.x as number)) + 288;
    const y = Math.round(livres.reduce((a, e) => a + (e.y as number), 0) / livres.length / 16) * 16;
    return { ...cel, x: Math.round(x / 16) * 16, y };
  };
  const adicionar = (tipo: TipoDeEtapa) => {
    if (!nivel) return;
    const id = novoId(tipo);
    const def = ETAPAS[tipo];
    const crua: EtapaDoMapa = { id, tipo, titulo: def.rotulo, ...lugarNovo(nivel), canal: def.canal, ferramenta: def.ferramenta, motor: def.motor, metricas: [{ rotulo: "Pessoas", valor: null, fonte: "sem fonte" }] };
    // Leva D: nó novo herda o produto do mapa (página ou checkout já vêm da base).
    const pid = produtoDoMapa(nivel);
    const prod = pid ? linksDaBase.links.produtos.find((p) => p.id === pid) : null;
    const nova = prod ? preencherComProduto(crua, { id: prod.id, landing: prod.landing, checkout: prod.checkout }) : crua;
    mudarNivel((n) => ({ ...n, etapas: [...n.etapas, nova] }));
    setSelecionada(id);
    setLateral(null);
  };
  const adicionarNota = (variante: "nota" | "texto") => {
    if (!nivel) return;
    const id = novoId(variante);
    const nova: EtapaDoMapa = { id, tipo: "nota", variante, titulo: variante === "nota" ? "Nota" : "Texto", texto: variante === "nota" ? "Escreva aqui (duplo clique para editar)" : "Título da seção", ...lugarNovo(nivel) };
    mudarNivel((n) => ({ ...n, etapas: [...n.etapas, nova] }));
  };
  const apagarEtapas = (ids: string[]) => mudarNivel((n) => {
    const fora = new Set(ids);
    const filhos = { ...(n.filhos || {}) };
    for (const id of ids) delete filhos[id];
    const grupos = (n.grupos || []).map((g) => ({ ...g, ids: g.ids.filter((i) => !fora.has(i)) })).filter((g) => g.ids.length > 0);
    return { ...n, etapas: n.etapas.filter((e) => !fora.has(e.id)), setas: n.setas.filter((s) => !fora.has(s.de) && !fora.has(s.para)), filhos, grupos };
  });
  const duplicar = (ids: string[]) => mudarNivel((n) => {
    const copias = n.etapas.filter((e) => ids.includes(e.id)).map((e, i) => {
      const base = typeof e.x === "number" && typeof e.y === "number" ? { x: e.x + 48, y: e.y + 48 } : lugarNovo(n);
      return { ...e, id: novoId(e.tipo), titulo: `${e.titulo} (cópia)`.slice(0, 120), exemplo: false, ...base, ...(i ? {} : {}) };
    });
    return { ...n, etapas: [...n.etapas, ...copias] };
  });

  const mudarDono = (valor: string) => {
    if (!mapa || mapa.entradaV4) return;
    let dono: DonoDoMapa = { tipo: "livre" };
    let oferta = mapa.oferta;
    if (valor.startsWith("aceleriq:")) {
      const id = valor.slice(9);
      // A rota V4 do próprio mapa (sem produto antigo): nada muda.
      if (!id) return;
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

  const etapa = selecionada ? (nivelVisto || nivel).etapas.find((e) => e.id === selecionada) || null : null;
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
        <span className="inline-flex rounded-full border border-[#E4E7EA] p-0.5" role="group" aria-label="Tipo do mapa (em que aba aparece)" data-tipo-do-mapa={mapa.tipo === "projeto" ? "projeto" : "funil"}>
          {(["funil", "projeto"] as const).map((t) => (
            <button key={t} type="button" aria-pressed={(mapa.tipo === "projeto" ? "projeto" : "funil") === t} onClick={() => mudarMapa((m) => ({ ...m, tipo: t }))} className={`h-8 rounded-full px-3 text-[13px] font-medium ${(mapa.tipo === "projeto" ? "projeto" : "funil") === t ? "bg-[#111] text-white" : "text-[#5B6168] hover:bg-[#F1F3F5]"}`} data-trocar-tipo={t}>
              {t === "funil" ? "Funil" : "Projeto"}
            </button>
          ))}
        </span>
        <label className="flex items-center gap-2 rounded-full border border-[#E4E7EA] py-1 pl-3 pr-1 text-[12.5px] text-[#6B7178]" title="Dono do produto: com a Aceleriq, o canvas se preenche com objetivo, produto, preço e entregas">
          Dono
          <select disabled={!!mapa.entradaV4} value={valorDoDono} onChange={(e) => mudarDono(e.target.value)} className="max-w-[220px] rounded-full bg-[#F6F7F8] px-2 py-1.5 text-[13px] font-medium text-[#111] outline-none" aria-label="Dono do produto" data-dono="">
            <optgroup label="Aceleriq">
              {mapa.dono.tipo === "aceleriq" && !mapa.dono.produtoId ? <option value="aceleriq:">Aceleriq · {mapa.entradaV4 ? rotaV4(mapa.entradaV4.rota)?.rotulo || "Rota V4" : "sem produto"}</option> : null}
              {/* Mapa V4: os produtos antigos não aparecem (não se troca V4 por legado). Legados seguem com a lista. */}
              {mapa.entradaV4 ? null : produtosDaAceleriq().map((p) => <option key={p.produto.id} value={`aceleriq:${p.produto.id}`}>Aceleriq · {p.produto.nome}</option>)}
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
        <div className="flex items-center rounded-full border border-[#E4E7EA] p-0.5" role="group" aria-label="Desfazer e refazer">
          <button type="button" onClick={desfazer} disabled={!historia.current.passado.length} className="flex h-9 w-9 items-center justify-center rounded-full text-[#2B2F33] hover:bg-[#F1F3F5] disabled:opacity-35" aria-label="Desfazer (Ctrl+Z)" title="Desfazer (Ctrl+Z)" data-desfazer=""><Undo2 className="h-4 w-4" /></button>
          <button type="button" onClick={refazer} disabled={!historia.current.futuro.length} className="flex h-9 w-9 items-center justify-center rounded-full text-[#2B2F33] hover:bg-[#F1F3F5] disabled:opacity-35" aria-label="Refazer (Ctrl+Shift+Z)" title="Refazer (Ctrl+Shift+Z)" data-refazer=""><Redo2 className="h-4 w-4" /></button>
        </div>
        <button type="button" onClick={() => adicionarNota("nota")} className="flex h-10 items-center gap-1.5 rounded-full border border-[#E4E7EA] px-3 text-[13px] font-medium text-[#111] hover:bg-[#F6F7F8]" title="Nota livre no canvas" data-nova-nota=""><StickyNote className="h-4 w-4" aria-hidden="true" />Nota</button>
        <button type="button" onClick={() => adicionarNota("texto")} className="flex h-10 items-center gap-1.5 rounded-full border border-[#E4E7EA] px-3 text-[13px] font-medium text-[#111] hover:bg-[#F6F7F8]" title="Caixa de texto livre" data-novo-texto=""><Type className="h-4 w-4" aria-hidden="true" />Texto</button>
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
        {resumoAberto && mapa.dono.tipo !== "livre" ? <FaixaAoVivo v={aoVivo} /> : null}
      </header>
      <div className="relative min-h-0 flex-1">
        <ContextoAoVivo.Provider value={mapa.dono.tipo === "livre" ? null : aoVivo}>
        <ProvedorDeMiniaturas value={miniaturas}>
        <QuadroDoMapa
          contextoDoLink={{ clienteId: clienteDaIA, alvo, ehAceleriq: mapa.dono.tipo === "aceleriq", projetoId }}
          nivel={nivelVisto || nivel}
          funil={mapa.tipo !== "projeto" && mapa.dono.tipo !== "livre" && caminho.length === 0 ? { dados: funilAoVivo, produtoNome: nomeDoProduto, slug: slugDoFunil } : undefined}
          selecionada={selecionada}
          onClicar={(id) => { setLateral(null); setSelecionada(id); }}
          onAbrirCanvas={abrir}
          onFundo={() => setSelecionada(null)}
          onMover={(novas) => mudarNivel((n) => ({ ...n, etapas: n.etapas.map((e) => (novas[e.id] ? { ...e, x: novas[e.id].x, y: novas[e.id].y } : e)) }))}
          onLigar={(de, para) => mudarNivel((n) => (de === para || n.setas.some((s) => s.de === de && s.para === para) ? n : { ...n, setas: [...n.setas, { id: `${de}__${para}`, de, para, tom: "neutro" }] }))}
          onMudarSeta={(id, patch) => mudarNivel((n) => ({ ...n, setas: n.setas.map((s) => (s.id === id ? { ...s, ...patch } : s)) }))}
          onApagarSeta={(id) => mudarNivel((n) => ({ ...n, setas: n.setas.filter((s) => s.id !== id) }))}
          onMudarEtapas={(ids, patch) => mudarNivel((n) => ({ ...n, etapas: n.etapas.map((e) => (ids.includes(e.id) ? { ...e, ...patch } : e)) }))}
          onDuplicar={duplicar}
          onOrganizar={() => mudarNivel(organizarNivel)}
          onAgrupar={(ids) => mudarNivel((n) => {
            const fora = (n.grupos || []).map((g) => ({ ...g, ids: g.ids.filter((i) => !ids.includes(i)) })).filter((g) => g.ids.length > 0);
            return { ...n, grupos: [...fora, { id: novoId("grupo"), titulo: "Grupo", ids: [...ids] }] };
          })}
          onDesagrupar={(ids) => mudarNivel((n) => ({ ...n, grupos: (n.grupos || []).filter((g) => !ids.every((i) => g.ids.includes(i))) }))}
          onApagar={(ids) => { apagarEtapas(ids); if (selecionada && ids.includes(selecionada)) setSelecionada(null); }}
          onMudarGrupo={(id, patch) => mudarNivel((n) => ({ ...n, grupos: (n.grupos || []).map((g) => (g.id === id ? { ...g, ...patch } : g)) }))}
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
              onRemover={() => { apagarEtapas([etapa.id]); setSelecionada(null); }}
              mapa={mapa}
              clienteDaIA={clienteDaIA}
              onProduto={(p) => mudarNivel((n) => propagarProduto(n, etapa.id, p))}
              onAbrir={() => abrir(etapa.id)}
              onFechar={() => setSelecionada(null)}
              outras={nivel.etapas.filter((e) => e.id !== etapa.id)}
              saidas={nivel.setas.filter((s) => s.de === etapa.id)}
              onLigar={(para: string, rotulo: string, tom: TomDaSeta) => mudarNivel((n) => (n.setas.some((s) => s.de === etapa.id && s.para === para) ? n : { ...n, setas: [...n.setas, { id: `${etapa.id}__${para}`, de: etapa.id, para, rotulo: rotulo || undefined, tom }] }))}
              onDesligar={(sid) => mudarNivel((n) => ({ ...n, setas: n.setas.filter((s) => s.id !== sid) }))}
            />
        ) : null}
        </ContextoAoVivo.Provider>
        {lateral ? <PainelLateral mapa={mapa} abaInicial={lateral} onAdicionar={adicionar} onFechar={() => setLateral(null)} /> : null}
      </div>
    </div>
  );
}

function FaixaAoVivo({ v }: { v: AoVivo }) {
  const chips = chipsAoVivo(v);
  const hora = v.atualizado ? new Date(v.atualizado).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : null;
  return (
    <div className="order-last flex w-full items-center gap-x-4 gap-y-1 overflow-x-auto whitespace-nowrap pb-0.5 text-[13px] text-[#3D4247]" data-ao-vivo="">
      <span className="flex shrink-0 items-center gap-1.5 font-semibold text-[#007A00]">
        <span className={`h-2 w-2 rounded-full bg-[#00A500] ${v.buscando ? "animate-ping" : "animate-pulse"}`} aria-hidden="true" />
        Ao vivo{hora ? <span className="font-normal text-[#4A5057]">· {hora}</span> : null}
      </span>
      {v.carregando ? <span className="text-[#4A5057]">lendo as fontes…</span> : chips.map((c) => (
        c.fonte === "conectar"
          ? <a key={c.rotulo} href={c.conectar} className="shrink-0 rounded-full border border-dashed border-[#B9BFC6] px-2 py-0.5 text-[12.5px] text-[#3D4247] hover:border-[#111]" title="Sem fonte no painel ainda: abre a tela onde se conecta" data-conectar-fonte={c.rotulo}>{c.rotulo}: conectar</a>
          : <span key={c.rotulo} className="shrink-0" title={`fonte: ${c.fonte}`} data-chip-vivo={c.rotulo}><span className="text-[#4A5057]">{c.rotulo}:</span> <b className={c.valor && c.valor !== "sem dado" ? "text-[#111]" : "font-normal italic text-[#8A9097]"}>{c.valor ?? "sem dado"}</b></span>
      ))}
    </div>
  );
}
