import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as EventoDePonteiro } from "react";
import { Maximize, Minus, Plus } from "lucide-react";
import { COR_DA_SETA, ETAPAS } from "../catalogo";
import { PASSO_X, PASSO_Y, escalaParaCaber, limitesDo, pontaDaSeta, posicaoDa } from "../layout";
import type { EtapaDoMapa, NivelDoMapa } from "../tipos";
import CartaoDaEtapa from "./CartaoDaEtapa";

/**
 * Canvas branco com grade de pontos. Cabe na tela sozinho (auto-fit) e se
 * ajusta quando a janela muda; zoom +/- e arrastar o fundo para mover. Arrastar
 * um cartão encaixa na grade de colunas. Clique seleciona; duplo clique (ou o
 * "abrir") entra no canvas filho.
 */

interface Props {
  nivel: NivelDoMapa;
  selecionada: string | null;
  onSelecionar: (id: string | null) => void;
  onAbrir: (id: string) => void;
  onMover: (id: string, coluna: number, linha: number) => void;
  /** Chave que, quando muda, volta ao "caber na tela" (troca de nível). */
  chaveDoAjuste: string;
}

type Arrasto = { id: string; x0: number; y0: number; dx: number; dy: number; moveu: boolean } | null;

export default function QuadroDoMapa({ nivel, selecionada, onSelecionar, onAbrir, onMover, chaveDoAjuste }: Props) {
  const area = useRef<HTMLDivElement>(null);
  const [tam, setTam] = useState({ w: 0, h: 0 });
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [arrasto, setArrasto] = useState<Arrasto>(null);
  const fundo = useRef<{ x0: number; y0: number; px: number; py: number } | null>(null);

  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    const medir = () => setTam({ w: el.clientWidth, h: el.clientHeight });
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Troca de nível: volta a caber na tela.
  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, [chaveDoAjuste]);

  const mundo = useMemo(() => limitesDo(nivel), [nivel]);
  // Reserva 64 px embaixo para a barra flutuante e os chips.
  const caber = escalaParaCaber({ w: tam.w, h: Math.max(0, tam.h - 72) }, mundo);
  const escala = Math.min(1.6, Math.max(0.25, caber * zoom));
  const ox = (tam.w - mundo.w * escala) / 2 + pan.x;
  const oy = Math.max(8, (tam.h - 72 - mundo.h * escala) / 2) + pan.y;

  const porId = useMemo(() => {
    const m: Record<string, EtapaDoMapa> = {};
    for (const e of nivel.etapas) m[e.id] = e;
    return m;
  }, [nivel]);

  const deslocada = useCallback(
    (e: EtapaDoMapa): EtapaDoMapa => (arrasto && arrasto.id === e.id && arrasto.moveu ? { ...e, coluna: e.coluna + arrasto.dx / PASSO_X, linha: e.linha + arrasto.dy / PASSO_Y } : e),
    [arrasto],
  );

  const inicioNoCartao = (ev: EventoDePonteiro, id: string) => {
    ev.stopPropagation();
    (ev.currentTarget as HTMLElement).setPointerCapture(ev.pointerId);
    setArrasto({ id, x0: ev.clientX, y0: ev.clientY, dx: 0, dy: 0, moveu: false });
  };
  const moverCartao = (ev: EventoDePonteiro) => {
    if (!arrasto) return;
    const dx = (ev.clientX - arrasto.x0) / escala;
    const dy = (ev.clientY - arrasto.y0) / escala;
    setArrasto({ ...arrasto, dx, dy, moveu: arrasto.moveu || Math.hypot(dx, dy) > 6 });
  };
  const soltarCartao = () => {
    if (!arrasto) return;
    const e = porId[arrasto.id];
    if (e && arrasto.moveu) {
      const col = Math.max(0, Math.round(e.coluna + arrasto.dx / PASSO_X));
      const lin = Math.max(0, Math.round(e.linha + arrasto.dy / PASSO_Y));
      const ocupada = nivel.etapas.some((o) => o.id !== e.id && o.coluna === col && o.linha === lin);
      if (!ocupada && (col !== e.coluna || lin !== e.linha)) onMover(e.id, col, lin);
    } else if (e) {
      onSelecionar(e.id);
    }
    setArrasto(null);
  };

  const inicioNoFundo = (ev: EventoDePonteiro) => {
    if (ev.button !== 0) return;
    (ev.currentTarget as HTMLElement).setPointerCapture(ev.pointerId);
    fundo.current = { x0: ev.clientX, y0: ev.clientY, px: pan.x, py: pan.y };
  };
  const moverFundo = (ev: EventoDePonteiro) => {
    if (!fundo.current) return;
    setPan({ x: fundo.current.px + ev.clientX - fundo.current.x0, y: fundo.current.py + ev.clientY - fundo.current.y0 });
  };
  const soltarFundo = (ev: EventoDePonteiro) => {
    if (fundo.current && Math.hypot(ev.clientX - fundo.current.x0, ev.clientY - fundo.current.y0) < 4) onSelecionar(null);
    fundo.current = null;
  };

  const roda = (ev: React.WheelEvent) => {
    if (!ev.ctrlKey && !ev.metaKey) {
      setPan((p) => ({ x: p.x - ev.deltaX, y: p.y - ev.deltaY }));
      return;
    }
    setZoom((z) => Math.min(3, Math.max(0.4, z * (ev.deltaY < 0 ? 1.08 : 0.92))));
  };

  const coresUsadas = Object.entries(COR_DA_SETA);

  return (
    <div
      ref={area}
      className="relative h-full w-full touch-none select-none overflow-hidden bg-white"
      style={{ backgroundImage: "radial-gradient(#D9DDE1 1.1px, transparent 1.1px)", backgroundSize: `${22 * escala}px ${22 * escala}px`, backgroundPosition: `${ox}px ${oy}px` }}
      onPointerDown={inicioNoFundo}
      onPointerMove={moverFundo}
      onPointerUp={soltarFundo}
      onWheel={roda}
      data-quadro-do-mapa=""
      aria-label={`Canvas: ${nivel.titulo}`}
    >
      <div className="absolute left-0 top-0 origin-top-left" style={{ transform: `translate(${ox}px, ${oy}px) scale(${escala})`, width: mundo.w, height: mundo.h }}>
        <svg className="pointer-events-none absolute left-0 top-0 overflow-visible" width={mundo.w} height={mundo.h} aria-hidden="true">
          <defs>
            {coresUsadas.map(([tom, cor]) => (
              <marker key={tom} id={`ponta-${tom}`} viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M0,0 L10,5 L0,10 z" fill={cor} />
              </marker>
            ))}
          </defs>
          {nivel.setas.map((s) => {
            const a = porId[s.de], b = porId[s.para];
            if (!a || !b) return null;
            const p = pontaDaSeta(deslocada(a), deslocada(b));
            const tom = s.tom || "neutro";
            const cor = COR_DA_SETA[tom];
            const k = 0.45;
            const c1 = p.de.lado === "h" ? { x: p.de.x + (p.para.x - p.de.x) * k, y: p.de.y } : { x: p.de.x, y: p.de.y + (p.para.y - p.de.y) * k };
            const c2 = p.para.lado === "h" ? { x: p.para.x - (p.para.x - p.de.x) * k, y: p.para.y } : { x: p.para.x, y: p.para.y - (p.para.y - p.de.y) * k };
            const d = `M${p.de.x},${p.de.y} C${c1.x},${c1.y} ${c2.x},${c2.y} ${p.para.x},${p.para.y}`;
            // Em seta vertical o rótulo sobe um pouco, para não ficar embaixo da etiqueta de preço da etapa de destino.
            const t = p.para.lado === "h" ? 0.5 : 0.38, u = 1 - t;
            const mx = u * u * u * p.de.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * p.para.x;
            const my = u * u * u * p.de.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * p.para.y;
            const largura = s.rotulo ? Math.max(44, s.rotulo.length * 6.6 + 16) : 0;
            return (
              <g key={s.id} data-seta={s.id}>
                <path d={d} fill="none" stroke={cor} strokeWidth={tom === "neutro" ? 2 : 2.4} strokeDasharray={tom === "tracejado" ? "7 6" : undefined} markerEnd={`url(#ponta-${tom})`} strokeLinecap="round" />
                {s.rotulo ? (
                  <g transform={`translate(${mx - largura / 2}, ${my - 11})`}>
                    <rect width={largura} height={22} rx={11} fill="#fff" stroke={tom === "neutro" ? "#E4E7EA" : cor} strokeWidth={1} />
                    <text x={largura / 2} y={15} textAnchor="middle" fontSize={11.5} fontWeight={600} fill={tom === "neutro" ? "#5B6168" : cor} style={{ fontFamily: "inherit" }}>
                      {s.rotulo}
                    </text>
                  </g>
                ) : null}
              </g>
            );
          })}
        </svg>
        {nivel.etapas.map((e0) => {
          const e = deslocada(e0);
          const pos = posicaoDa(e);
          const temFilho = !!(nivel.filhos && nivel.filhos[e.id]) || !!ETAPAS[e.tipo].abreFilho;
          return (
            <div
              key={e.id}
              className="absolute cursor-grab active:cursor-grabbing"
              style={{ left: pos.x, top: pos.y, zIndex: arrasto && arrasto.id === e.id ? 5 : 1 }}
              onPointerDown={(ev) => inicioNoCartao(ev, e.id)}
              onPointerMove={moverCartao}
              onPointerUp={soltarCartao}
              onDoubleClick={() => temFilho && onAbrir(e.id)}
              role="button"
              tabIndex={0}
              aria-label={`${e.titulo}${temFilho ? " (abre o canvas interno)" : ""}`}
              onKeyDown={(k) => {
                if (k.key === "Enter") temFilho ? onAbrir(e.id) : onSelecionar(e.id);
                if (k.key === " ") onSelecionar(e.id);
              }}
              data-etapa={e.id}
              data-tipo={e.tipo}
            >
              <CartaoDaEtapa e={e} selecionada={selecionada === e.id} temFilho={temFilho} />
            </div>
          );
        })}
      </div>

      {nivel.chips && nivel.chips.length ? (
        <div className="pointer-events-none absolute bottom-[72px] left-1/2 flex -translate-x-1/2 flex-wrap justify-center gap-2" data-chips-do-mapa="">
          {nivel.chips.map((c) => (
            <span key={c.rotulo} className="pointer-events-auto rounded-full border border-[#E4E7EA] bg-white px-3 py-1.5 text-[12px] text-[#3D4247] shadow-sm" title={`fonte: ${c.fonte}`}>
              {c.rotulo}: <b className="text-[#111]">{c.valor ?? "sem dado"}</b>
              {c.fonte === "exemplo" ? <span className="ml-1 rounded-full bg-[#F3FBE6] px-1.5 text-[10px] font-medium text-[#426105]">exemplo</span> : null}
            </span>
          ))}
        </div>
      ) : null}

      <div className="absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full border border-[#E4E7EA] bg-white p-1 shadow-[0_8px_30px_-12px_rgba(17,17,17,.35)]" onPointerDown={(e) => e.stopPropagation()} data-barra-do-quadro="">
        <button type="button" className="flex h-9 items-center gap-1.5 rounded-full bg-[#111] px-3.5 text-[13px] font-semibold text-[#C4FF41]" onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }); }} title="Caber na tela">
          <Maximize className="h-4 w-4" aria-hidden="true" /> Caber na tela
        </button>
        <button type="button" className="flex h-9 w-9 items-center justify-center rounded-full text-[#111] hover:bg-[#F1F3F5]" onClick={() => setZoom((z) => Math.max(0.4, z / 1.15))} aria-label="Diminuir zoom">
          <Minus className="h-4 w-4" />
        </button>
        <span className="w-12 text-center text-[12px] tabular-nums text-[#5B6168]">{Math.round(escala * 100)}%</span>
        <button type="button" className="flex h-9 w-9 items-center justify-center rounded-full text-[#111] hover:bg-[#F1F3F5]" onClick={() => setZoom((z) => Math.min(3, z * 1.15))} aria-label="Aumentar zoom">
          <Plus className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
