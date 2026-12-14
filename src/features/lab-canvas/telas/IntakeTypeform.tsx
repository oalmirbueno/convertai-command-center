import { modeloSugerido, ofertaDoProduto, produtoDaAceleriq, produtosDaAceleriq } from "../dono";
import { rotuloDoPreco } from "@/features/funis-vendas/data/preco";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, ArrowRight, Building2, Check, Loader2, Search, Sparkles, User, X } from "lucide-react";
import { criarProjeto } from "@/lib/laboratorio/api";
import { textoDoErro } from "@/lib/mesa/api";
import { ETAPAS } from "../catalogo";
import { canvasDoMapa } from "../persistencia";
import { CANAIS_DO_INTAKE, aplicarCanais, modeloPorId } from "../templates";
import type { DonoDoMapa, MapaDoLab, OfertaDoMapa, TipoDeEtapa, TipoDoMapa } from "../tipos";
import { OFERTAS_DA_ENTRADA_V4, mapaDaEntradaV4, ofertaDoMapaV4 } from "../entrada-v4";
import { JORNADAS_V4, rotaV4 } from "@/lib/comercial/rotasV4";
import GaleriaDeModelos from "./GaleriaDeModelos";

/**
 * Intake estilo Typeform: uma pergunta por tela, branco, letra grande, Enter
 * segue. Substitui o formulário longo "Antes de montar". No fim monta o canvas
 * pelo modelo (sem custo) e grava em lab_projetos.canvas.
 */

interface Props {
  pedido: string;
  modeloInicial: string | null;
  clientes: { id: string; nome: string }[];
  onCancelar: () => void;
  onPronto: (projetoId: string) => void;
  /** Leva E: em que aba o mapa vai aparecer (dá para trocar aqui e depois, no editor). */
  tipoInicial?: TipoDoMapa;
}

type TipoDeDono = "aceleriq" | "cliente" | "livre";

const LETRAS = "ABCDEFGHIJ";
const CAMPO = "w-full border-0 border-b-2 border-[#D9DDE1] bg-transparent px-0 py-3 text-[22px] text-[#111] outline-none placeholder:text-[#B0B6BC] focus:border-[#111] sm:text-[26px]";

