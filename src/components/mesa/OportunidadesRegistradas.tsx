import { useState } from "react";
import { ExternalLink, Lightbulb } from "lucide-react";
import { juntar, superficie, texto } from "@/components/sistema/estilos";
import { dominioDoLink, linkSeguro, periodoCurto } from "./mesaV4Api";
import {
  oportunidadeVencida,
  ROTULO_DO_DESTINO,
  type OportunidadeDoHype,
} from "../../../supabase/functions/_shared/hype-oportunidades";

/**
 * "Oportunidades registradas" na visão Da semana do Radar do nicho (02/12/2026): o que os agentes registraram
 * pelo MCP (aceleriq_mesa_hype_registrar_oportunidade), com a fonte, a validade, para quem vai e o gancho.
 * Só leitura: nada aqui gera, agenda ou publica. Aparece mesmo em semana sem leitura gerada.
 */

const VISIVEIS = 6;
const corDaNota = (n: number) => (n >= 7 ? "bg-primary text-primary-foreground" : n >= 4 ? "bg-secondary text-foreground" : "bg-muted text-muted-foreground");

function CartaoDaOportunidade({ o, semanaAtual, hoje }: { o: OportunidadeDoHype; semanaAtual: string; hoje: string }) {
  const link = linkSeguro(o.fonte);
  const nota = typeof o.nota === "number" && isFinite(o.nota) ? Math.round(o.nota * 10) / 10 : null;
  const vencida = oportunidadeVencida(o, hoje);
  const linha = [
    o.tipo === "nicho" ? "em alta no nicho" : "hype do momento",
    `para ${ROTULO_DO_DESTINO[o.destino]}`,
    o.semana !== semanaAtual ? `semana de ${periodoCurto(o.semana)}` : "",
  ].filter(Boolean).join(" · ");
  return (
    <article className={juntar("flex min-w-0 flex-col p-5", superficie.painel, vencida ? "opacity-70" : "")} data-oportunidade={o.id} data-vencida={vencida ? "" : undefined}>
      <div className="flex min-w-0 items-start">
        <h3 className="min-w-0 flex-1 truncate text-[15px] font-semibold leading-snug" title={o.titulo}>{o.titulo}</h3>
        {nota !== null && (
          <span className={`ml-2 shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold tabular-nums ${corDaNota(nota)}`} title="Quanto serve a este cliente, de 0 a 10">
            {nota.toLocaleString("pt-BR")}
          </span>
        )}
      </div>
      <p className="mt-1 text-[11px] text-muted-foreground">{linha}</p>
      <p title={o.gancho} className="mt-1.5 line-clamp-3 text-[12px] leading-relaxed [overflow-wrap:anywhere]">
        <span className="font-medium text-muted-foreground">Gancho: </span>
        {o.gancho}
      </p>
      <div className="mt-auto flex min-w-0 flex-wrap items-center pt-2.5 text-[12px] text-muted-foreground">
        {link && (
          <a href={link} target="_blank" rel="noopener noreferrer" className="toque-compacto mr-2 inline-flex max-w-full items-center text-primary hover:underline" aria-label={`Ver fonte de ${o.titulo}`}>
            <span className="truncate">{dominioDoLink(link)}</span>
            <ExternalLink className="ml-1 h-3 w-3 shrink-0" aria-hidden="true" />
          </a>
        )}
        <span className="mr-2">fonte de {periodoCurto(o.data_fonte)}</span>
        <span className={vencida ? "font-medium" : ""}>{vencida ? `venceu em ${periodoCurto(o.validade)}` : `vale até ${periodoCurto(o.validade)}`}</span>
      </div>
    </article>
  );
}

export default function OportunidadesRegistradas({
  itens,
  semanaAtual,
  hoje,
}: {
  itens: OportunidadeDoHype[];
  /** Segunda-feira da semana de hoje (como o servidor guarda a semana). */
  semanaAtual: string;
  hoje: string;
}) {
  const [todas, setTodas] = useState(false);
  if (!itens.length) return null;
  const visiveis = todas ? itens : itens.slice(0, VISIVEIS);
  return (
    <div className="space-y-2" data-area="oportunidades">
      <h3 className="flex items-center text-[12px] font-semibold text-muted-foreground">
        <Lightbulb className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
        Oportunidades registradas
      </h3>
      <p className={texto.auxiliar}>Registradas pelos agentes, com a fonte e a validade. Ficam guardadas mesmo quando a leitura da semana é refeita.</p>
      <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-3">
        {visiveis.map((o) => <CartaoDaOportunidade key={o.id} o={o} semanaAtual={semanaAtual} hoje={hoje} />)}
      </div>
      {itens.length > VISIVEIS && (
        <button type="button" onClick={() => setTodas((v) => !v)} className="toque-compacto text-[12px] font-medium text-primary hover:underline">
          {todas ? "Mostrar menos" : `Ver todas (${itens.length})`}
        </button>
      )}
    </div>
  );
}
