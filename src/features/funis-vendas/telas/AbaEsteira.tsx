import { useMemo, useState } from "react";
import {
  DndContext, PointerSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent,
} from "@dnd-kit/core";
import { GripVertical } from "lucide-react";
import { botao, juntar, superficie, texto, useEstadoDaTela } from "@/components/sistema";
import {
  COLUNAS_DA_ESTEIRA, ROTULO_DA_COLUNA, aplicarOrdemGuardada, colunaDe, moverEtapa, ordemInicial, subirOuDescer,
  type OrdemDaEsteira,
} from "../data/esteira";
import type { DetalheDoFunil, EtapaDaEsteira, TipoDeEtapa } from "../tipos";
import { PrecoVisivel } from "./ListaDeFunisDeVenda";

function linha(valor: string | null): string {
  return valor || "sem dado";
}

function Cartao({
  etapa, coluna, ordem, onMudar,
}: {
  etapa: EtapaDaEsteira;
  coluna: TipoDeEtapa;
  ordem: OrdemDaEsteira;
  onMudar: (ordem: OrdemDaEsteira) => void;
}) {
  const arraste = useDraggable({ id: etapa.id });
  const solta = useDroppable({ id: `card:${etapa.id}` });
  const estilo = arraste.transform
    ? { transform: `translate3d(${arraste.transform.x}px, ${arraste.transform.y}px, 0)` }
    : undefined;
  return (
    <article
      ref={(node) => {
        arraste.setNodeRef(node);
        solta.setNodeRef(node);
      }}
      style={estilo}
      data-etapa={etapa.id}
      data-coluna={coluna}
      className={juntar(
        "rounded-md border border-border bg-card p-3",
        arraste.isDragging && "opacity-40",
        solta.isOver && "border-primary",
      )}
    >
      <div className="flex min-w-0 items-start">
        <button
          type="button"
          className={botao.icone}
          aria-label={`Arrastar ${etapa.titulo}`}
          {...arraste.listeners}
          {...arraste.attributes}
        >
          <GripVertical className="h-4 w-4" aria-hidden="true" />
        </button>
        <div className="ml-1 min-w-0 flex-1">
          <p className={texto.corpo}>{etapa.titulo}</p>
          {etapa.preco ? <p className="mt-1"><PrecoVisivel preco={etapa.preco} /></p> : null}
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center">
        <button type="button" className={juntar(botao.barra, "mr-1")} onClick={() => onMudar(subirOuDescer(ordem, etapa.id, -1))}>Subir</button>
        <button type="button" className={juntar(botao.barra, "mr-1")} onClick={() => onMudar(subirOuDescer(ordem, etapa.id, 1))}>Descer</button>
        <select
          aria-label={`Coluna de ${etapa.titulo}`}
          className="h-8 rounded-full border border-border bg-card px-2 text-[12px] text-foreground"
          value={coluna}
          onChange={(evento) => onMudar(moverEtapa(ordem, etapa.id, evento.target.value as TipoDeEtapa, 999))}
        >
          {COLUNAS_DA_ESTEIRA.map((item) => <option key={item} value={item}>{ROTULO_DA_COLUNA[item]}</option>)}
        </select>
      </div>
    </article>
  );
}

function Coluna({
  coluna, etapas, ordem, onMudar,
}: {
  coluna: TipoDeEtapa;
  etapas: EtapaDaEsteira[];
  ordem: OrdemDaEsteira;
  onMudar: (ordem: OrdemDaEsteira) => void;
}) {
  const solta = useDroppable({ id: `col:${coluna}` });
  return (
    <section
      ref={solta.setNodeRef}
      aria-label={ROTULO_DA_COLUNA[coluna]}
      data-coluna-esteira={coluna}
      className={juntar(superficie.poco, "min-w-0 p-3", solta.isOver && "ring-2 ring-ring")}
    >
      <h3 className={texto.rotulo}>{ROTULO_DA_COLUNA[coluna]}</h3>
      <p className={juntar(texto.auxiliar, "mb-3")}>{etapas.length === 0 ? "sem dado" : `${etapas.length} etapas`}</p>
      <div className="space-y-2">
        {etapas.map((etapa) => <Cartao key={etapa.id} etapa={etapa} coluna={coluna} ordem={ordem} onMudar={onMudar} />)}
      </div>
    </section>
  );
}

export default function AbaEsteira({ detalhe }: { detalhe: DetalheDoFunil }) {
  const inicial = useMemo(() => ordemInicial(detalhe.etapas), [detalhe.etapas]);
  const [guardada, setGuardada, esquecer] = useEstadoDaTela<OrdemDaEsteira>(
    `funis-vendas:esteira:${detalhe.funil.id}`,
    inicial,
    { validar: (valor) => !!valor && typeof valor === "object", rota: "/funis" },
  );
  const ordem = useMemo(() => aplicarOrdemGuardada(inicial, guardada), [inicial, guardada]);
  const porId = useMemo(() => new Map(detalhe.etapas.map((etapa) => [etapa.id, etapa])), [detalhe.etapas]);
  const [fantasma, setFantasma] = useState<string | null>(null);
  const sensores = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const aoSoltar = (evento: DragEndEvent) => {
    setFantasma(null);
    const id = String(evento.active.id);
    const sobre = evento.over ? String(evento.over.id) : "";
    if (!sobre || sobre === id) return;
    if (sobre.startsWith("col:")) {
      const coluna = sobre.slice(4) as TipoDeEtapa;
      setGuardada(moverEtapa(ordem, id, coluna, ordem[coluna].length));
      return;
    }
    if (sobre.startsWith("card:")) {
      const alvo = sobre.slice(5);
      const coluna = colunaDe(ordem, alvo);
      if (!coluna || alvo === id) return;
      const indice = ordem[coluna].filter((item) => item !== id).indexOf(alvo);
      setGuardada(moverEtapa(ordem, id, coluna, indice < 0 ? ordem[coluna].length : indice));
    }
  };

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between">
        <p className={texto.auxiliar}>A ordem fica neste navegador.</p>
        <button type="button" className={botao.secundario} onClick={() => esquecer()}>Voltar à ordem do mapa</button>
      </div>
      <div className="mb-4">
        <p className={texto.rotulo}>Oferta central</p>
        <p className={juntar(texto.corpo, "mt-1")}>{linha(detalhe.core)}</p>
        <p className={juntar(texto.rotulo, "mt-3")}>Recorrência</p>
        <p className={juntar(texto.corpo, "mt-1")}>{linha(detalhe.recorrencia)}</p>
      </div>
      <DndContext
        sensors={sensores}
        onDragStart={(evento) => setFantasma(String(evento.active.id))}
        onDragCancel={() => setFantasma(null)}
        onDragEnd={aoSoltar}
      >
        <div className="grid min-w-0 gap-4 lg:grid-cols-4" data-esteira={detalhe.funil.id} data-arrastando={fantasma || ""}>
          {COLUNAS_DA_ESTEIRA.map((coluna) => (
            <Coluna
              key={coluna}
              coluna={coluna}
              ordem={ordem}
              onMudar={setGuardada}
              etapas={ordem[coluna].flatMap((id) => {
                const etapa = porId.get(id);
                return etapa ? [etapa] : [];
              })}
            />
          ))}
        </div>
      </DndContext>
    </div>
  );
}
