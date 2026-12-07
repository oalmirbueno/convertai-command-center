import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Maximize, Minus, Plus } from "lucide-react";
import { COR_DA_SETA, ETAPAS } from "../catalogo";
import { caixaDoNivel, centroDa, encaixar, escalaParaCaber, pontaDaSeta, posicaoDa } from "../layout";
import type { EtapaDoMapa, NivelDoMapa } from "../tipos";
import CartaoDaEtapa from "./CartaoDaEtapa";

/**
 * Canvas branco com grade de pontos, ocupando a área toda (sem rolagem da página).
 * - Arrastar um cartão: ele acompanha o mouse em tempo real, as setas e os valores
 *   nelas se recalculam junto, e ao soltar encaixa na grade de 16 px. Nunca volta
 *   para trás: não existe "célula ocupada". Com Shift/Ctrl/⌘ marca vários e move juntos.
 * - Arrastar o fundo: move o canvas. Roda do mouse: zoom no ponto do cursor; gesto do
 *   trackpad (rolagem fina) move; Ctrl/⌘+roda e pinça dão zoom.
 * - Clique abre a janela da etapa; duplo clique entra no canvas de dentro.
 */

interface Props {
  nivel: NivelDoMapa;
  selecionada: string | null;
  onClicar: (id: string) => void;
  onAbrirCanvas: (id: string) => void;
  onFundo: () => void;
  onMover: (novas: Record<string, { x: number; y: number }>) => void;
  /** Chave que, quando muda, volta ao "caber na tela" (troca de nível). */
  chaveDoAjuste: string;
}

type Visao = { s: number; x: number; y: number };
type Arrasto = { ids: string[]; x0: number; y0: number; dx: number; dy: number; moveu: boolean };
const RESERVA_EMBAIXO = 84;

