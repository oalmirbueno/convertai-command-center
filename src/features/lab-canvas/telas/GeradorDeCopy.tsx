import { useEffect, useMemo, useState } from "react";
import { Check, Loader2, RefreshCw, Sparkles, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { textoDoErro } from "@/lib/mesa/api";
import { estimarPreenchimento, preencherComIA, type CampoParaPreencher, type EstimativaDoPreenchimento } from "@/lib/mesa/preencherComIA";
import { ETAPAS } from "../catalogo";
import type { CopyDaEtapa, EtapaDoMapa, MapaDoLab } from "../tipos";

/**
 * Copy com IA dentro do nó (v4). Usa a função que o painel já tem (`preencher-ia`, papel
 * "documento"): sem chave nova, saldo da carteira de IA do dono, custo mostrado ANTES (estimar
 * não chama IA). Sem fontes pesadas (briefing/dossiê/web desligados): vai só o contexto do funil
 * (produto, preço, objetivo, entregas, a etapa e os vizinhos), para gastar o mínimo.
 * Nada é gravado no servidor: a pessoa edita e "Aplicar no nó" salva em etapa.copy (lab_projetos.canvas).
 */

type Peca = keyof Omit<CopyDaEtapa, "em" | "origem">;

const PECAS: Record<Peca, { rotulo: string; tipo: CampoParaPreencher["tipo"]; dica: string; maximo?: number }> = {
  headline: { rotulo: "Headline", tipo: "texto", dica: "Uma frase forte para o topo da página ou do anúncio.", maximo: 110 },
  bullets: { rotulo: "Bullets", tipo: "lista", dica: "3 a 5 benefícios curtos e concretos (sem inventar números).", maximo: 5 },
  cta: { rotulo: "CTA", tipo: "texto", dica: "Texto curto do botão.", maximo: 40 },
  anuncio: { rotulo: "Texto do anúncio", tipo: "texto_longo", dica: "Texto principal do anúncio de Meta: gancho, promessa e chamada.", maximo: 600 },
  email: { rotulo: "E-mail", tipo: "texto_longo", dica: "Assunto na primeira linha, depois o corpo curto.", maximo: 1500 },
  whatsapp: { rotulo: "Mensagem de WhatsApp", tipo: "texto_longo", dica: "Mensagem curta, tom de conversa, com o próximo passo.", maximo: 500 },
};

/** Peças que fazem sentido em cada etapa (todas podem ser ligadas à mão). */
function pecasDoTipo(e: EtapaDoMapa): Peca[] {
  const t = e.tipo;
  if (t.startsWith("email")) return ["email", "cta"];
  if (t.startsWith("whatsapp")) return ["whatsapp", "cta"];
  if (["anuncio", "facebook", "campanha", "conjunto", "criativo", "remarketing", "instagram", "organico", "tiktok", "youtube", "linkedin"].includes(t)) return ["anuncio", "headline", "cta"];
  if (ETAPAS[t].forma === "pagina") return ["headline", "bullets", "cta"];
  return ["headline", "cta"];
}

function contextoDoFunil(mapa: MapaDoLab, e: EtapaDoMapa, vizinhos: string[]): string {
  const o = mapa.oferta || ({} as MapaDoLab["oferta"]);
  const linhas = [
    `Funil: ${mapa.nome}`,
    o.produto ? `Produto: ${o.produto}` : "",
    o.preco ? `Preço: ${o.preco}` : "",
    o.objetivo ? `Objetivo do funil: ${o.objetivo}` : "",
    o.entregas && o.entregas.length ? `Entregas: ${o.entregas.slice(0, 8).join("; ")}` : "",
    mapa.dono.tipo === "cliente" ? `Dono do produto: ${mapa.dono.nome}` : mapa.dono.tipo === "aceleriq" ? "Dono do produto: Aceleriq" : "",
    ...Object.entries(mapa.respostas || {}).slice(0, 8).map(([k, v]) => (v ? `${k}: ${String(v).slice(0, 200)}` : "")),
    `Etapa: ${ETAPAS[e.tipo].rotulo} — ${e.titulo}${e.legenda ? ` (${e.legenda})` : ""}`,
    e.preco ? `Preço nesta etapa: ${e.preco}` : "",
    vizinhos.length ? `Vem de / vai para: ${vizinhos.join(", ")}` : "",
  ];
  return linhas.filter(Boolean).join("\n").slice(0, 3500);
}

const vazio = (v: unknown) => v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length);

interface Props {
  etapa: EtapaDoMapa;
  mapa: MapaDoLab;
  clienteId: string | null;
  vizinhos: string[];
  onAplicar: (copy: CopyDaEtapa) => void;
}

