import { useState } from "react";
import { ETAPAS } from "../catalogo";
import { MODELOS, NIVEIS_DA_ESCADA, type ModeloDeMapa, type NivelDaEscada } from "../templates";

/** Miniatura do modelo: as etapas principais em linha, ligadas, sobre branco com grade de pontos. */
export function MiniaturaDoModelo({ m }: { m: ModeloDeMapa }) {
  return (
    <div className="relative flex h-[112px] items-center justify-center overflow-hidden rounded-2xl bg-white" style={{ backgroundImage: "radial-gradient(#E1E4E8 1px, transparent 1px)", backgroundSize: "12px 12px" }}>
      <div className="flex items-center">
        {m.resumo.map((t, i) => {
          const d = ETAPAS[t];
          const I = d.icone;
          return (
            <div key={`${t}-${i}`} className="flex items-center">
              {i > 0 ? <span className="h-[2px] w-5 bg-[#C9CED3]" /> : null}
              <span className={`flex items-center justify-center shadow-sm ${d.forma === "canal" ? "h-11 w-11 rounded-full" : d.forma === "pagina" ? "h-12 w-11 rounded-lg border border-[#E4E7EA]" : "h-11 w-11 rounded-xl"}`} style={{ background: d.fundo }}>
                <I className="h-5 w-5" style={{ color: d.cor }} aria-hidden="true" />
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function GaleriaDeModelos({ onEscolher, destaque, compacta }: { onEscolher: (m: ModeloDeMapa) => void; destaque?: string | null; compacta?: boolean }) {
  const [nivel, setNivel] = useState<NivelDaEscada | "Todos">("Todos");
  const lista = MODELOS.filter((m) => nivel === "Todos" || m.nivel === nivel);
  const explicacao = NIVEIS_DA_ESCADA.find((n) => n.nivel === nivel)?.explicacao;
  return (
    <div data-galeria-de-modelos="">
      <div className="mb-3 flex flex-wrap items-center gap-1.5">
        {(["Todos", ...NIVEIS_DA_ESCADA.map((n) => n.nivel)] as const).map((n) => (
          <button key={n} type="button" onClick={() => setNivel(n)} aria-pressed={nivel === n} className={`h-10 rounded-full px-5 text-[14.5px] font-medium ${nivel === n ? "bg-[#111] text-white" : "bg-[#F1F3F5] text-[#3D4247] hover:bg-[#E8EBEE]"}`}>
            {n}
          </button>
        ))}
      </div>
      {explicacao ? <p className="mb-3 text-[13px] text-[#6B7178]">{explicacao}</p> : null}
      <div className={`grid gap-4 ${compacta ? "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3" : "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4"}`}>
        {lista.map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => onEscolher(m)}
            className={`group rounded-[24px] border p-2 text-left transition hover:-translate-y-0.5 hover:shadow-[0_12px_30px_-16px_rgba(17,17,17,.35)] ${destaque === m.id ? "border-[#111] ring-2 ring-[#00A500]/40" : "border-[#E9ECEF] bg-[#FAFAFB]"}`}
            data-modelo={m.id}
          >
            <MiniaturaDoModelo m={m} />
            <div className="px-2 pb-1.5 pt-2.5">
              <div className="flex items-center gap-2">
                <p className="truncate text-[17px] font-semibold text-[#111]">{m.nome}</p>
                {destaque === m.id ? <span className="shrink-0 rounded-full bg-[#00A500] px-2 py-0.5 text-[10.5px] font-semibold text-[#111]">sugerido</span> : null}
              </div>
              <p className="mt-0.5 line-clamp-2 text-[14.5px] leading-snug text-[#5B6168]">{m.descricao}</p>
              <p className="mt-2 text-[12.5px] text-[#9AA0A6]">{m.nivel} · {m.fonte}</p>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}
