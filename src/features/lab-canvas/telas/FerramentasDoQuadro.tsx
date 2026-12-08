import { useEffect, useRef, useState } from "react";
import { AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignHorizontalSpaceAround, AlignStartHorizontal, AlignStartVertical, AlignVerticalSpaceAround, Copy, Group, LayoutPanelLeft, Maximize2, Minimize2, Palette, Pencil, Shapes, Trash2, Ungroup, X } from "lucide-react";
import type { ModoDeAlinhar } from "../notas";
import { COR_DA_SETA, CORES_LIVRES, ICONES_LIVRES, ETAPAS } from "../catalogo";
import { caixaDoNivel, posicaoDa } from "../layout";
import type { EtapaDoMapa, NivelDoMapa, SetaDoMapa, TamanhoDaEtapa, TomDaSeta } from "../tipos";

/** Vidro dos flutuantes: branco ~92% com desfoque; a leitura vem antes do efeito. */
// Leva C: editor por cima dos cartões fica branco cheio (o vidro deixava passar o texto do cartão de trás, o "13" em 1280).
export const FIRME = "border border-[#E4E7EA] bg-white shadow-[0_18px_50px_-18px_rgba(17,17,17,.35)]";
export const VIDRO = "border border-white/70 bg-white/[0.92] shadow-[0_18px_50px_-18px_rgba(17,17,17,.35)] backdrop-blur-xl supports-[backdrop-filter]:bg-white/[0.88]";

const BOTAO = "flex h-9 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium text-[#1F2328] hover:bg-[#EEF0F2] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#00A500]";

// ------------------------------------------------------------------ barra da seleção

interface PropsBarra {
  etapas: EtapaDoMapa[];
  agrupadas: boolean;
  onRenomear: () => void;
  onMudar: (patch: Partial<EtapaDoMapa>) => void;
  onDuplicar: () => void;
  onAgrupar: () => void;
  /** INF-27: alinhar e distribuir (2 ou mais; distribuir pede 3). */
  onAlinhar?: (modo: ModoDeAlinhar) => void;
  onDesagrupar: () => void;
  onApagar: () => void;
  onAbrir: () => void;
  onFechar: () => void;
}

const ALINHAR: { modo: ModoDeAlinhar; nome: string; Icone: typeof Copy; minimo: number }[] = [
  { modo: "esquerda", nome: "Alinhar à esquerda", Icone: AlignStartVertical, minimo: 2 },
  { modo: "centro", nome: "Centralizar na horizontal", Icone: AlignCenterVertical, minimo: 2 },
  { modo: "direita", nome: "Alinhar à direita", Icone: AlignEndVertical, minimo: 2 },
  { modo: "topo", nome: "Alinhar em cima", Icone: AlignStartHorizontal, minimo: 2 },
  { modo: "meio", nome: "Centralizar na vertical", Icone: AlignCenterHorizontal, minimo: 2 },
  { modo: "base", nome: "Alinhar embaixo", Icone: AlignEndHorizontal, minimo: 2 },
  { modo: "distribuir_h", nome: "Distribuir na horizontal", Icone: AlignHorizontalSpaceAround, minimo: 3 },
  { modo: "distribuir_v", nome: "Distribuir na vertical", Icone: AlignVerticalSpaceAround, minimo: 3 },
];