export default function GeradorDeCopy({ etapa, mapa, clienteId, vizinhos, onAplicar }: Props) {
  const [pecas, setPecas] = useState<Peca[]>(() => {
    const ja = etapa.copy ? (Object.keys(PECAS) as Peca[]).filter((k) => !vazio(etapa.copy![k])) : [];
    return ja.length ? ja : pecasDoTipo(etapa);
  });
  const [rascunho, setRascunho] = useState<CopyDaEtapa>(() => ({ ...(etapa.copy || {}) }));
  const [instrucao, setInstrucao] = useState("");
  const [estimativa, setEstimativa] = useState<EstimativaDoPreenchimento | null>(null);
  const [estimando, setEstimando] = useState(false);
  const [gerando, setGerando] = useState(false);
  const [info, setInfo] = useState<{ custo: number; modelo: string; avisos: string[] } | null>(null);
  const contexto = useMemo(() => contextoDoFunil(mapa, etapa, vizinhos), [mapa, etapa, vizinhos]);

  const campos: CampoParaPreencher[] = pecas.map((k) => ({ chave: k, rotulo: PECAS[k].rotulo, tipo: PECAS[k].tipo, dica: PECAS[k].dica, ...(PECAS[k].maximo ? { maximo: PECAS[k].maximo } : {}) }));
  const pedido = (substituir: boolean) => ({
    papel: "documento",
    clientId: clienteId || "",
    campos: campos.map((c) => ({ ...c, valorAtual: substituir ? undefined : (rascunho[c.chave as Peca] as never) })),
    fontes: [] as never[],
    contexto,
    instrucao: `Escreva a copy desta etapa do funil em português do Brasil. Use só o que está no contexto; não invente números, preços, prazos nem depoimentos.${instrucao ? ` Pedido da pessoa: ${instrucao}` : ""}`,
    substituir,
  });

  // Custo antes (sem IA): recalcula quando muda o que vai ser gerado.
  const chave = `${pecas.join(",")}|${instrucao.length > 0}`;
  useEffect(() => {
    if (!clienteId || !pecas.length) { setEstimativa(null); return; }
    let vivo = true;
    setEstimando(true);
    const t = window.setTimeout(() => {
      estimarPreenchimento(pedido(true))
        .then((r) => { if (vivo) setEstimativa(r && typeof r.custo_usd === "number" ? r : null); })
        .catch(() => { if (vivo) setEstimativa(null); })
        .finally(() => { if (vivo) setEstimando(false); });
    }, 350);
    return () => { vivo = false; window.clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clienteId, chave]);

  const gerar = async () => {
    if (!clienteId || !pecas.length || gerando) return;
    setGerando(true);
    try {
      const r = await preencherComIA(pedido(true));
      const v = (r && r.valores) || {};
      const novo: CopyDaEtapa = { ...rascunho };
      for (const k of pecas) {
        const x = (v as Record<string, unknown>)[k];
        if (k === "bullets") { if (Array.isArray(x)) novo.bullets = x.map(String).filter(Boolean).slice(0, 6); else if (typeof x === "string" && x) novo.bullets = x.split(/\n+/).map((s) => s.replace(/^[-•*]\s*/, "").trim()).filter(Boolean).slice(0, 6); }
        else if (typeof x === "string" && x) (novo as Record<string, unknown>)[k] = x;
      }
      setRascunho(novo);
      setInfo({ custo: Number(r && r.custo_usd) || 0, modelo: String((r && r.modelo_id) || ""), avisos: (r && r.avisos) || [] });
      if (!Object.keys(v).length) toast.message("A IA não devolveu texto desta vez. Tente de novo ou ajuste o pedido.");
    } catch (e) {
      toast.error(textoDoErro(e, "Não consegui gerar a copy agora."));
    } finally {
      setGerando(false);
    }
  };

  const aplicar = () => {
    const limpo: CopyDaEtapa = {};
    for (const k of Object.keys(PECAS) as Peca[]) if (!vazio(rascunho[k])) (limpo as Record<string, unknown>)[k] = rascunho[k];
    onAplicar({ ...limpo, em: new Date().toISOString(), origem: info ? `ia${info.modelo ? `:${info.modelo}` : ""}` : "manual" });
    toast.success("Copy aplicada no nó.");
  };

  const temTexto = (Object.keys(PECAS) as Peca[]).some((k) => !vazio(rascunho[k]));
  const CAMPO = "w-full rounded-xl border border-[#D9DDE1] bg-white px-3 py-2.5 text-[14.5px] leading-relaxed text-[#111] outline-none focus:border-[#111] focus:ring-2 focus:ring-[#00A500]/40";

  return (
    <div className="grid grid-cols-12 gap-x-5 gap-y-4" data-gerador-de-copy="">
      <section className="col-span-12 lg:col-span-4">
        <div className="rounded-2xl border border-[#E4E7EA] bg-white/80 p-4">
          <p className="flex items-center gap-2 text-[15px] font-semibold text-[#111]"><Sparkles className="h-4 w-4 text-[#5B3CC4]" aria-hidden="true" />Gerar copy com IA</p>
          <p className="mt-1 text-[13px] leading-relaxed text-[#4A5057]">Usa o produto, o preço, o objetivo e as entregas deste funil. Nada vai para cliente: o texto fica só no nó.</p>
          <p className="mb-1.5 mt-4 text-[12px] font-semibold uppercase tracking-[0.06em] text-[#4A5057]">O que gerar</p>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Peças da copy">
            {(Object.keys(PECAS) as Peca[]).map((k) => {
              const ativo = pecas.includes(k);
              return (
                <button key={k} type="button" aria-pressed={ativo} onClick={() => setPecas((p) => (ativo ? p.filter((x) => x !== k) : [...p, k]))} className={`h-8 rounded-full border px-3 text-[13px] ${ativo ? "border-[#111] bg-[#111] font-semibold text-white" : "border-[#D9DDE1] bg-white text-[#2B2F33] hover:border-[#111]"}`} data-peca={k}>
                  {PECAS[k].rotulo}
                </button>
              );
            })}
          </div>
          <label className="mt-4 block text-[12px] font-semibold uppercase tracking-[0.06em] text-[#4A5057]">Pedido (opcional)
            <textarea value={instrucao} onChange={(e) => setInstrucao(e.target.value.slice(0, 400))} placeholder="Ex.: tom direto, para dono de clínica" className={`${CAMPO} mt-1.5 min-h-[72px] text-[14px] normal-case tracking-normal`} data-pedido-da-copy="" />
          </label>
          <button type="button" onClick={gerar} disabled={!clienteId || !pecas.length || gerando} className="mt-4 flex h-11 w-full items-center justify-center gap-2 rounded-full bg-[#5B3CC4] text-[14px] font-semibold text-white hover:bg-[#4C31A8] disabled:opacity-45" data-gerar-copy="">
            {gerando ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : temTexto ? <RefreshCw className="h-4 w-4" aria-hidden="true" /> : <Wand2 className="h-4 w-4" aria-hidden="true" />}
            {gerando ? "Gerando…" : temTexto ? "Gerar de novo" : "Gerar copy"}
          </button>
          <p className="mt-2 text-center text-[12px] text-[#4A5057]" data-custo-da-copy="">
            {!clienteId ? "Escolha o dono do mapa para usar a carteira de IA." : estimando ? "Calculando o custo…" : estimativa ? `Custo estimado: US$ ${estimativa.custo_usd.toFixed(4)} · ${estimativa.modelo_nome}` : "Custo aparece antes de gerar."}
          </p>
          {info ? <p className="mt-1 text-center text-[11.5px] text-[#6B7178]">Última geração: US$ {info.custo.toFixed(4)}</p> : null}
          {info && info.avisos.length ? <ul className="mt-2 space-y-1 text-[12px] text-[#8A6100]">{info.avisos.slice(0, 3).map((a) => <li key={a}>• {a}</li>)}</ul> : null}
        </div>
      </section>
      <section className="col-span-12 lg:col-span-8" aria-label="Texto gerado (editável)">
        <div className="grid grid-cols-12 gap-3">
          {pecas.length ? pecas.map((k) => (
            <label key={k} className={`block ${k === "cta" ? "col-span-12 md:col-span-6" : "col-span-12"}`}>
              <span className="mb-1 block text-[12px] font-semibold uppercase tracking-[0.06em] text-[#4A5057]">{PECAS[k].rotulo}</span>
              {k === "bullets" ? (
                <textarea className={`${CAMPO} min-h-[120px]`} value={(rascunho.bullets || []).join("\n")} onChange={(e) => setRascunho((r) => ({ ...r, bullets: e.target.value.split("\n") }))} placeholder="Um benefício por linha" data-texto-da-copy={k} />
              ) : PECAS[k].tipo === "texto_longo" ? (
                <textarea className={`${CAMPO} min-h-[140px]`} value={(rascunho[k] as string) || ""} onChange={(e) => setRascunho((r) => ({ ...r, [k]: e.target.value }))} data-texto-da-copy={k} />
              ) : (
                <input className={`${CAMPO} h-11`} value={(rascunho[k] as string) || ""} onChange={(e) => setRascunho((r) => ({ ...r, [k]: e.target.value }))} data-texto-da-copy={k} />
              )}
            </label>
          )) : <p className="col-span-12 rounded-2xl border border-dashed border-[#D9DDE1] p-6 text-center text-[14px] text-[#4A5057]">Escolha ao lado o que gerar.</p>}
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
          {etapa.copy && etapa.copy.em ? <span className="mr-auto text-[12px] text-[#4A5057]">Aplicada em {new Date(etapa.copy.em).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}</span> : null}
          <button type="button" onClick={aplicar} disabled={!temTexto} className="flex h-10 items-center gap-1.5 rounded-full bg-[#00A500] px-5 text-[13.5px] font-semibold text-white hover:bg-[#008F00] disabled:opacity-40" data-aplicar-copy="">
            <Check className="h-4 w-4" aria-hidden="true" /> Aplicar no nó
          </button>
        </div>
      </section>
    </div>
  );
}
