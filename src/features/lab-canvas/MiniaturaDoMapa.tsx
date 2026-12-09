import { ETAPAS } from "./catalogo";
import { posicaoDa } from "./layout";
import type { EtapaDoMapa, NivelDoMapa, TomDaSeta } from "./tipos";

/**
 * Leva E (INF-26, 08/12): a "cara" real do funil no cartão. SVG desenhado a partir das etapas e setas do mapa
 * (mesma posição do canvas, mesmas cores e ícones do catálogo), sem placeholder de barrinhas.
 */
const COR_DA_SETA: Record<TomDaSeta, string> = { neutro: "#9AA1A8", verde: "#00A500", vermelho: "#D93A3A", tracejado: "#9AA1A8" };
const NOTA = { fundo: "#FFF6CC", borda: "#EBD98A", cor: "#8A6100" };

const curto = (v: string, n: number) => (v.length > n ? `${v.slice(0, n - 1)}…` : v);

function caixa(e: EtapaDoMapa) {
  const p = posicaoDa(e);
  // No cartão, todos viram blocos do mesmo tamanho (fica legível em 300 px de largura).
  const w = e.tipo === "nota" ? 200 : 216;
  const h = e.tipo === "nota" ? 92 : 76;
  return { x: p.cx - w / 2, y: p.cy - h / 2, w, h, cx: p.cx, cy: p.cy };
}

export function MiniaturaDoMapa({ raiz, className = "block h-36 w-full" }: { raiz: NivelDoMapa; className?: string }) {
  const etapas = (raiz?.etapas || []).filter((e) => e.tipo === "nota" || !!ETAPAS[e.tipo]).slice(0, 60);
  if (!etapas.length) return <div className="flex h-36 items-center justify-center text-[12px] text-[#8A9097]" data-miniatura="mapa-vazio">Mapa vazio</div>;
  const caixas = new Map(etapas.map((e) => [e.id, caixa(e)]));
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const c of caixas.values()) { x0 = Math.min(x0, c.x); y0 = Math.min(y0, c.y); x1 = Math.max(x1, c.x + c.w); y1 = Math.max(y1, c.y + c.h); }
  const folga = 28;
  const vb = `${x0 - folga} ${y0 - folga} ${x1 - x0 + folga * 2} ${y1 - y0 + folga * 2}`;
  return (
    <svg viewBox={vb} className={className} preserveAspectRatio="xMidYMid meet" role="img" aria-label={`Mapa do funil com ${etapas.length} etapas`} data-miniatura="mapa">
      <defs>
        {(Object.keys(COR_DA_SETA) as TomDaSeta[]).map((t) => (
          <marker key={t} id={`ponta-${t}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" fill={COR_DA_SETA[t]} />
          </marker>
        ))}
      </defs>
      {(raiz.setas || []).map((s) => {
        const a = caixas.get(s.de);
        const b = caixas.get(s.para);
        if (!a || !b) return null;
        const tom = s.tom || "neutro";
        const sx = a.cx < b.cx ? a.x + a.w : a.cx > b.cx ? a.x : a.cx;
        const ex = a.cx < b.cx ? b.x : a.cx > b.cx ? b.x + b.w : b.cx;
        const sy = a.cx === b.cx ? (a.cy < b.cy ? a.y + a.h : a.y) : a.cy;
        const ey = a.cx === b.cx ? (a.cy < b.cy ? b.y : b.y + b.h) : b.cy;
        const mx = (sx + ex) / 2;
        const d = a.cx === b.cx ? `M${sx},${sy} L${ex},${ey}` : `M${sx},${sy} C${mx},${sy} ${mx},${ey} ${ex},${ey}`;
        return <path key={s.id} d={d} fill="none" stroke={COR_DA_SETA[tom]} strokeWidth={5} strokeDasharray={tom === "tracejado" ? "14 10" : undefined} markerEnd={`url(#ponta-${tom})`} opacity={0.9} />;
      })}
      {etapas.map((e) => {
        const c = caixas.get(e.id)!;
        if (e.tipo === "nota") {
          return (
            <g key={e.id} data-no-da-miniatura="nota">
              <rect x={c.x} y={c.y} width={c.w} height={c.h} rx={14} fill={NOTA.fundo} stroke={NOTA.borda} strokeWidth={3} />
              <text x={c.x + 18} y={c.y + 38} fontSize={22} fontWeight={700} fill={NOTA.cor}>{curto(e.titulo, 16)}</text>
              <rect x={c.x + 18} y={c.y + 54} width={c.w - 60} height={8} rx={4} fill={NOTA.borda} />
              <rect x={c.x + 18} y={c.y + 70} width={c.w - 100} height={8} rx={4} fill={NOTA.borda} />
            </g>
          );
        }
        const def = ETAPAS[e.tipo];
        const Icone = def.icone;
        return (
          <g key={e.id} data-no-da-miniatura={e.tipo}>
            <rect x={c.x} y={c.y} width={c.w} height={c.h} rx={18} fill="#FFFFFF" stroke="#E2E5E8" strokeWidth={3} />
            <rect x={c.x + 12} y={c.y + 12} width={52} height={52} rx={14} fill={def.fundo} />
            <Icone x={c.x + 24} y={c.y + 24} width={28} height={28} color={def.cor} strokeWidth={2.4} />
            <text x={c.x + 76} y={c.y + 34} fontSize={20} fontWeight={700} fill="#16181A">{curto(e.titulo.replace(/^(Principal|Entrada):\s*/i, ""), 13)}</text>
            <text x={c.x + 76} y={c.y + 60} fontSize={17} fill={e.preco ? "#007A00" : "#6B7178"}>{curto(e.preco || def.rotulo, 15)}</text>
          </g>
        );
      })}
    </svg>
  );
}
