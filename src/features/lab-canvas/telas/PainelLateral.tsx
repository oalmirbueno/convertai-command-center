import { useMemo, useState } from "react";
import { Search, X } from "lucide-react";
import { Cell, Pie, PieChart, ResponsiveContainer } from "recharts";
import { ETAPAS, GRUPOS_DA_BIBLIOTECA } from "../catalogo";
import Janela from "./Janela";
import type { MapaDoLab, NivelDoMapa, TipoDeEtapa } from "../tipos";

/**
 * Painel lateral do canvas (estilo Make + Geru): aba "Etapas" com busca e as
 * ferramentas por grupo para pôr no canvas; aba "Resumo" com produto, fontes de
 * tráfego, números lidos e a divisão das etapas (pizza). Nada inventado: o que
 * não tem fonte aparece "sem dado".
 */

const CORES_DOS_GRUPOS: Record<string, string> = { Tráfego: "#7FB3FF", Páginas: "#00A500", Compra: "#5FD3A0", Relacionamento: "#B59CFF", Anúncios: "#FFB38A", Outros: "#D9DDE1" };

function contarTudo(n: NivelDoMapa, acc: NivelDoMapa["etapas"] = []): NivelDoMapa["etapas"] {
  acc.push(...n.etapas);
  for (const f of Object.values(n.filhos || {})) contarTudo(f, acc);
  return acc;
}