function Opcao({ letra, ativo, onClick, children, sub }: { letra: string; ativo: boolean; onClick: () => void; children: React.ReactNode; sub?: string }) {
  return (
    <button type="button" onClick={onClick} className={`flex w-full items-center gap-3 rounded-2xl border px-5 py-4 text-left transition ${ativo ? "border-[#00A500] bg-[#F1FBF1] ring-2 ring-[#00A500]/40" : "border-[#E4E7EA] bg-white hover:border-[#B0B6BC]"}`} aria-pressed={ativo}>
      <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border text-[12px] font-semibold ${ativo ? "border-[#111] bg-[#111] text-white" : "border-[#D9DDE1] text-[#5B6168]"}`}>{ativo ? <Check className="h-4 w-4" /> : letra}</span>
      <span className="min-w-0">
        <span className="block text-[18px] font-medium text-[#111] sm:text-[19px]">{children}</span>
        {sub ? <span className="block truncate text-[14.5px] text-[#6B7178]">{sub}</span> : null}
      </span>
    </button>
  );
}

export default function IntakeTypeform({ pedido, modeloInicial, clientes, onCancelar, onPronto, tipoInicial = "funil" }: Props) {
  const [passo, setPasso] = useState(0);
  const [tipoDoMapa, setTipoDoMapa] = useState<TipoDoMapa>(tipoInicial);
  const [tipoDono, setTipoDono] = useState<TipoDeDono | null>(null);
  // Agência: a rota V4 (oferta + ângulo) substitui a lista antiga de produtos nos funis NOVOS.
  const [rotaId, setRotaId] = useState<string | null>(null);
  const [clienteId, setClienteId] = useState<string>("");
  const [produtoLivre, setProdutoLivre] = useState("");
  const [precoLivre, setPrecoLivre] = useState("");
  const [modelo, setModelo] = useState<string | null>(modeloInicial);
  const [canais, setCanais] = useState<TipoDeEtapa[]>(["anuncio", "organico"]);
  const [contexto, setContexto] = useState(pedido);
  const [criando, setCriando] = useState(false);

  const [produtoId, setProdutoId] = useState<string | null>(null);
  const [busca, setBusca] = useState("");
  const detalhe = tipoDono === "aceleriq" ? produtoDaAceleriq(produtoId) : null;
  const produtos = produtosDaAceleriq().filter((p) => !busca || p.produto.nome.toLowerCase().includes(busca.toLowerCase()));
  const funilDaCasa = tipoDono === "aceleriq" && tipoDoMapa === "funil";
  const rota = funilDaCasa ? rotaV4(rotaId) : null;
  const oferta: OfertaDoMapa | null = useMemo(() => {
    if (funilDaCasa) return rota ? ofertaDoMapaV4(rota.oferta) : null;
    if (tipoDono === "aceleriq") return ofertaDoProduto(detalhe);
    if (produtoLivre.trim()) return { objetivo: null, produto: produtoLivre.trim(), preco: precoLivre.trim() || null, entregas: [] };
    return null;
  }, [tipoDono, funilDaCasa, detalhe, rota, produtoLivre, precoLivre]);
  const sugerido = tipoDono === "aceleriq" ? modeloSugerido(detalhe) : null;

  const PASSOS = 6;
  const podeSeguir = [
    !!tipoDono,
    funilDaCasa ? !!rota : tipoDono === "aceleriq" ? !!produtoId : tipoDono === "cliente" ? !!clienteId : true,
    funilDaCasa ? !!rota : !!modelo,
    true,
    true,
    true,
  ][passo];

  const seguir = () => {
    if (!podeSeguir) return;
    if (passo < PASSOS - 1) setPasso(passo + 1);
  };
  const voltar = () => (passo === 0 ? onCancelar() : setPasso(passo - 1));

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      const alvo = e.target as HTMLElement;
      if (e.key === "Escape") onCancelar();
      if (e.key === "Enter" && !e.shiftKey && alvo.tagName !== "TEXTAREA" && alvo.tagName !== "SELECT") {
        e.preventDefault();
        if (passo === PASSOS - 1) montar();
        else seguir();
      }
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  });

  async function montar() {
    if (criando) return;
    if (funilDaCasa) {
      const v4 = rota ? mapaDaEntradaV4(rota.id, { tipo: tipoDoMapa, contexto }) : null;
      if (!v4) return;
      setCriando(true);
      try {
        const mapa: MapaDoLab = { ...v4, raiz: aplicarCanais(v4.raiz, canais) };
        const p = await criarProjeto({ nome: mapa.nome, client_id: null, contexto: contexto.slice(0, 8000), canvas: canvasDoMapa(mapa) });
        onPronto(p.id);
      } catch (e) {
        toast.error(textoDoErro(e, "Não consegui montar o canvas agora."));
        setCriando(false);
      }
      return;
    }
    if (!modelo) return;
    const m = modeloPorId(modelo);
    if (!m) return;
    setCriando(true);
    try {
      const dono: DonoDoMapa = tipoDono === "aceleriq" ? { tipo: "aceleriq", produtoId } : tipoDono === "cliente" ? { tipo: "cliente", clienteId, nome: (clientes.find((c) => c.id === clienteId) || { nome: "Cliente" }).nome } : { tipo: "livre" };
      const raiz = aplicarCanais(m.montar(oferta), canais);
      const nome = `${m.nome}${oferta && oferta.produto ? ` · ${oferta.produto}` : ""}`.slice(0, 110);
      const mapa: MapaDoLab = { formato: "lab-canvas-v1", tipo: tipoDoMapa, modelo: m.id, nome, dono, oferta: oferta || { objetivo: null, produto: null, preco: null, entregas: [] }, respostas: { contexto: contexto.slice(0, 2000) }, raiz };
      const p = await criarProjeto({ nome, client_id: dono.tipo === "cliente" ? dono.clienteId : null, contexto: contexto.slice(0, 8000), canvas: canvasDoMapa(mapa) });
      onPronto(p.id);
    } catch (e) {
      toast.error(textoDoErro(e, "Não consegui montar o canvas agora."));
      setCriando(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[70] flex flex-col bg-white text-[#111]" role="dialog" aria-label="Montar com perguntas" data-intake="" data-passo={passo}>
      <div className="h-1 w-full bg-[#F1F3F5]">
        <div className="h-1 bg-[#00A500] transition-all" style={{ width: `${((passo + 1) / PASSOS) * 100}%` }} />
      </div>
      <div className="flex items-center justify-between px-4 py-3 sm:px-8">
        <span className="flex items-center gap-3">
          <span className="text-[13px] font-medium text-[#6B7178]">Laboratório · {passo + 1} de {PASSOS}</span>
          <span className="inline-flex rounded-full border border-[#E4E7EA] bg-white p-0.5" role="group" aria-label="Tipo do mapa" data-tipo-do-mapa-intake={tipoDoMapa}>
            {(["funil", "projeto"] as TipoDoMapa[]).map((t) => (
              <button key={t} type="button" aria-pressed={tipoDoMapa === t} onClick={() => { if (t !== tipoDoMapa && tipoDono === "aceleriq") setPasso(1); setTipoDoMapa(t); }} className={`h-8 rounded-full px-3 text-[13px] font-medium ${tipoDoMapa === t ? "bg-[#111] text-white" : "text-[#5B6168] hover:bg-[#F1F3F5]"}`} data-escolher-tipo={t}>
                {t === "funil" ? "Funil" : "Projeto"}
              </button>
            ))}
          </span>
        </span>
        <button type="button" onClick={onCancelar} className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-[#F1F3F5]" aria-label="Fechar">
          <X className="h-5 w-5" />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className={`mx-auto w-full px-5 pb-10 pt-[4vh] sm:px-8 ${passo === 2 ? "max-w-5xl" : "max-w-2xl"}`}>
          {passo === 0 ? (
            <section>
              <p className="mb-2 flex items-center gap-2 text-[14px] font-medium text-[#007A00]"><span className="rounded-md bg-[#00A500] px-1.5 text-white">1</span> →</p>
              <h2 className="text-[28px] font-semibold leading-tight tracking-[-0.01em] sm:text-[34px]">De quem é o produto?</h2>
              <p className="mb-6 mt-2 text-[16px] text-[#6B7178]">Com a Aceleriq, o canvas já vem com objetivo, produto, preço e entregas.</p>
              <div className="space-y-2.5">
                <Opcao letra="A" ativo={tipoDono === "aceleriq"} onClick={() => { setTipoDono("aceleriq"); setPasso(1); }} sub={tipoDoMapa === "funil" ? "Escolha a oferta e o ângulo" : "Produtos da agência"}>
                  <span className="inline-flex items-center gap-2"><Sparkles className="h-4 w-4" /> Aceleriq</span>
                </Opcao>
                <Opcao letra="B" ativo={tipoDono === "cliente"} onClick={() => { setTipoDono("cliente"); setPasso(1); }} sub="Usa a marca e a carteira do cliente">
                  <span className="inline-flex items-center gap-2"><Building2 className="h-4 w-4" /> Um cliente</span>
                </Opcao>
                <Opcao letra="C" ativo={tipoDono === "livre"} onClick={() => { setTipoDono("livre"); setPasso(1); }} sub="Ideia solta, sem dono ainda">
                  <span className="inline-flex items-center gap-2"><User className="h-4 w-4" /> Livre</span>
                </Opcao>
              </div>
            </section>
          ) : null}

          {passo === 1 && funilDaCasa ? (
            <section>
              <h2 className="text-[28px] font-semibold leading-tight sm:text-[32px]">Qual oferta e qual ângulo?</h2>
              <p className="mb-4 mt-2 text-[15px] text-[#6B7178]">A jornada e as etapas vêm da oferta. Funis antigos continuam como estão.</p>
              <div className="space-y-4" data-ofertas-v4="">
                {OFERTAS_DA_ENTRADA_V4.map((o, i) => (
                  <div key={o.id} data-oferta-v4={o.id}>
                    <p className="mb-1.5 text-[14px] font-semibold text-[#3D4247]">{LETRAS[i]} · {o.nome} <span className="font-normal text-[#6B7178]">· {JORNADAS_V4[o.jornada].nome} · {o.preco.rotulo}</span></p>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {o.angulos.map((a, k) => {
                        const id = `${o.id}.${a.id}`;
                        return (
                          <Opcao key={id} letra={`${LETRAS[i]}${k + 1}`} ativo={rotaId === id} onClick={() => setRotaId(id)}>
                            <span data-rota-v4={id}>{a.rotulo}</span>
                          </Opcao>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ) : null}
          {passo === 1 && tipoDono === "aceleriq" && !funilDaCasa ? (
            <section>
              <h2 className="text-[28px] font-semibold leading-tight sm:text-[34px]">Qual produto da Aceleriq?</h2>
              <label className="mb-4 mt-5 flex items-center gap-2 border-b-2 border-[#D9DDE1] py-2 focus-within:border-[#111]">
                <Search className="h-5 w-5 text-[#9AA0A6]" aria-hidden="true" />
                <input autoFocus className="w-full bg-transparent text-[18px] outline-none placeholder:text-[#B0B6BC]" placeholder="Buscar produto" value={busca} onChange={(e) => setBusca(e.target.value)} />
              </label>
              <div className="max-h-[min(52vh,calc(100dvh-470px))] space-y-2.5 overflow-y-auto pr-1">
                {produtos.map((p, i) => (
                  <Opcao key={p.produto.id} letra={LETRAS[i] || "•"} ativo={produtoId === p.produto.id} onClick={() => { setProdutoId(p.produto.id); setModelo((m) => m || modeloSugerido(p)); }} sub={`${p.ofertas[0] ? `${p.ofertas[0].nome} · ${rotuloDoPreco(p.ofertas[0].preco)}` : "sem oferta"}`}>
                    {p.produto.nome}
                  </Opcao>
                ))}
              </div>
            </section>
          ) : null}
          {passo === 1 && tipoDono === "aceleriq" ? (
            <section>
              {oferta ? (
                <div className="mt-5 rounded-[24px] border border-[#E4E7EA] bg-[#FAFAFB] p-4" data-previa-da-oferta="">
                  <p className="text-[12px] uppercase tracking-[0.08em] text-[#6B7178]">O canvas vai vir com</p>
                  <div className="mt-2 grid gap-2 sm:grid-cols-3">
                    <div><p className="text-[12px] text-[#6B7178]">Produto</p><p className="text-[15px] font-semibold">{oferta.produto}</p></div>
                    <div><p className="text-[12px] text-[#6B7178]">Preço</p><p className="text-[15px] font-semibold">{oferta.preco}</p></div>
                    <div className="sm:col-span-1"><p className="text-[12px] text-[#6B7178]">Objetivo</p><p className="line-clamp-2 text-[13px]">{oferta.objetivo || "sem dado"}</p></div>
                  </div>
                  {oferta.entregas.length ? <p className="mt-2 line-clamp-2 text-[12.5px] text-[#3D4247]">Entregas: {oferta.entregas.join(" · ")}</p> : null}
                </div>
              ) : null}
            </section>
          ) : null}

          {passo === 1 && tipoDono !== "aceleriq" ? (
            <section>
              <h2 className="text-[28px] font-semibold leading-tight sm:text-[34px]">{tipoDono === "cliente" ? "Qual cliente e qual produto?" : "Qual é o produto?"}</h2>
              <p className="mb-5 mt-2 text-[16px] text-[#6B7178]">O preço é opcional. Sem preço, o canvas usa valores marcados como exemplo.</p>
              {tipoDono === "cliente" ? (
                <select className={`${CAMPO} mb-4`} value={clienteId} onChange={(e) => setClienteId(e.target.value)} aria-label="Cliente" autoFocus>
                  <option value="">Escolha o cliente</option>
                  {clientes.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
                </select>
              ) : null}
              <input className={`${CAMPO} mb-4`} placeholder="Nome do produto" value={produtoLivre} onChange={(e) => setProdutoLivre(e.target.value)} autoFocus={tipoDono !== "cliente"} />
              <input className={CAMPO} placeholder="Preço (ex.: R$ 97)" value={precoLivre} onChange={(e) => setPrecoLivre(e.target.value)} />
            </section>
          ) : null}

          {passo === 2 && tipoDono === "aceleriq" && rota ? (
            <section data-jornada-v4={rota.jornada}>
              <h2 className="mb-1 text-[28px] font-semibold leading-tight sm:text-[32px]">Jornada de {JORNADAS_V4[rota.jornada].nome.toLowerCase()}</h2>
              <p className="mb-5 text-[15px] text-[#6B7178]">O canvas nasce com estas etapas, na ordem. Você ajusta tudo depois.</p>
              <ol className="space-y-2">
                {JORNADAS_V4[rota.jornada].etapas.map((e, i) => (
                  <li key={e} className="flex items-center gap-3 border-b border-border px-4 py-3 text-[15px]">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[#D9DDE1] text-[12px] font-semibold text-[#5B6168]">{i + 1}</span>
                    {e}
                  </li>
                ))}
              </ol>
            </section>
          ) : null}

          {passo === 2 && !funilDaCasa ? (
            <section>
              <h2 className="mb-1 text-[28px] font-semibold leading-tight sm:text-[34px]">Qual funil?</h2>
              <p className="mb-5 text-[16px] text-[#6B7178]">Modelos prontos. Você ajusta tudo no canvas depois.</p>
              <GaleriaDeModelos compacta destaque={modelo || sugerido} onEscolher={(m) => { setModelo(m.id); setPasso(3); }} />
            </section>
          ) : null}

          {passo === 3 ? (
            <section>
              <h2 className="text-[28px] font-semibold leading-tight sm:text-[34px]">Por onde entra o tráfego?</h2>
              <p className="mb-5 mt-2 text-[16px] text-[#6B7178]">Escolha um ou mais. Viram a primeira coluna do canvas.</p>
              <div className="grid gap-2 sm:grid-cols-2">
                {CANAIS_DO_INTAKE.map((t, i) => {
                  const d = ETAPAS[t];
                  const I = d.icone;
                  const ativo = canais.includes(t);
                  return (
                    <Opcao key={t} letra={LETRAS[i]} ativo={ativo} onClick={() => setCanais((c) => (ativo ? c.filter((x) => x !== t) : [...c, t]))}>
                      <span className="inline-flex items-center gap-2"><I className="h-4 w-4" style={{ color: d.cor }} /> {d.rotulo}</span>
                    </Opcao>
                  );
                })}
              </div>
            </section>
          ) : null}

          {passo === 4 ? (
            <section>
              <h2 className="text-[28px] font-semibold leading-tight sm:text-[34px]">Algo mais que o agente precisa saber?</h2>
              <p className="mb-5 mt-2 text-[16px] text-[#6B7178]">Público, promessa, prazo, o que não pode faltar. Fica no projeto para o agente do Lab usar nos ajustes.</p>
              <textarea autoFocus className="min-h-[160px] w-full rounded-2xl border border-[#E4E7EA] p-4 text-[17px] outline-none placeholder:text-[#B0B6BC] focus:border-[#111] focus:ring-2 focus:ring-[#00A500]/40" placeholder="Ex.: dono de clínica em Curitiba, foco em agenda cheia em 30 dias" value={contexto} onChange={(e) => setContexto(e.target.value)} />
            </section>
          ) : null}

          {passo === 5 ? (
            <section data-revisao-do-intake="">
              <h2 className="text-[28px] font-semibold leading-tight sm:text-[34px]">Tudo certo. Montar o canvas?</h2>
              <div className="mt-6 divide-y divide-[#EEF0F2] rounded-[24px] border border-[#E4E7EA]">
                {[
                  ["Dono", tipoDono === "aceleriq" ? `Aceleriq · ${rota?.rotulo || detalhe?.produto.nome || ""}` : tipoDono === "cliente" ? (clientes.find((c) => c.id === clienteId) || { nome: "Cliente" }).nome : "Livre"],
                  ["Produto", oferta?.produto || "sem produto (exemplo)"],
                  ["Preço", oferta?.preco || "valores de exemplo"],
                  ["Funil", funilDaCasa ? (rota ? `Jornada de ${JORNADAS_V4[rota.jornada].nome.toLowerCase()}` : "—") : modelo ? modeloPorId(modelo)?.nome : "—"],
                  ["Canais", canais.map((c) => ETAPAS[c].rotulo).join(", ") || "os do modelo"],
                ].map(([k, v]) => (
                  <div key={k} className="flex items-center justify-between gap-4 px-4 py-3 text-[15px]"><span className="text-[#6B7178]">{k}</span><span className="text-right font-medium">{v}</span></div>
                ))}
              </div>
              <button type="button" onClick={montar} disabled={criando} className="mt-6 inline-flex h-12 items-center gap-2 rounded-full bg-[#111] px-6 text-[16px] font-semibold text-white disabled:opacity-60" data-montar-canvas="">
                {criando ? <Loader2 className="h-5 w-5 animate-spin" /> : <Sparkles className="h-5 w-5" />} Montar o canvas
              </button>
              <p className="mt-3 text-[13px] text-[#6B7178]">Monta pelo modelo, sem custo. Nada é publicado e nenhum anúncio sobe.</p>
            </section>
          ) : null}
        </div>
      </div>

      <div className="flex items-center justify-between border-t border-[#EEF0F2] px-4 py-3 sm:px-8">
        <button type="button" onClick={voltar} className="inline-flex h-11 items-center gap-1.5 rounded-full px-4 text-[14px] text-[#3D4247] hover:bg-[#F1F3F5]">
          <ArrowLeft className="h-4 w-4" /> {passo === 0 ? "Cancelar" : "Voltar"}
        </button>
        {passo < PASSOS - 1 ? (
          <button type="button" onClick={seguir} disabled={!podeSeguir} className="inline-flex h-11 items-center gap-1.5 rounded-full bg-[#111] px-5 text-[14px] font-semibold text-white disabled:opacity-35" data-seguir="">
            OK <ArrowRight className="h-4 w-4" /> <span className="hidden text-[11px] font-normal text-white/60 sm:inline">Enter ↵</span>
          </button>
        ) : null}
      </div>
    </div>
  );
}