export default function QuadroDoMapa({ nivel, selecionada, onClicar, onAbrirCanvas, onFundo, onMover, chaveDoAjuste }: Props) {
  const area = useRef<HTMLDivElement>(null);
  const [tam, setTam] = useState({ w: 0, h: 0 });
  const [visao, setVisao] = useState<Visao>({ s: 1, x: 0, y: 0 });
  const [arrasto, setArrasto] = useState<Arrasto | null>(null);
  const [marcadas, setMarcadas] = useState<string[]>([]);
  const refs = useRef({ visao, arrasto, nivel, marcadas });
  refs.current = { visao, arrasto, nivel, marcadas };
  const espera = useRef<number | null>(null);
  const jaAjustou = useRef(false);

  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    const medir = () => setTam({ w: el.clientWidth, h: el.clientHeight });
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const ajustar = useCallback(() => {
    const n = refs.current.nivel;
    const el = area.current;
    if (!el || !el.clientWidth) return;
    const a = { w: el.clientWidth, h: Math.max(120, el.clientHeight - RESERVA_EMBAIXO) };
    const c = caixaDoNivel(n);
    const s = escalaParaCaber(a, { w: c.w, h: c.h });
    setVisao({ s, x: (a.w - c.w * s) / 2 - c.x * s, y: Math.max(8, (a.h - c.h * s) / 2) - c.y * s });
  }, []);

  // Cabe na tela quando a área é medida pela primeira vez, na troca de nível e quando entra etapa nova.
  useEffect(() => {
    if (!tam.w) return;
    if (!jaAjustou.current) { jaAjustou.current = true; ajustar(); }
  }, [tam.w, ajustar]);
  useEffect(() => { if (jaAjustou.current) ajustar(); setMarcadas([]); }, [chaveDoAjuste, ajustar]);
  const quantas = nivel.etapas.length;
  const antes = useRef(quantas);
  useEffect(() => { if (quantas > antes.current) ajustar(); antes.current = quantas; }, [quantas, ajustar]);

  const porId = useMemo(() => {
    const m: Record<string, EtapaDoMapa> = {};
    for (const e of nivel.etapas) m[e.id] = e;
    return m;
  }, [nivel]);

  const deslocada = useCallback(
    (e: EtapaDoMapa): EtapaDoMapa => {
      if (!arrasto || !arrasto.moveu || !arrasto.ids.includes(e.id)) return e;
      const c = centroDa(e);
      return { ...e, x: c.cx + arrasto.dx, y: c.cy + arrasto.dy };
    },
    [arrasto],
  );

  // Roda: listener nativo e não passivo, para a página de trás nunca rolar.
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    const roda = (ev: WheelEvent) => {
      ev.preventDefault();
      const { visao: v } = refs.current;
      const r = el.getBoundingClientRect();
      const px = ev.clientX - r.left, py = ev.clientY - r.top;
      // Rolagem fina (trackpad) ou Shift: move o canvas. Roda de mouse e pinça (Ctrl/⌘): zoom no cursor.
      const fina = ev.deltaMode === 0 && Math.abs(ev.deltaY) < 40;
      if (!ev.ctrlKey && !ev.metaKey && (ev.shiftKey || fina || ev.deltaX !== 0)) {
        setVisao({ ...v, x: v.x - (ev.shiftKey && !ev.deltaX ? ev.deltaY : ev.deltaX), y: v.y - (ev.shiftKey ? 0 : ev.deltaY) });
        return;
      }
      const fator = Math.exp(-ev.deltaY * (ev.ctrlKey ? 0.01 : 0.0016));
      const s = Math.min(2.5, Math.max(0.2, v.s * fator));
      setVisao({ s, x: px - (px - v.x) * (s / v.s), y: py - (py - v.y) * (s / v.s) });
    };
    el.addEventListener("wheel", roda, { passive: false });
    return () => el.removeEventListener("wheel", roda);
  }, []);

  const zoomNoCentro = (f: number) => {
    const v = refs.current.visao;
    const px = tam.w / 2, py = (tam.h - RESERVA_EMBAIXO) / 2;
    const s = Math.min(2.5, Math.max(0.2, v.s * f));
    setVisao({ s, x: px - (px - v.x) * (s / v.s), y: py - (py - v.y) * (s / v.s) });
  };

  // Arrasto de cartão e do fundo: ouvintes na janela, para o gesto não se perder quando o mouse sai do cartão.
  const comecarArrasto = (ev: React.PointerEvent, id: string) => {
    if (ev.button !== 0) return;
    ev.stopPropagation();
    const multi = ev.shiftKey || ev.ctrlKey || ev.metaKey;
    const m = refs.current.marcadas;
    if (multi) {
      setMarcadas((a) => (a.includes(id) ? a.filter((x) => x !== id) : [...a, id]));
      return;
    }
    const ids = m.includes(id) ? m : [id];
    if (!m.includes(id)) setMarcadas([]);
    const x0 = ev.clientX, y0 = ev.clientY;
    let moveu = false;
    const mover = (e: PointerEvent) => {
      const s = refs.current.visao.s;
      const dx = (e.clientX - x0) / s, dy = (e.clientY - y0) / s;
      if (!moveu && Math.hypot(e.clientX - x0, e.clientY - y0) > 4) moveu = true;
      if (moveu) setArrasto({ ids, x0, y0, dx, dy, moveu });
    };
    const soltar = (e: PointerEvent) => {
      window.removeEventListener("pointermove", mover);
      window.removeEventListener("pointerup", soltar);
      window.removeEventListener("pointercancel", soltar);
      const s = refs.current.visao.s;
      if (moveu && e.type !== "pointercancel") {
        const dx = (e.clientX - x0) / s, dy = (e.clientY - y0) / s;
        const novas: Record<string, { x: number; y: number }> = {};
        for (const i of ids) {
          const et = refs.current.nivel.etapas.find((q) => q.id === i);
          if (!et) continue;
          const c = centroDa(et);
          novas[i] = { x: encaixar(c.cx + dx), y: encaixar(c.cy + dy) };
        }
        onMover(novas);
      } else if (!moveu) {
        const et = refs.current.nivel.etapas.find((q) => q.id === id);
        const filho = !!et && (!!(refs.current.nivel.filhos && refs.current.nivel.filhos[id]) || !!ETAPAS[et.tipo].abreFilho);
        if (filho) {
          if (espera.current) window.clearTimeout(espera.current);
          espera.current = window.setTimeout(() => { espera.current = null; onClicar(id); }, 240);
        } else onClicar(id);
      }
      setArrasto(null);
    };
    window.addEventListener("pointermove", mover);
    window.addEventListener("pointerup", soltar);
    window.addEventListener("pointercancel", soltar);
  };

  const comecarFundo = (ev: React.PointerEvent) => {
    if (ev.button !== 0) return;
    const x0 = ev.clientX, y0 = ev.clientY, v0 = refs.current.visao;
    let moveu = false;
    const mover = (e: PointerEvent) => {
      if (!moveu && Math.hypot(e.clientX - x0, e.clientY - y0) > 3) moveu = true;
      if (moveu) setVisao({ ...v0, x: v0.x + e.clientX - x0, y: v0.y + e.clientY - y0 });
    };
    const soltar = () => {
      window.removeEventListener("pointermove", mover);
      window.removeEventListener("pointerup", soltar);
      if (!moveu) { setMarcadas([]); onFundo(); }
    };
    window.addEventListener("pointermove", mover);
    window.addEventListener("pointerup", soltar);
  };

  useEffect(() => () => { if (espera.current) window.clearTimeout(espera.current); }, []);

  const coresUsadas = Object.entries(COR_DA_SETA);
  const emArrasto = !!(arrasto && arrasto.moveu);

  return (
    <div
      ref={area}
      className="relative h-full w-full touch-none select-none overflow-hidden overscroll-none bg-white"
      style={{ backgroundImage: "radial-gradient(#DDE1E5 1px, transparent 1px)", backgroundSize: `${GRADE_VISUAL * visao.s}px ${GRADE_VISUAL * visao.s}px`, backgroundPosition: `${visao.x}px ${visao.y}px`, cursor: emArrasto ? "grabbing" : undefined }}
      onPointerDown={comecarFundo}
      data-quadro-do-mapa=""
      data-escala={visao.s.toFixed(3)}
      aria-label={`Canvas: ${nivel.titulo}`}
    >
      <div className="absolute left-0 top-0 origin-top-left" style={{ transform: `translate(${visao.x}px, ${visao.y}px) scale(${visao.s})`, width: 0, height: 0 }}>
        <svg className="pointer-events-none absolute left-0 top-0 overflow-visible" width={1} height={1} aria-hidden="true">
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
            const t = 0.5, u = 0.5;
            const mx = u * u * u * p.de.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * p.para.x;
            const my = u * u * u * p.de.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * p.para.y;
            const largura = s.rotulo ? Math.max(40, s.rotulo.length * 6.2 + 16) : 0;
            return (
              <g key={s.id} data-seta={s.id}>
                <path d={d} fill="none" stroke={cor} strokeWidth={tom === "neutro" ? 1.75 : 2.25} strokeDasharray={tom === "tracejado" ? "6 6" : undefined} markerEnd={`url(#ponta-${tom})`} strokeLinecap="round" />
                {s.rotulo ? (
                  <g transform={`translate(${mx - largura / 2}, ${my - 10})`} data-rotulo-da-seta="">
                    <rect width={largura} height={20} rx={10} fill="#fff" stroke={tom === "neutro" ? "#E1E4E8" : cor} strokeWidth={1} />
                    <text x={largura / 2} y={14} textAnchor="middle" fontSize={11} fontWeight={600} fill={tom === "neutro" ? "#5B6168" : cor} style={{ fontFamily: "inherit" }}>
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
          const movendo = emArrasto && arrasto!.ids.includes(e.id);
          const destaque = selecionada === e.id || marcadas.includes(e.id);
          return (
            <div
              key={e.id}
              className={`absolute ${movendo ? "cursor-grabbing" : "cursor-grab"}`}
              style={{ left: 0, top: 0, transform: `translate3d(${pos.x}px, ${pos.y}px, 0)${movendo ? " scale(1.015)" : ""}`, zIndex: movendo ? 20 : 1, willChange: movendo ? "transform" : undefined, transition: movendo ? "none" : "transform 140ms ease-out", filter: movendo ? "drop-shadow(0 14px 18px rgba(17,17,17,.18))" : undefined }}
              onPointerDown={(ev) => comecarArrasto(ev, e.id)}
              onDoubleClick={() => {
                if (!temFilho) return;
                if (espera.current) { window.clearTimeout(espera.current); espera.current = null; }
                onAbrirCanvas(e.id);
              }}
              role="button"
              tabIndex={0}
              aria-label={`${e.titulo}${temFilho ? " (duplo clique abre o canvas interno)" : ""}`}
              onKeyDown={(k) => {
                if (k.key === "Enter") onClicar(e.id);
                if (k.key === " ") { k.preventDefault(); onClicar(e.id); }
                if (k.key === "ArrowRight" && temFilho && k.shiftKey) onAbrirCanvas(e.id);
              }}
              data-etapa={e.id}
              data-tipo={e.tipo}
              data-x={Math.round(pos.cx)}
              data-y={Math.round(pos.cy)}
            >
              <CartaoDaEtapa e={e} selecionada={destaque} temFilho={temFilho} semPreco={precoJaNaSeta(e0, nivel)} />
            </div>
          );
        })}
      </div>

      {nivel.chips && nivel.chips.length ? (
        <div className="pointer-events-none absolute bottom-[68px] left-1/2 flex max-w-[92%] -translate-x-1/2 flex-wrap justify-center gap-2" data-chips-do-mapa="">
          {nivel.chips.map((c) => (
            <span key={c.rotulo} className="pointer-events-auto rounded-full border border-[#E4E7EA] bg-white/95 px-3 py-1 text-[12px] text-[#3D4247]" title={`fonte: ${c.fonte}`}>
              {c.rotulo}: <b className="text-[#111]">{c.valor ?? "sem dado"}</b>
              {c.fonte === "exemplo" ? <span className="ml-1 text-[10px] font-medium text-[#5A9A5A]">ex.</span> : null}
            </span>
          ))}
        </div>
      ) : null}

      <div className="absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full border border-[#E4E7EA] bg-white p-1 shadow-[0_8px_30px_-12px_rgba(17,17,17,.35)]" onPointerDown={(e) => e.stopPropagation()} data-barra-do-quadro="">
        <button type="button" className="flex h-9 items-center gap-1.5 rounded-full bg-[#111] px-3.5 text-[13px] font-semibold text-white" onClick={ajustar} title="Caber na tela">
          <Maximize className="h-4 w-4" aria-hidden="true" /> Caber na tela
        </button>
        <button type="button" className="flex h-9 w-9 items-center justify-center rounded-full text-[#111] hover:bg-[#F1F3F5]" onClick={() => zoomNoCentro(1 / 1.2)} aria-label="Diminuir zoom">
          <Minus className="h-4 w-4" />
        </button>
        <span className="w-12 text-center text-[12px] tabular-nums text-[#5B6168]">{Math.round(visao.s * 100)}%</span>
        <button type="button" className="flex h-9 w-9 items-center justify-center rounded-full text-[#111] hover:bg-[#F1F3F5]" onClick={() => zoomNoCentro(1.2)} aria-label="Aumentar zoom">
          <Plus className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

const GRADE_VISUAL = 24;

const soValor = (t: string) => t.replace(/^\s*\+/, "").trim().toLowerCase();
/** O preço aparece uma vez só: se a seta que chega já traz esse valor, o cartão não repete a etiqueta. */
function precoJaNaSeta(e: EtapaDoMapa, nivel: NivelDoMapa): boolean {
  if (!e.preco) return false;
  return nivel.setas.some((s) => s.para === e.id && s.rotulo && soValor(s.rotulo) === soValor(e.preco as string));
}