export function BarraDeSelecao({ etapas, agrupadas, onRenomear, onMudar, onDuplicar, onAgrupar, onAlinhar, onDesagrupar, onApagar, onAbrir, onFechar }: PropsBarra) {
  const [aberto, setAberto] = useState<null | "cor" | "icone" | "alinhar">(null);
  const uma = etapas.length === 1 ? etapas[0] : null;
  const tamanho: TamanhoDaEtapa = (uma && uma.tamanho) || "normal";
  const proximo: Record<TamanhoDaEtapa, TamanhoDaEtapa> = { compacto: "normal", normal: "grande", grande: "compacto" };
  return (
    <div className={`relative flex items-center gap-0.5 rounded-full p-1 ${VIDRO}`} role="toolbar" aria-label="Personalizar a seleção" data-barra-da-selecao="" onPointerDown={(e) => e.stopPropagation()}>
      {uma ? <button type="button" className="flex h-9 items-center gap-1.5 rounded-full bg-[#111] px-3.5 text-[13px] font-semibold text-white hover:bg-[#2B2F33]" onClick={onAbrir} data-abrir-selecao="">Abrir</button> : <span className="px-3 text-[12.5px] font-semibold text-[#3D4247]">{etapas.length} selecionadas</span>}
      {uma ? <button type="button" className={BOTAO} onClick={onRenomear} title="Renomear (F2)" data-renomear=""><Pencil className="h-4 w-4" aria-hidden="true" />Renomear</button> : null}
      <button type="button" className={BOTAO} onClick={() => setAberto(aberto === "cor" ? null : "cor")} aria-expanded={aberto === "cor"} data-escolher-cor=""><Palette className="h-4 w-4" aria-hidden="true" />Cor</button>
      <button type="button" className={BOTAO} onClick={() => setAberto(aberto === "icone" ? null : "icone")} aria-expanded={aberto === "icone"} data-escolher-icone=""><Shapes className="h-4 w-4" aria-hidden="true" />Ícone</button>
      <button type="button" className={BOTAO} onClick={() => onMudar({ tamanho: proximo[tamanho], largura: undefined, altura: undefined })} title="Tamanho: compacto, normal, grande" data-mudar-tamanho={tamanho}>
        {tamanho === "grande" ? <Minimize2 className="h-4 w-4" aria-hidden="true" /> : <Maximize2 className="h-4 w-4" aria-hidden="true" />}
        {tamanho === "compacto" ? "Compacto" : tamanho === "grande" ? "Grande" : "Normal"}
      </button>
      {onAlinhar && etapas.length >= 2 ? <button type="button" className={BOTAO} onClick={() => setAberto(aberto === "alinhar" ? null : "alinhar")} aria-expanded={aberto === "alinhar"} title="Alinhar e distribuir" data-abrir-alinhar=""><LayoutPanelLeft className="h-4 w-4" aria-hidden="true" />Alinhar</button> : null}
      <button type="button" className={BOTAO} onClick={onDuplicar} title="Duplicar (Ctrl+D)" data-duplicar=""><Copy className="h-4 w-4" aria-hidden="true" /></button>
      {agrupadas
        ? <button type="button" className={BOTAO} onClick={onDesagrupar} title="Desagrupar" data-desagrupar=""><Ungroup className="h-4 w-4" aria-hidden="true" /></button>
        : <button type="button" className={BOTAO} onClick={onAgrupar} title="Agrupar" data-agrupar=""><Group className="h-4 w-4" aria-hidden="true" /></button>}
      <button type="button" className={`${BOTAO} text-[#B42318] hover:bg-[#FDECEC]`} onClick={onApagar} title="Apagar (Delete)" data-apagar-selecao=""><Trash2 className="h-4 w-4" aria-hidden="true" /></button>
      <button type="button" className={BOTAO} onClick={onFechar} aria-label="Fechar a barra"><X className="h-4 w-4" /></button>

      {aberto === "cor" ? (
        <div className={`absolute left-1/2 top-full mt-2 flex -translate-x-1/2 gap-1.5 rounded-2xl p-2 ${VIDRO}`} data-paleta-de-cores="">
          <button type="button" onClick={() => { onMudar({ cor: null }); setAberto(null); }} className="h-8 rounded-full border border-[#D9DDE1] bg-white px-2.5 text-[12px] text-[#3D4247]">Padrão</button>
          {CORES_LIVRES.map((c) => (
            <button key={c.cor} type="button" title={c.nome} aria-label={c.nome} onClick={() => { onMudar({ cor: c.cor }); setAberto(null); }} className="h-8 w-8 rounded-full border-2 border-white shadow-sm" style={{ background: `linear-gradient(135deg, ${c.fundo} 50%, ${c.cor} 50%)` }} />
          ))}
        </div>
      ) : null}
      {aberto === "alinhar" && onAlinhar ? (
        <div className={`absolute left-1/2 top-full mt-2 flex -translate-x-1/2 gap-1 rounded-xl p-1.5 ${FIRME}`} data-paleta-de-alinhar="">
          {ALINHAR.map(({ modo, nome, Icone, minimo }) => (
            <button key={modo} type="button" disabled={etapas.length < minimo} onClick={() => { onAlinhar(modo); setAberto(null); }} className="flex h-9 w-9 items-center justify-center rounded-xl text-[#111] hover:bg-[#EEF0F2] disabled:opacity-30" aria-label={nome} title={etapas.length < minimo ? `${nome} (selecione 3 ou mais)` : nome} data-alinhar={modo}>
              <Icone className="h-[18px] w-[18px]" aria-hidden="true" />
            </button>
          ))}
        </div>
      ) : null}
      {aberto === "icone" ? (
        <div className={`absolute left-1/2 top-full mt-2 grid w-[296px] -translate-x-1/2 grid-cols-7 gap-1 rounded-2xl p-2 ${VIDRO}`} data-paleta-de-icones="">
          <button type="button" onClick={() => { onMudar({ icone: null }); setAberto(null); }} className="col-span-7 h-8 rounded-xl text-[12px] text-[#3D4247] hover:bg-[#EEF0F2]">Ícone padrão do tipo</button>
          {Object.entries(ICONES_LIVRES).map(([k, I]) => (
            <button key={k} type="button" aria-label={k} title={k} onClick={() => { onMudar({ icone: k }); setAberto(null); }} className="flex h-9 w-9 items-center justify-center rounded-xl text-[#2B2F33] hover:bg-[#EEF0F2]">
              <I className="h-[18px] w-[18px]" aria-hidden="true" />
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

// ------------------------------------------------------------------ editor da seta

const ESTILOS: { tom: TomDaSeta; nome: string }[] = [
  { tom: "neutro", nome: "Sólida" },
  { tom: "tracejado", nome: "Tracejada" },
  { tom: "verde", nome: "Sucesso" },
  { tom: "vermelho", nome: "Recusa" },
];

export function EditorDeSeta({ seta, de, para, onMudar, onApagar, onFechar }: { seta: SetaDoMapa; de: string; para: string; onMudar: (p: Partial<SetaDoMapa>) => void; onApagar: () => void; onFechar: () => void }) {
  const primeiro = useRef<HTMLInputElement>(null);
  useEffect(() => { primeiro.current?.focus({ preventScroll: true }); }, [seta.id]);
  return (
    <div className={`w-[300px] rounded-2xl p-3 ${FIRME}`} role="dialog" aria-label="Editar a conexão" data-editor-da-seta={seta.id} onPointerDown={(e) => e.stopPropagation()}>
      <div className="mb-2 flex items-center gap-2">
        <p className="min-w-0 flex-1 truncate text-[12.5px] text-[#4A5057]"><b className="text-[#111]">{de}</b> → <b className="text-[#111]">{para}</b></p>
        <button type="button" onClick={onFechar} className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-[#EEF0F2]" aria-label="Fechar"><X className="h-4 w-4" /></button>
      </div>
      <div className="grid grid-cols-12 gap-2">
        <label className="col-span-7 text-[11.5px] font-medium text-[#4A5057]">Rótulo
          <input ref={primeiro} value={seta.rotulo || ""} maxLength={40} onChange={(e) => onMudar({ rotulo: e.target.value })} placeholder="Ex.: comprou" className="mt-1 h-9 w-full rounded-xl border border-[#D9DDE1] bg-white px-2.5 text-[13.5px] text-[#111] outline-none focus:border-[#111]" data-rotulo-da-conexao="" />
        </label>
        <label className="col-span-5 text-[11.5px] font-medium text-[#4A5057]">Valor
          <input value={seta.valor || ""} maxLength={40} onChange={(e) => onMudar({ valor: e.target.value })} placeholder="Ex.: 30%" className="mt-1 h-9 w-full rounded-xl border border-[#D9DDE1] bg-white px-2.5 text-[13.5px] text-[#111] outline-none focus:border-[#111]" data-valor-da-conexao="" />
        </label>
        <div className="col-span-12 grid grid-cols-4 gap-1.5" role="radiogroup" aria-label="Estilo">
          {ESTILOS.map((x) => {
            const ativo = (seta.tom || "neutro") === x.tom;
            const cor = COR_DA_SETA[x.tom];
            return (
              <button key={x.tom} type="button" role="radio" aria-checked={ativo} onClick={() => onMudar({ tom: x.tom })} className={`flex flex-col items-center gap-1 rounded-xl border px-1 py-1.5 text-[11.5px] ${ativo ? "border-[#111] bg-white font-semibold text-[#111]" : "border-transparent text-[#4A5057] hover:bg-[#EEF0F2]"}`} data-estilo-da-conexao={x.tom}>
                <svg width="40" height="8" aria-hidden="true"><line x1="2" y1="4" x2="38" y2="4" stroke={cor} strokeWidth="2.5" strokeDasharray={x.tom === "tracejado" ? "5 4" : undefined} strokeLinecap="round" /></svg>
                {x.nome}
              </button>
            );
          })}
        </div>
        <button type="button" onClick={onApagar} className="col-span-12 flex h-9 items-center justify-center gap-1.5 rounded-xl text-[13px] font-medium text-[#B42318] hover:bg-[#FDECEC]" data-apagar-conexao=""><Trash2 className="h-4 w-4" aria-hidden="true" />Apagar a conexão</button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ minimapa

const MINI = { w: 184, h: 116 };

export function Minimapa({ nivel, visao, tela, onCentrar }: { nivel: NivelDoMapa; visao: { s: number; x: number; y: number }; tela: { w: number; h: number }; onCentrar: (x: number, y: number) => void }) {
  if (!nivel.etapas.length || !tela.w) return null;
  const c = caixaDoNivel(nivel);
  const vx = -visao.x / visao.s, vy = -visao.y / visao.s, vw = tela.w / visao.s, vh = tela.h / visao.s;
  const x0 = Math.min(c.x, vx), y0 = Math.min(c.y, vy);
  const x1 = Math.max(c.x + c.w, vx + vw), y1 = Math.max(c.y + c.h, vy + vh);
  const k = Math.min(MINI.w / (x1 - x0), MINI.h / (y1 - y0));
  const ox = (MINI.w - (x1 - x0) * k) / 2, oy = (MINI.h - (y1 - y0) * k) / 2;
  const px = (x: number) => ox + (x - x0) * k, py = (y: number) => oy + (y - y0) * k;
  return (
    <div className={`absolute bottom-4 left-4 hidden rounded-2xl p-1.5 sm:block ${VIDRO}`} onPointerDown={(e) => e.stopPropagation()} data-minimapa="">
      <svg
        width={MINI.w}
        height={MINI.h}
        className="cursor-pointer"
        role="img"
        aria-label="Mini-mapa: clique para ir até o ponto"
        onClick={(ev) => {
          const r = (ev.currentTarget as SVGSVGElement).getBoundingClientRect();
          onCentrar(x0 + (ev.clientX - r.left - ox) / k, y0 + (ev.clientY - r.top - oy) / k);
        }}
      >
        {nivel.etapas.map((e) => {
          const p = posicaoDa(e);
          const canal = ETAPAS[e.tipo].forma === "canal";
          return <rect key={e.id} x={px(p.x)} y={py(p.y)} width={Math.max(3, p.w * k)} height={Math.max(3, p.h * k)} rx={canal ? (p.w * k) / 2 : 2} fill={e.tipo === "nota" ? "#F5E6A3" : "#C9CED4"} />;
        })}
        <rect x={px(vx)} y={py(vy)} width={vw * k} height={vh * k} fill="rgba(0,165,0,.06)" stroke="#00A500" strokeWidth={1.5} rx={3} />
      </svg>
    </div>
  );
}