export default function PainelLateral({ mapa, abaInicial = "etapas", onAdicionar, onFechar }: { mapa: MapaDoLab; abaInicial?: "etapas" | "resumo"; onAdicionar: (t: TipoDeEtapa) => void; onFechar: () => void }) {
  const [aba, setAba] = useState<"etapas" | "resumo">(abaInicial);
  const [busca, setBusca] = useState("");
  const tipos = (Object.keys(ETAPAS) as TipoDeEtapa[]).filter((t) => !busca || ETAPAS[t].rotulo.toLowerCase().includes(busca.toLowerCase()));
  const todas = useMemo(() => contarTudo(mapa.raiz), [mapa]);
  const pizza = useMemo(() => {
    const m: Record<string, number> = {};
    for (const e of mapa.raiz.etapas) m[ETAPAS[e.tipo].grupo] = (m[ETAPAS[e.tipo].grupo] || 0) + 1;
    return Object.entries(m).map(([nome, valor]) => ({ nome, valor }));
  }, [mapa]);
  const canais = mapa.raiz.etapas.filter((e) => ETAPAS[e.tipo].forma === "canal");
  const comLink = todas.filter((e) => e.url).length;
  const paginas = todas.filter((e) => ETAPAS[e.tipo].previa).length;

  return (
    <Janela rotulo={aba === "etapas" ? "Adicionar etapa" : "Resumo do mapa"} onFechar={onFechar} dados={{ "data-painel-lateral": "" }}>
      <div className="flex items-center gap-1 border-b border-[#EEF0F2] p-2">
        {(["etapas", "resumo"] as const).map((a) => (
          <button key={a} type="button" onClick={() => setAba(a)} aria-pressed={aba === a} className={`h-9 rounded-full px-4 text-[13px] font-medium ${aba === a ? "bg-[#111] text-white" : "text-[#3D4247] hover:bg-[#F1F3F5]"}`}>
            {a === "etapas" ? "Etapas" : "Resumo"}
          </button>
        ))}
        <button type="button" onClick={onFechar} className="ml-auto flex h-9 w-9 items-center justify-center rounded-full hover:bg-[#F1F3F5]" aria-label="Fechar">
          <X className="h-4 w-4" />
        </button>
      </div>
      {aba === "etapas" ? (
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
          <label className="mb-3 flex items-center gap-2 rounded-full border border-[#E4E7EA] px-3 py-2">
            <Search className="h-4 w-4 text-[#9AA0A6]" aria-hidden="true" />
            <input className="w-full bg-transparent text-[13.5px] text-[#111] outline-none placeholder:text-[#9AA0A6]" placeholder="Buscar etapa ou ferramenta" value={busca} onChange={(e) => setBusca(e.target.value)} aria-label="Buscar etapa" />
          </label>
          {GRUPOS_DA_BIBLIOTECA.map((g) => {
            const doGrupo = tipos.filter((t) => ETAPAS[t].grupo === g);
            if (!doGrupo.length) return null;
            return (
              <div key={g} className="mb-4">
                <p className="mb-2 px-1 text-[11.5px] font-medium uppercase tracking-[0.08em] text-[#6B7178]">{g}</p>
                <div className="grid grid-cols-4 gap-2 sm:grid-cols-5">
                  {doGrupo.map((t) => {
                    const d = ETAPAS[t];
                    const I = d.icone;
                    return (
                      <button key={t} type="button" onClick={() => onAdicionar(t)} className="flex flex-col items-center gap-1.5 rounded-2xl p-2 text-center hover:bg-[#F6F7F8]" title={`Pôr ${d.rotulo} no canvas`} data-adicionar={t}>
                        <span className="flex h-11 w-11 items-center justify-center rounded-2xl" style={{ background: d.fundo }}>
                          <I className="h-5 w-5" style={{ color: d.cor }} aria-hidden="true" />
                        </span>
                        <span className="line-clamp-2 text-[11.5px] leading-tight text-[#2B2F33]">{d.rotulo}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-5" data-resumo-do-mapa="">
          <p className="mb-2 text-[11.5px] font-medium uppercase tracking-[0.08em] text-[#6B7178]">Produto</p>
          <div className="mb-4 rounded-2xl bg-[#F6F7F8] p-3">
            <p className="text-[15px] font-semibold text-[#111]">{mapa.oferta.produto || "sem produto"}</p>
            <p className="mt-0.5 text-[13px] text-[#3D4247]">Preço: <b>{mapa.oferta.preco || "sem dado"}</b></p>
            {mapa.oferta.objetivo ? <p className="mt-1 text-[12px] text-[#6B7178]">Objetivo: {mapa.oferta.objetivo}</p> : null}
            {mapa.oferta.entregas.length ? (
              <ul className="mt-2 space-y-0.5 text-[12px] text-[#3D4247]">
                {mapa.oferta.entregas.slice(0, 6).map((x) => <li key={x}>• {x}</li>)}
              </ul>
            ) : null}
          </div>
          <p className="mb-2 text-[11.5px] font-medium uppercase tracking-[0.08em] text-[#6B7178]">Fontes de tráfego</p>
          <div className="mb-4 flex flex-wrap gap-1.5">
            {canais.length ? canais.map((c) => <span key={c.id} className="rounded-full bg-[#F1F3F5] px-2.5 py-1 text-[12px] text-[#2B2F33]">{c.titulo}</span>) : <span className="text-[12px] text-[#9AA0A6]">nenhuma</span>}
          </div>
          <p className="mb-2 text-[11.5px] font-medium uppercase tracking-[0.08em] text-[#6B7178]">Resumo</p>
          <div className="mb-4 grid grid-cols-2 gap-2">
            {[["Receita", null], ["CPA", null], ["CPL", null], ["EPC", null]].map(([r]) => (
              <div key={r as string} className="rounded-2xl bg-[#F6F7F8] px-3 py-2" title="Sem fonte ligada ainda: abra Anúncios e escolha a campanha para ler os números">
                <p className="text-[11px] text-[#6B7178]">{r}</p>
                <p className="text-[14px] italic text-[#9AA0A6]">sem dado</p>
              </div>
            ))}
          </div>
          <p className="mb-1 text-[11.5px] font-medium uppercase tracking-[0.08em] text-[#6B7178]">Etapas por grupo</p>
          <div className="flex items-center gap-3">
            <div className="h-[120px] w-[120px]">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={pizza} dataKey="valor" nameKey="nome" innerRadius={34} outerRadius={56} paddingAngle={2} stroke="none" isAnimationActive={false}>
                    {pizza.map((p) => <Cell key={p.nome} fill={CORES_DOS_GRUPOS[p.nome] || "#D9DDE1"} />)}
                  </Pie>
                </PieChart>
              </ResponsiveContainer>
            </div>
            <ul className="space-y-1 text-[12px] text-[#3D4247]">
              {pizza.map((p) => (
                <li key={p.nome} className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ background: CORES_DOS_GRUPOS[p.nome] }} />{p.nome}: {p.valor}</li>
              ))}
            </ul>
          </div>
          <p className="mt-4 text-[12px] text-[#6B7178]">{todas.length} etapas no total (com os canvas de dentro) · {comLink} de {paginas} páginas com link.</p>
        </div>
      )}
    </Janela>
  );
}
