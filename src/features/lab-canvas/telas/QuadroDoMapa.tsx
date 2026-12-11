import type { ContextoDoLink } from "../ligar-pagina";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Activity, LayoutGrid, Map as MapIcon, Maximize, Minus, Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import { deslocamentoDoGrupo, etapasNaCaixa, type CaixaDeSelecao } from "../selecao";
import { COR_DA_SETA, ETAPAS } from "../catalogo";
import { agruparPorDestino, curvaDaSeta, caixaDoNivel, centroDa, distribuir, encaixar, escalaParaCaber, medidaDaAlca, pontaDaSeta, posicaoDa, posicaoDoRotulo, posicaoDaVista, setasVisiveis, tamanhoDa } from "../layout";
import { alinharEtapas, caixasDasSecoes, type ModoDeAlinhar } from "../notas";
import type { FunilAoVivo, PapelDoFunil } from "../funil-ao-vivo";
import { montarCamada, unirCaixas, type Retangulo } from "../funil-camada";
import type { EtapaDoMapa, GrupoDoMapa, NivelDoMapa, SetaDoMapa } from "../tipos";
import CamadaAoVivo, { LegendaDaTrilha } from "./CamadaAoVivo";
import CartaoDaEtapa from "./CartaoDaEtapa";
import JanelaDeLeads from "./JanelaDeLeads";
import { BarraDeSelecao, EditorDeSeta, Minimapa } from "./FerramentasDoQuadro";

/**
 * Canvas cinza com pontos discretos e títulos livres por seção (Status, Canal, Esteira,
 * Dor/Promessa/Copy, ICPs, Landing, Criativos, KPIs, Travas, Depende do Almir, Próximo passo).
 * - Alça no canto de baixo à direita: muda largura e altura do cartão ou da nota (salvo no canvas).
 * - "Organizar" arruma tudo em colunas alinhadas; a barra da seleção alinha e distribui.
 * - Distribui o funil pela tela inteira (a grade estica até preencher largura e altura; zoom 75–100%).
 * - Clique abre o conteúdo direto (uso). Shift/Ctrl/⌘ ou o lápis do cartão só seleciona (barra de personalizar).
 * - Alças nos 4 lados: arraste até outra etapa para criar a conexão (sem duplicar e sem ligar nela mesma).
 * - Clique na seta seleciona: rótulo, valor, estilo e apagar (Delete também apaga).
 * - Arrastar cartão move em tempo real e encaixa na grade de 16 px; arrastar o fundo move o canvas.
 * - Duplo clique entra no canvas de dentro; numa nota/texto, edita o texto.
 */

export const FUNDO_DO_CANVAS = "#C2C6CB";
export const COR_DA_CONTAGEM = "#3D4247";
const DICA_DO_QUADRO = "Arraste o fundo para mover o canvas · Shift+arrastar seleciona vários · Espaço+arrastar também move";
const TEXTO_DA_SETA = { neutro: "#4A5057", verde: "#007A00", vermelho: "#B03A36", tracejado: "#4A5057" } as const;

interface Props {
  contextoDoLink?: ContextoDoLink;
  nivel: NivelDoMapa;
  selecionada: string | null;
  onClicar: (id: string) => void;
  onAbrirCanvas: (id: string) => void;
  onFundo: () => void;
  onMover: (novas: Record<string, { x: number; y: number }>) => void;
  onLigar?: (de: string, para: string) => void;
  onMudarSeta?: (id: string, patch: Partial<SetaDoMapa>) => void;
  onApagarSeta?: (id: string) => void;
  onMudarEtapas?: (ids: string[], patch: Partial<EtapaDoMapa>) => void;
  onDuplicar?: (ids: string[]) => void;
  onAgrupar?: (ids: string[]) => void;
  onDesagrupar?: (ids: string[]) => void;
  onApagar?: (ids: string[]) => void;
  onMudarGrupo?: (id: string, patch: Partial<GrupoDoMapa>) => void;
  /** INF-27: arrumar o nível em colunas por seção. */
  onOrganizar?: () => void;
  /** INF-28: nós ao vivo (CRM, Rafael, n8n) por cima do funil. Só no primeiro nível de um mapa de funil; só leitura. */
  funil?: { dados: FunilAoVivo; produtoNome: string; slug: string | null };
  /** Chave que, quando muda, volta ao "caber na tela" (troca de nível). */
  chaveDoAjuste: string;
}

type Visao = { s: number; x: number; y: number };
type Arrasto = { ancoraId: string; ids: string[]; dx: number; dy: number; moveu: boolean };
type Redimensionando = { id: string; x0: number; y0: number; w: number; h: number };
type Ligando = { de: string; x0: number; y0: number; x: number; y: number; alvo: string | null };
const RESERVA_EMBAIXO = 16;
/** Altura (px da tela) da faixa de legenda da trilha ao vivo, no alto do canvas. */
const RESERVA_DA_LEGENDA = 56;
const LADOS = [
  { lado: "cima", cls: "left-1/2 top-0 -translate-x-1/2 -translate-y-1/2" },
  { lado: "direita", cls: "right-0 top-1/2 translate-x-1/2 -translate-y-1/2" },
  { lado: "baixo", cls: "bottom-0 left-1/2 -translate-x-1/2 translate-y-1/2" },
  { lado: "esquerda", cls: "left-0 top-1/2 -translate-x-1/2 -translate-y-1/2" },
] as const;

const digitando = (t: EventTarget | null) => {
  const el = t as HTMLElement | null;
  return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable);
};

export default function QuadroDoMapa(p: Props) {
  const { nivel: nivelSalvo, selecionada, onClicar, onAbrirCanvas, onFundo, onMover, chaveDoAjuste } = p;
  const area = useRef<HTMLDivElement>(null);
  const [tam, setTam] = useState({ w: 0, h: 0 });
  const [visao, setVisao] = useState<Visao>({ s: 1, x: 0, y: 0 });
  const [arrasto, setArrasto] = useState<Arrasto | null>(null);
  const [caixa, setCaixa] = useState<CaixaDeSelecao | null>(null);
  const [espaco, setEspaco] = useState(false);
  const espacoRef = useRef(false);
  const [panAtivo, setPanAtivo] = useState(false);
  const cancelarFundo = useRef<(() => void) | null>(null);
  const direitoArrastado = useRef(false);
  const [marcadas, setMarcadas] = useState<string[]>([]);
  const [setaAtiva, setSetaAtiva] = useState<string | null>(null);
  const [ligando, setLigando] = useState<Ligando | null>(null);
  const [renomeando, setRenomeando] = useState<string | null>(null);
  const [redim, setRedim] = useState<Redimensionando | null>(null);
  const [aoVivoLigado, setAoVivoLigado] = useState(true);
  const [leadsAberto, setLeadsAberto] = useState<PapelDoFunil | null>(null);
  const funil = p.funil || null;
  const camadaOn = !!funil && aoVivoLigado;

  // O funil distribuído na área útil: as etapas da grade esticam até ocupar a tela inteira.
  const util = useMemo(() => ({ w: tam.w, h: Math.max(120, tam.h - RESERVA_EMBAIXO) }), [tam.w, tam.h]);
  const distribuido = useMemo(() => distribuir(nivelSalvo, util).nivel, [nivelSalvo, util]);
  const [alturasExibidas, setAlturasExibidas] = useState<Record<string, number>>({});
  // Injeta depois da distribuição: a medição nunca desloca os centros nem entra no mapa salvo.
  const nivel = useMemo(() => ({ ...distribuido, etapas: distribuido.etapas.map(e =>
    ETAPAS[e.tipo].forma === "pagina" && typeof e.altura !== "number" && alturasExibidas[e.id] !== undefined
      ? { ...e, alturaDeExibicao: alturasExibidas[e.id] } : e,
  ) }), [distribuido, alturasExibidas]);

  useLayoutEffect(() => {
    const elementos = area.current?.querySelectorAll<HTMLElement>("[data-medida-do-cartao]");
    if (!elementos) return;
    const medir = () => {
      const medidas: Record<string, number> = {};
      elementos.forEach(el => {
        const id = el.dataset.medidaDoCartao!;
        const e = distribuido.etapas.find(e => e.id === id);
        if (!e || typeof e.altura === "number") return;
        // offsetHeight não inclui o zoom do canvas; +2 são as bordas externas.
        medidas[id] = Math.max(tamanhoDa({ ...e, alturaDeExibicao: undefined }).h, el.offsetHeight + 2);
      });
      setAlturasExibidas(antes => {
        const mudou = Object.keys(antes).length !== Object.keys(medidas).length || Object.entries(medidas).some(([id, h]) => antes[id] === undefined || Math.abs(antes[id] - h) >= 1);
        return mudou ? medidas : antes;
      });
    };
    medir();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(medir);
    elementos.forEach(el => ro.observe(el));
    return () => ro.disconnect();
  }, [distribuido, chaveDoAjuste]);

  const setasExibidas = useMemo(() => setasVisiveis(nivel.setas), [nivel.setas]);

  const camadaCaixa = useRef<Retangulo | null>(null);
  const camadaLigada = useRef(false);
  camadaLigada.current = camadaOn;
  const refs = useRef({ visao, arrasto, nivel, nivelSalvo, marcadas, setaAtiva, p });
  refs.current = { visao, arrasto, nivel, nivelSalvo, marcadas, setaAtiva, p };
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
    const topo = camadaLigada.current ? RESERVA_DA_LEGENDA : 0;
    const a = { w: el.clientWidth, h: Math.max(120, el.clientHeight - RESERVA_EMBAIXO - topo) };
    const c0 = caixaDoNivel(n);
    // Folga em cima para o nome das colunas de seção (INF-27). Com os nós ao vivo ligados, a caixa inclui a faixa deles.
    const c = unirCaixas({ x: c0.x - 8, y: c0.y - 40, w: c0.w + 16, h: c0.h + 48 }, camadaLigada.current ? camadaCaixa.current : null);
    const s = escalaParaCaber(a, { w: c.w + 24, h: c.h });
    const v = posicaoDaVista(a, c, s);
    setVisao({ s, x: v.x, y: v.y + topo });
  }, []);

  useEffect(() => {
    if (!tam.w) return;
    if (!jaAjustou.current) { jaAjustou.current = true; ajustar(); }
  }, [tam.w, ajustar]);
  const mexeu = useRef(false);
  useEffect(() => { if (jaAjustou.current && !mexeu.current) ajustar(); }, [tam.w, tam.h, alturasExibidas, ajustar]);
  useEffect(() => { if (jaAjustou.current) ajustar(); mexeu.current = false; setMarcadas([]); setSetaAtiva(null); setRenomeando(null); }, [chaveDoAjuste, ajustar]);
  const quantas = nivel.etapas.length;
  const antes = useRef(quantas);
  useEffect(() => { if (quantas > antes.current && !mexeu.current) ajustar(); antes.current = quantas; }, [quantas, ajustar]);
  // Seleção que aponta para etapa apagada some.
  useEffect(() => {
    setMarcadas((m) => { const f = m.filter((id) => nivel.etapas.some((e) => e.id === id)); return f.length === m.length ? m : f; });
    if (setaAtiva && !nivel.setas.some((s) => s.id === setaAtiva)) setSetaAtiva(null);
  }, [nivel, setaAtiva]);

  const porId = useMemo(() => {
    const m: Record<string, EtapaDoMapa> = {};
    for (const e of nivel.etapas) m[e.id] = e;
    return m;
  }, [nivel]);

  const centrosDoArrasto = useMemo(() => arrasto?.moveu
    ? deslocamentoDoGrupo(nivel.etapas, arrasto.ids, arrasto.ancoraId, arrasto.dx, arrasto.dy, false)
    : {}, [arrasto, nivel.etapas]);

  const deslocada = useCallback(
    (e: EtapaDoMapa): EtapaDoMapa => {
      if (redim && redim.id === e.id) {
        const m = medidaDaAlca(e, redim.w, redim.h);
        return { ...e, ...m, x: redim.x0 + m.largura / 2, y: redim.y0 + m.altura / 2 };
      }
      if (!arrasto || !arrasto.moveu || !arrasto.ids.includes(e.id)) return e;
      return { ...e, ...centrosDoArrasto[e.id] };
    },
    [arrasto, redim, centrosDoArrasto],
  );

  const mundo = useCallback((cx: number, cy: number) => {
    const el = area.current!;
    const r = el.getBoundingClientRect();
    const v = refs.current.visao;
    return { x: (cx - r.left - v.x) / v.s, y: (cy - r.top - v.y) / v.s };
  }, []);

  // Roda: listener nativo e não passivo, para a página de trás nunca rolar.
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    const roda = (ev: WheelEvent) => {
      if ((ev.target as HTMLElement).closest("[data-sem-roda]")) return;
      // Nota com texto maior que ela: a roda rola o texto, não o canvas (sem Ctrl, que é zoom).
      const rola = (ev.target as HTMLElement).closest("[data-rola-dentro]") as HTMLElement | null;
      if (rola && !ev.ctrlKey && !ev.metaKey && rola.scrollHeight > rola.clientHeight + 1) {
        const desce = ev.deltaY > 0;
        const podeRolar = desce ? rola.scrollTop + rola.clientHeight < rola.scrollHeight - 1 : rola.scrollTop > 0;
        if (podeRolar) return;
      }
      ev.preventDefault();
      const { visao: v } = refs.current;
      const r = el.getBoundingClientRect();
      const px = ev.clientX - r.left, py = ev.clientY - r.top;
      const fina = ev.deltaMode === 0 && Math.abs(ev.deltaY) < 40;
      if (!ev.ctrlKey && !ev.metaKey && (ev.shiftKey || fina || ev.deltaX !== 0)) {
        mexeu.current = true;
        setVisao({ ...v, x: v.x - (ev.shiftKey && !ev.deltaX ? ev.deltaY : ev.deltaX), y: v.y - (ev.shiftKey ? 0 : ev.deltaY) });
        return;
      }
      const fator = Math.exp(-ev.deltaY * (ev.ctrlKey ? 0.01 : 0.0016));
      mexeu.current = true;
      const s = Math.min(2.5, Math.max(0.2, v.s * fator));
      setVisao({ s, x: px - (px - v.x) * (s / v.s), y: py - (py - v.y) * (s / v.s) });
    };
    el.addEventListener("wheel", roda, { passive: false });
    return () => el.removeEventListener("wheel", roda);
  }, []);

  // Teclado do canvas: Delete apaga a seta ou a seleção, F2 renomeia, Ctrl+D duplica, Esc limpa.
  useEffect(() => {
    const tecla = (ev: KeyboardEvent) => {
      if (digitando(ev.target) || document.querySelector("[data-painel-da-etapa]")) return;
      if (ev.code === "Space" || ev.key === " ") {
        // Espaço+arrastar move o canvas, mas só com o foco no próprio canvas/página: em botão, link ou cartão o Espaço segue sendo "ativar".
        const alvo = ev.target instanceof HTMLElement ? ev.target : null;
        const livre = !alvo || alvo === document.body || alvo === document.documentElement || alvo === area.current || (!!area.current && area.current.contains(alvo) && !alvo.closest("button, a, select, summary, [role=button], [data-etapa]"));
        if (ev.defaultPrevented || !livre) return;
        ev.preventDefault(); espacoRef.current = true; setEspaco(true); return;
      }
      const { marcadas: m, setaAtiva: sa, p: pr } = refs.current;
      if (ev.key === "Delete" || ev.key === "Backspace") {
        if (sa) { ev.preventDefault(); pr.onApagarSeta?.(sa); setSetaAtiva(null); }
        else if (m.length) { ev.preventDefault(); pr.onApagar?.(m); setMarcadas([]); }
      } else if (ev.key === "Escape") { cancelarFundo.current?.(); setCaixa(null); setMarcadas([]); setSetaAtiva(null); setRenomeando(null); }
      else if (ev.key === "F2" && m.length === 1) { ev.preventDefault(); setRenomeando(m[0]); }
      else if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "d" && m.length) { ev.preventDefault(); pr.onDuplicar?.(m); }
    };
    const soltarEspaco = (ev: KeyboardEvent) => { if (ev.code === "Space" || ev.key === " ") { espacoRef.current = false; setEspaco(false); } };
    const desfocar = () => { espacoRef.current = false; setEspaco(false); cancelarFundo.current?.(); };
    window.addEventListener("keydown", tecla);
    window.addEventListener("keyup", soltarEspaco);
    window.addEventListener("blur", desfocar);
    return () => { window.removeEventListener("keydown", tecla); window.removeEventListener("keyup", soltarEspaco); window.removeEventListener("blur", desfocar); cancelarFundo.current?.(); };

  }, []);

  const zoomNoCentro = (f: number) => {
    const v = refs.current.visao;
    const px = tam.w / 2, py = (tam.h - RESERVA_EMBAIXO) / 2;
    mexeu.current = true;
    const s = Math.min(2.5, Math.max(0.2, v.s * f));
    setVisao({ s, x: px - (px - v.x) * (s / v.s), y: py - (py - v.y) * (s / v.s) });
  };

  /** Posições para gravar: as arrastadas e, no primeiro arrasto, todas as que ainda estavam na grade. */
  const congelar = (moveis: Record<string, { x: number; y: number }>) => {
    const novas: Record<string, { x: number; y: number }> = {};
    const { nivel: n, nivelSalvo: salvo } = refs.current;
    for (const e of n.etapas) {
      const original = salvo.etapas.find((q) => q.id === e.id);
      if (original && (typeof original.x !== "number" || typeof original.y !== "number")) {
        const c = centroDa(e);
        novas[e.id] = { x: encaixar(c.cx), y: encaixar(c.cy) };
      }
    }
    return { ...novas, ...moveis };
  };

  const comecarArrasto = (ev: React.PointerEvent, id: string, idsDoGrupo?: string[]) => {
    if (ev.button !== 0) return;
    if (ev.pointerType === "mouse" && !digitando(ev.target)) {
      ev.preventDefault();
      // Sem o foco nativo (preventDefault), o foco vai ao próprio cartão: Delete/F2 atuam na seleção, não no último campo.
      if (!idsDoGrupo) (ev.currentTarget as HTMLElement).focus({ preventScroll: true });
    }
    ev.stopPropagation();
    setSetaAtiva(null);
    const multi = ev.shiftKey || ev.ctrlKey || ev.metaKey;
    const m = refs.current.marcadas;
    if (multi && !idsDoGrupo) {
      setMarcadas((a) => (a.includes(id) ? a.filter((x) => x !== id) : [...a, id]));
      return;
    }
    const ids = idsDoGrupo || (m.includes(id) ? m : [id]);
    if (!idsDoGrupo && !m.includes(id)) setMarcadas([]);
    // INF-35: no chip "Ligar página"/"Trocar" o cartão ainda arrasta; sem mover, o clique é do botão (abre o popover), não da etapa.
    const noGatilhoDoLink = !!(ev.target as Element | null)?.closest?.("[data-ligar-pagina],[data-trocar-pagina]");
    const x0 = ev.clientX, y0 = ev.clientY;
    let moveu = false;
    const mover = (e: PointerEvent) => {
      const s = refs.current.visao.s;
      const dx = (e.clientX - x0) / s, dy = (e.clientY - y0) / s;
      if (!moveu && Math.hypot(e.clientX - x0, e.clientY - y0) > 4) moveu = true;
      if (moveu) setArrasto({ ancoraId: id, ids, dx, dy, moveu });
    };
    const soltar = (e: PointerEvent) => {
      window.removeEventListener("pointermove", mover);
      window.removeEventListener("pointerup", soltar);
      window.removeEventListener("pointercancel", soltar);
      const s = refs.current.visao.s;
      if (moveu && e.type !== "pointercancel") {
        const dx = (e.clientX - x0) / s, dy = (e.clientY - y0) / s;
        const moveis = deslocamentoDoGrupo(refs.current.nivel.etapas, ids, id, dx, dy);
        onMover(congelar(moveis));
      } else if (!moveu && !idsDoGrupo && !noGatilhoDoLink) {
        const et = refs.current.nivel.etapas.find((q) => q.id === id);
        if (et && et.tipo === "nota") { setMarcadas([id]); }
        else {
          const filho = !!et && (!!(refs.current.nivel.filhos && refs.current.nivel.filhos[id]) || !!ETAPAS[et.tipo].abreFilho);
          if (filho) {
            if (espera.current) window.clearTimeout(espera.current);
            espera.current = window.setTimeout(() => { espera.current = null; onClicar(id); }, 240);
          } else onClicar(id);
        }
      }
      setArrasto(null);
    };
    window.addEventListener("pointermove", mover);
    window.addEventListener("pointerup", soltar);
    window.addEventListener("pointercancel", soltar);
  };

  // Conexão manual: da alça até outra etapa.
  const comecarLigacao = (ev: React.PointerEvent, de: string) => {
    if (ev.button !== 0) return;
    ev.stopPropagation();
    ev.preventDefault();
    const et = refs.current.nivel.etapas.find((q) => q.id === de);
    if (!et) return;
    const c = centroDa(et);
    const pt = mundo(ev.clientX, ev.clientY);
    setLigando({ de, x0: c.cx, y0: c.cy, x: pt.x, y: pt.y, alvo: null });
    const alvoEm = (cx: number, cy: number) => {
      const el = document.elementFromPoint(cx, cy) as HTMLElement | null;
      const no = el ? (el.closest("[data-etapa]") as HTMLElement | null) : null;
      const id = no ? no.getAttribute("data-etapa") : null;
      return id && id !== de ? id : null;
    };
    const mover = (e: PointerEvent) => {
      const q = mundo(e.clientX, e.clientY);
      setLigando((l) => (l ? { ...l, x: q.x, y: q.y, alvo: alvoEm(e.clientX, e.clientY) } : l));
    };
    const soltar = (e: PointerEvent) => {
      window.removeEventListener("pointermove", mover);
      window.removeEventListener("pointerup", soltar);
      window.removeEventListener("pointercancel", soltar);
      setLigando(null);
      if (e.type === "pointercancel") return;
      const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
      const no = el ? (el.closest("[data-etapa]") as HTMLElement | null) : null;
      const para = no ? no.getAttribute("data-etapa") : null;
      if (!para) return;
      if (para === de) { toast.message("Uma etapa não liga nela mesma."); return; }
      if (refs.current.nivelSalvo.setas.some((s) => s.de === de && s.para === para)) { toast.message("Essa conexão já existe."); return; }
      refs.current.p.onLigar?.(de, para);
    };
    window.addEventListener("pointermove", mover);
    window.addEventListener("pointerup", soltar);
    window.addEventListener("pointercancel", soltar);
  };

  // INF-27: alça do canto muda largura e altura (encaixa na grade; canto de cima à esquerda fica parado).
  const comecarTamanho = (ev: React.PointerEvent, id: string) => {
    if (ev.button !== 0) return;
    ev.stopPropagation();
    ev.preventDefault();
    const et = refs.current.nivel.etapas.find((q) => q.id === id);
    if (!et) return;
    const q = posicaoDa(et);
    const x0 = ev.clientX, y0 = ev.clientY;
    let ultimo: Redimensionando = { id, x0: q.x, y0: q.y, w: q.w, h: q.h };
    setRedim(ultimo);
    const mover = (e: PointerEvent) => {
      const s = refs.current.visao.s;
      ultimo = { id, x0: q.x, y0: q.y, w: q.w + (e.clientX - x0) / s, h: q.h + (e.clientY - y0) / s };
      setRedim(ultimo);
    };
    const soltar = (e: PointerEvent) => {
      window.removeEventListener("pointermove", mover);
      window.removeEventListener("pointerup", soltar);
      window.removeEventListener("pointercancel", soltar);
      setRedim(null);
      if (e.type === "pointercancel") return;
      const m = medidaDaAlca(et, ultimo.w, ultimo.h);
      if (m.largura === q.w && m.altura === q.h) return;
      refs.current.p.onMudarEtapas?.([id], { ...m, x: Math.round(q.x + m.largura / 2), y: Math.round(q.y + m.altura / 2) });
    };
    window.addEventListener("pointermove", mover);
    window.addEventListener("pointerup", soltar);
    window.addEventListener("pointercancel", soltar);
  };

  const alinhar = (modo: ModoDeAlinhar) => {
    const sel = refs.current.marcadas.map((id) => refs.current.nivel.etapas.find((q) => q.id === id)).filter(Boolean) as EtapaDoMapa[];
    const novas = alinharEtapas(sel, modo);
    if (Object.keys(novas).length) onMover(congelar(novas));
  };

  const organizar = () => {
    if (!p.onOrganizar) return;
    p.onOrganizar();
    mexeu.current = false;
    setMarcadas([]);
    window.setTimeout(() => ajustar(), 60);
  };

  const comecarFundo = (ev: React.PointerEvent) => {
    if (![0, 1, 2].includes(ev.button)) return;
    if ((ev.target as Element).closest("[data-etapa], [data-sem-roda], button, input, textarea, a, [data-camada-ao-vivo]")) return;
    cancelarFundo.current?.();
    direitoArrastado.current = false;
    // O foco vem para o canvas: Espaço passa a valer como pan e não reativa o último botão/cartão focado.
    area.current?.focus({ preventScroll: true });
    const pan = ev.button !== 0 || espacoRef.current || ev.pointerType === "touch" || !(ev.shiftKey || ev.ctrlKey || ev.metaKey);
    if (ev.button !== 2) ev.preventDefault();
    const x0 = ev.clientX, y0 = ev.clientY, v0 = refs.current.visao;
    const base = [...refs.current.marcadas];
    const origem = mundo(x0, y0);
    const rect = area.current!.getBoundingClientRect();
    let moveu = false;
    const atualizar = (e: PointerEvent) => {
      if (!moveu && Math.hypot(e.clientX - x0, e.clientY - y0) > 3) moveu = true;
      if (!moveu) return;
      if (pan) {
        mexeu.current = true;
        setPanAtivo(true);
        if (ev.button === 2) direitoArrastado.current = true;
        setVisao({ ...v0, x: v0.x + e.clientX - x0, y: v0.y + e.clientY - y0 });
      } else {
        const fim = mundo(e.clientX, e.clientY);
        setCaixa({ x: Math.min(x0, e.clientX) - rect.left, y: Math.min(y0, e.clientY) - rect.top, w: Math.abs(e.clientX - x0), h: Math.abs(e.clientY - y0) });
        setMarcadas([...new Set([...base, ...etapasNaCaixa(refs.current.nivel.etapas, { x: origem.x, y: origem.y, w: fim.x - origem.x, h: fim.y - origem.y })])]);
        setSetaAtiva(null);
      }
    };
    const limpar = () => {
      window.removeEventListener("pointermove", atualizar);
      window.removeEventListener("pointerup", soltar);
      window.removeEventListener("pointercancel", cancelar);
      setCaixa(null); setPanAtivo(false); cancelarFundo.current = null;
    };
    const cancelar = () => { limpar(); if (!pan) setMarcadas(base); };
    const soltar = (e: PointerEvent) => {
      atualizar(e);
      limpar();
      if (!moveu && ev.button === 0 && !espacoRef.current) { setMarcadas([]); setSetaAtiva(null); setRenomeando(null); onFundo(); }
    };
    cancelarFundo.current = cancelar;
    window.addEventListener("pointermove", atualizar);
    window.addEventListener("pointerup", soltar);
    window.addEventListener("pointercancel", cancelar);
  };

  useEffect(() => () => { if (espera.current) window.clearTimeout(espera.current); }, []);

  const coresUsadas = Object.entries(COR_DA_SETA);
  const emArrasto = !!(arrasto && arrasto.moveu);
  // INF-28: a camada ao vivo é calculada a cada render (nunca salva no mapa). Sem produto, só um aviso.
  const produtoOk = !!funil && funil.dados.produto.estado === "ok" && !!funil.dados.produto.dados;
  const idsDosFluxos = funil && funil.dados.fluxos && funil.dados.fluxos.estado === "ok" ? funil.dados.fluxos.dados.map((f) => f.fluxoId) : [];
  const caixaDoFunil = useMemo(() => caixaDoNivel(nivel), [nivel]);
  const camada = camadaOn ? montarCamada({ etapas: nivel.etapas.map(deslocada), caixa: caixaDoFunil, fluxos: idsDosFluxos, aviso: !produtoOk }) : null;
  if (camada) {
    // A seta visível do mapa já representa este par, em qualquer sentido.
    const paresDoMapa = new Set(setasExibidas.flatMap((s) => [
      JSON.stringify([`etapa:${s.de}`, `etapa:${s.para}`]),
      JSON.stringify([`etapa:${s.para}`, `etapa:${s.de}`]),
    ]));
    camada.ligacoes = camada.ligacoes.filter((l) =>
      l.sistema !== "anuncio" || !paresDoMapa.has(JSON.stringify([l.de, l.para])),
    );
  }
  camadaCaixa.current = camada ? camada.caixa : null;
  const alturaDaCamada = camada && camada.caixa ? Math.round(camada.caixa.h) : 0;
  useEffect(() => { if (jaAjustou.current && !mexeu.current) ajustar(); }, [camadaOn, alturaDaCamada, ajustar]);
  const tela = (x: number, y: number) => ({ x: visao.x + x * visao.s, y: visao.y + y * visao.s });

  // Geometria das setas (usada no SVG e para posicionar o editor).
  const geometria = (s: SetaDoMapa) => {
    const a = porId[s.de], b = porId[s.para];
    if (!a || !b) return null;
    const pt = pontaDaSeta(deslocada(a), deslocada(b));
    return curvaDaSeta(pt.de, pt.para);
  };

  const troncosAnteriores = useRef<{ chave: string; grupos: ReturnType<typeof agruparPorDestino> } | null>(null);
  const chaveDosTroncos = JSON.stringify([chaveDoAjuste, nivel.id]);
  const troncos = useMemo(() => agruparPorDestino(
    setasExibidas, nivel.etapas.map(deslocada),
    troncosAnteriores.current?.chave === chaveDosTroncos ? troncosAnteriores.current.grupos : [],
  ), [setasExibidas, nivel.etapas, deslocada, chaveDosTroncos]);
  // Só guarda geometria efetivamente exibida; renders descartados não alteram a preferência.
  useLayoutEffect(() => {
    troncosAnteriores.current = { chave: chaveDosTroncos, grupos: troncos };
  }, [chaveDosTroncos, troncos]);
  const grupoDaSeta = new Map(troncos.flatMap(grupo => grupo.setas.map(s => [s.id, grupo] as const)));
  const trechoDaSeta = (s: SetaDoMapa) => grupoDaSeta.get(s.id)?.trechos.get(s.id) || geometria(s);

  // A etiqueta de preço fica 14 px acima do cartão: conta como parte dele para o rótulo da seta não cair em cima.
  const caixasDosCartoes = nivel.etapas.map(e => {
    const c = posicaoDa(deslocada(e));
    return e.preco && !precoJaNaSeta(e, { ...nivel, setas: setasExibidas }) ? { ...c, y: c.y - 16, h: c.h + 16 } : c;
  });
  const ocupados: { x: number; y: number; w: number; h: number }[] = [];
  const rotulos = new Map<string, { x: number; y: number; largura: number; texto: string }>();
  for (const s of setasExibidas) {
    const curva = trechoDaSeta(s);
    const texto = [s.rotulo, s.valor].filter(Boolean).join(" · ");
    if (!curva || !texto) continue;
    const largura = Math.max(40, texto.length * 6.4 + 18);
    const { x, y } = posicaoDoRotulo(curva, caixasDosCartoes, largura, ocupados);
    rotulos.set(s.id, { x, y, largura, texto });
    ocupados.push({ x: x - largura / 2, y: y - 10, w: largura, h: 20 });
  }

  const selecionadas = marcadas.map((id) => porId[id]).filter(Boolean) as EtapaDoMapa[];
  const grupos = nivel.grupos || [];
  const agrupadas = selecionadas.length > 0 && grupos.some((g) => selecionadas.every((e) => g.ids.includes(e.id)));
  const caixaDaSelecao = (() => {
    if (!selecionadas.length || emArrasto || ligando || caixa) return null;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity;
    for (const e of selecionadas) { const q = posicaoDa(e); x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y); x1 = Math.max(x1, q.x + q.w); }
    const t = tela((x0 + x1) / 2, y0);
    return { x: Math.max(250, Math.min(tam.w - 250, t.x)), y: Math.max(56, t.y - 14) };
  })();
  // O mini-mapa só aparece por escolha explícita da pessoa.
  const [miniLigado, setMiniLigado] = useState(false);
  const mostrarMini = miniLigado;
  const setaSel = setaAtiva ? nivel.setas.find((s) => s.id === setaAtiva) : null;
  const geoSel = setaSel ? trechoDaSeta(setaSel) : null;

  return (
    <div
      ref={area}
      className="relative h-full w-full touch-none select-none overflow-hidden overscroll-none outline-none"
      style={{ backgroundColor: FUNDO_DO_CANVAS, backgroundImage: "radial-gradient(circle, rgba(17,17,17,0.16) 1px, transparent 1px)", backgroundSize: `${24 * visao.s}px ${24 * visao.s}px`, backgroundPosition: `${visao.x}px ${visao.y}px`, cursor: emArrasto || panAtivo ? "grabbing" : espaco ? "grab" : ligando || caixa ? "crosshair" : redim ? "nwse-resize" : undefined }}
      onPointerDown={comecarFundo}
      title={DICA_DO_QUADRO}
      tabIndex={-1}
      onContextMenu={ev => { if (direitoArrastado.current) { ev.preventDefault(); direitoArrastado.current = false; } }}
      onDragStart={ev => ev.preventDefault()}
      data-quadro-do-mapa=""
      data-escala={visao.s.toFixed(3)}
      aria-label={`Canvas: ${nivel.titulo}`}
    >
      <div className="absolute left-0 top-0 origin-top-left" style={{ transform: `translate(${visao.x}px, ${visao.y}px) scale(${visao.s})`, width: 0, height: 0 }}>
        {/* INF-27: títulos de seção livres, atrás dos cartões (segue as etapas quando elas mudam). */}
        {caixasDasSecoes(nivel.etapas.map(deslocada)).map((c) => (
          <div key={c.secao.chave} className="pointer-events-none absolute" style={{ left: c.x, top: c.y, width: c.w, height: c.h }} data-secao-do-canvas={c.secao.chave}>
            <span className="absolute left-4 top-3.5 flex items-center gap-2 text-[14px] font-semibold text-[#111]">
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: c.secao.cor === "#8F969D" ? "#8F969D" : c.secao.cor }} aria-hidden="true" />
              {c.secao.rotulo}
              <span className="text-[12px] font-medium" style={{ color: COR_DA_CONTAGEM }}>{c.total}</span>
            </span>
          </div>
        ))}
        {grupos.map((g) => {
          const membros = g.ids.map((id) => porId[id]).filter(Boolean).map((e) => posicaoDa(deslocada(e)));
          if (!membros.length) return null;
          const x0 = Math.min(...membros.map((q) => q.x)) - 24, y0 = Math.min(...membros.map((q) => q.y)) - 44;
          const x1 = Math.max(...membros.map((q) => q.x + q.w)) + 24, y1 = Math.max(...membros.map((q) => q.y + q.h)) + 40;
          const cor = g.cor || "#8F969D";
          return (
            <div key={g.id} className="absolute rounded-[28px] border-2 border-dashed" style={{ left: x0, top: y0, width: x1 - x0, height: y1 - y0, borderColor: `${cor}66`, background: `${cor}0D` }} data-grupo={g.id}>
              <input
                className="absolute left-4 top-2 h-7 w-[60%] cursor-grab rounded-lg bg-transparent px-1.5 text-[14px] font-semibold text-[#3D4247] outline-none focus:cursor-text focus:bg-white"
                value={g.titulo}
                onChange={(ev) => p.onMudarGrupo?.(g.id, { titulo: ev.target.value })}
                onPointerDown={(ev) => { if (document.activeElement !== ev.currentTarget) { ev.preventDefault(); comecarArrasto(ev, g.ids[0], g.ids); } else ev.stopPropagation(); }}
                onDoubleClick={(ev) => (ev.currentTarget as HTMLInputElement).focus()}
                aria-label="Nome do grupo (arraste para mover o grupo; duplo clique renomeia)"
                data-titulo-do-grupo=""
              />
            </div>
          );
        })}
        <svg className="pointer-events-none absolute left-0 top-0 overflow-visible" width={1} height={1} aria-hidden="true">
          <defs>
            {coresUsadas.map(([tom, cor]) => (
              <marker key={tom} id={`ponta-${tom}`} viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M0,0 L10,5 L0,10 z" fill={cor} />
              </marker>
            ))}
          </defs>
          {setasExibidas.map((s) => {
            const g = trechoDaSeta(s);
            if (!g) return null;
            const tom = s.tom || "neutro";
            const cor = COR_DA_SETA[tom];
            const ativa = setaAtiva === s.id;
            const escolher = (ev: React.PointerEvent) => { ev.stopPropagation(); setMarcadas([]); setSetaAtiva(s.id); };
            return (
              <g key={s.id} data-seta={s.id} data-seta-ativa={ativa ? "" : undefined}>
                <path d={g.d} fill="none" stroke="transparent" strokeWidth={16} style={{ pointerEvents: "stroke", cursor: "pointer" }} onPointerDown={escolher} data-toque-da-seta="" />
                {ativa ? <path d={g.d} fill="none" stroke="#00A500" strokeOpacity={0.22} strokeWidth={9} strokeLinecap="round" /> : null}
                <path d={g.d} fill="none" stroke={cor} strokeWidth={tom === "neutro" ? 1.9 : 2.3} strokeDasharray={tom === "tracejado" ? "6 6" : undefined} markerEnd={grupoDaSeta.has(s.id) ? undefined : `url(#ponta-${tom})`} strokeLinecap="round" />
              </g>
            );
          })}
          {troncos.map(grupo => {
            const primeira = grupo.setas[0];
            const tom = primeira.tom || "neutro";
            const escolher = (ev: React.PointerEvent) => { ev.stopPropagation(); setMarcadas([]); setSetaAtiva(primeira.id); };
            return <g key={grupo.para} data-tronco-de-setas={grupo.para}>
              <path d={grupo.tronco.d} fill="none" stroke="transparent" strokeWidth={16} style={{ pointerEvents: "stroke", cursor: "pointer" }} onPointerDown={escolher} data-toque-do-tronco="" />
              <path d={grupo.tronco.d} fill="none" stroke={COR_DA_SETA[tom]} strokeWidth={tom === "neutro" ? 1.9 : 2.3} strokeDasharray={tom === "tracejado" ? "6 6" : undefined} markerEnd={`url(#ponta-${tom})`} strokeLinecap="round" />
            </g>;
          })}
          {ligando ? (() => {
            const alvo = ligando.alvo ? porId[ligando.alvo] : null;
            const fim = alvo ? centroDa(alvo) : { cx: ligando.x, cy: ligando.y };
            return <path d={`M${ligando.x0},${ligando.y0} L${fim.cx},${fim.cy}`} stroke="#00A500" strokeWidth={2.4} strokeDasharray="7 6" fill="none" markerEnd="url(#ponta-verde)" data-ligacao-em-curso="" />;
          })() : null}
        </svg>
        {camada && funil ? <CamadaAoVivo camada={camada} dados={funil.dados} produtoNome={funil.produtoNome} slug={funil.slug} onAbrirLeads={setLeadsAberto} /> : null}
        {nivel.etapas.map((e0) => {
          const e = deslocada(e0);
          const pos = posicaoDa(e);
          const temFilho = !!(nivel.filhos && nivel.filhos[e.id]) || !!ETAPAS[e.tipo].abreFilho;
          const movendo = emArrasto && arrasto!.ids.includes(e.id);
          const destaque = selecionada === e.id || marcadas.includes(e.id) || (!!ligando && ligando.alvo === e.id);
          const nota = e.tipo === "nota";
          return (
            <div
              key={e.id}
              className={`group absolute ${movendo ? "cursor-grabbing" : "cursor-pointer"}`}
              style={{ left: 0, top: 0, transform: `translate3d(${pos.x}px, ${pos.y}px, 0)${movendo ? " scale(1.015)" : ""}`, zIndex: movendo ? 20 : marcadas.includes(e.id) ? 3 : 1, willChange: movendo ? "transform" : undefined, transition: movendo ? "none" : "transform 160ms ease-out", filter: movendo ? "drop-shadow(0 14px 18px rgba(17,17,17,.18))" : undefined }}
              onPointerDown={(ev) => comecarArrasto(ev, e.id)}
              onContextMenu={(ev) => { ev.preventDefault(); setSetaAtiva(null); setMarcadas((m) => (m.includes(e.id) ? m : [e.id])); }}
              onDoubleClick={() => {
                if (nota) { setRenomeando(e.id); return; }
                if (!temFilho) return;
                if (espera.current) { window.clearTimeout(espera.current); espera.current = null; }
                onAbrirCanvas(e.id);
              }}
              role="button"
              tabIndex={0}
              aria-label={`${e.titulo}${temFilho ? " (duplo clique abre o canvas interno)" : ""}`}
              onKeyDown={(k) => {
                if (digitando(k.target)) return;
                if (k.key === "Enter") onClicar(e.id);
                if (k.key === " ") { k.preventDefault(); onClicar(e.id); }
                if (k.key === "ArrowRight" && temFilho && k.shiftKey) onAbrirCanvas(e.id);
              }}
              data-etapa={e.id}
              data-marcada={marcadas.includes(e.id) ? "" : undefined}
              data-tipo={e.tipo}
              data-x={Math.round(pos.cx)}
              data-y={Math.round(pos.cy)}
            >
              <CartaoDaEtapa contexto={p.contextoDoLink} onLigar={(patch) => p.onMudarEtapas?.([e.id], patch)} e={e} selecionada={destaque} temFilho={temFilho} semPreco={precoJaNaSeta(e0, { ...nivel, setas: setasExibidas })} />
              {renomeando === e.id ? (
                <CampoDeNome
                  valor={nota ? e.texto || e.titulo : e.titulo}
                  multilinha={nota}
                  onPronto={(v) => { setRenomeando(null); if (v !== null) p.onMudarEtapas?.([e.id], nota ? { texto: v } : { titulo: v.trim() || e.titulo }); }}
                />
              ) : null}
              {!movendo && !ligando && (!redim || redim.id === e.id) ? (
                <>
                  {LADOS.map((l) => (
                    <span
                      key={l.lado}
                      className={`absolute ${l.cls} z-10 flex h-6 w-6 cursor-crosshair items-center justify-center opacity-0 transition-opacity group-hover:opacity-100 ${marcadas.includes(e.id) ? "opacity-100" : ""}`}
                      onPointerDown={(ev) => comecarLigacao(ev, e.id)}
                      title="Arraste até outra etapa para conectar"
                      data-alca={l.lado}
                    >
                      <span className="h-3.5 w-3.5 rounded-full border-2 border-white bg-[#00A500] shadow-[0_0_0_1px_rgba(0,122,0,.35)]" />
                    </span>
                  ))}
                  <button
                    type="button"
                    className="absolute -right-2.5 -top-2.5 z-10 flex h-7 w-7 items-center justify-center rounded-full border border-[#E4E7EA] bg-white text-[#3D4247] opacity-0 shadow-sm transition-opacity hover:bg-[#F1F3F5] group-hover:opacity-100 focus:opacity-100"
                    onPointerDown={(ev) => ev.stopPropagation()}
                    onClick={(ev) => { ev.stopPropagation(); setSetaAtiva(null); setMarcadas([e.id]); }}
                    aria-label={`Personalizar ${e.titulo}`}
                    title="Personalizar (sem abrir)"
                    data-personalizar={e.id}
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <span
                    className={`absolute -bottom-1.5 -right-1.5 z-10 flex h-5 w-5 cursor-nwse-resize items-center justify-center rounded-md border border-[#C9CED4] bg-white opacity-0 shadow-sm transition-opacity group-hover:opacity-100 ${marcadas.includes(e.id) || redim?.id === e.id ? "opacity-100" : ""}`}
                    onPointerDown={(ev) => comecarTamanho(ev, e.id)}
                    title="Arraste para mudar largura e altura"
                    aria-label={`Mudar o tamanho de ${e.titulo}`}
                    data-alca-de-tamanho={e.id}
                  >
                    <svg viewBox="0 0 10 10" className="h-2.5 w-2.5 text-[#4A5057]" aria-hidden="true"><path d="M9 3 L3 9 M9 6.5 L6.5 9" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /></svg>
                  </span>
                </>
              ) : null}
            </div>
          );
        })}
        {/* Rótulos e valores das setas por cima dos cartões: nunca ficam escondidos atrás de um cartão. */}
        <svg className="pointer-events-none absolute left-0 top-0 overflow-visible" width={1} height={1} style={{ zIndex: 5 }} aria-hidden="true">
          {setasExibidas.map((s) => {
            const rotulo = rotulos.get(s.id);
            if (!rotulo) return null;
            const tom = s.tom || "neutro";
            const cor = COR_DA_SETA[tom];
            const ativa = setaAtiva === s.id;
            const { texto, largura, x, y } = rotulo;
            const escolher = (ev: React.PointerEvent) => { ev.stopPropagation(); setMarcadas([]); setSetaAtiva(s.id); };
            return texto ? (
              <g key={s.id} transform={`translate(${x - largura / 2}, ${y - 10})`} data-rotulo-da-seta={s.id} style={{ pointerEvents: "all", cursor: "pointer" }} onPointerDown={escolher}>
                <rect width={largura} height={20} rx={10} fill="#fff" stroke={ativa ? "#00A500" : tom === "neutro" ? "#DDE1E5" : cor} strokeWidth={ativa ? 1.5 : 1} />
                <text x={largura / 2} y={14} textAnchor="middle" fontSize={11} fontWeight={600} fill={TEXTO_DA_SETA[tom]} style={{ fontFamily: "inherit" }}>{texto}</text>
              </g>
            ) : null;
          })}
        </svg>
      </div>

      {caixa ? <div className="pointer-events-none absolute z-20 rounded-md border-[1.5px] border-dashed border-[#00A500] bg-[rgba(0,165,0,.08)]" style={{ left: caixa.x, top: caixa.y, width: caixa.w, height: caixa.h }} data-caixa-de-selecao="" /> : null}

      {caixaDaSelecao ? (
        <div className="absolute z-30" style={{ left: caixaDaSelecao.x, top: caixaDaSelecao.y, transform: "translate(-50%, -100%)" }} data-sem-roda="">
          <BarraDeSelecao
            etapas={selecionadas}
            agrupadas={agrupadas}
            onRenomear={() => setRenomeando(selecionadas[0].id)}
            onMudar={(patch) => p.onMudarEtapas?.(marcadas, patch)}
            onDuplicar={() => p.onDuplicar?.(marcadas)}
            onAgrupar={() => p.onAgrupar?.(marcadas)}
            onAlinhar={alinhar}
            onDesagrupar={() => p.onDesagrupar?.(marcadas)}
            onApagar={() => { p.onApagar?.(marcadas); setMarcadas([]); }}
            onAbrir={() => { const id = marcadas[0]; setMarcadas([]); onClicar(id); }}
            onFechar={() => setMarcadas([])}
          />
        </div>
      ) : null}

      {setaSel && geoSel && !emArrasto ? (() => {
        const t = tela(geoSel.mx, geoSel.my);
        const x = Math.max(160, Math.min(tam.w - 160, t.x));
        const acima = t.y > 300;
        return (
          <div className="absolute z-30" style={{ left: x, top: acima ? t.y - 18 : t.y + 18, transform: `translate(-50%, ${acima ? "-100%" : "0"})` }} data-sem-roda="">
            <EditorDeSeta
              seta={setaSel}
              de={(porId[setaSel.de] || { titulo: "?" }).titulo}
              para={(porId[setaSel.para] || { titulo: "?" }).titulo}
              onMudar={(patch) => p.onMudarSeta?.(setaSel.id, patch)}
              onApagar={() => { p.onApagarSeta?.(setaSel.id); setSetaAtiva(null); }}
              onFechar={() => setSetaAtiva(null)}
            />
          </div>
        );
      })() : null}

      {camada && funil && camada.ligacoes.length > 0 ? <LegendaDaTrilha dados={funil.dados} comFluxos={idsDosFluxos.length > 0} comAnuncio={camada.ligacoes.some((l) => l.sistema === "anuncio")} /> : null}
      {leadsAberto && funil && funil.slug ? <JanelaDeLeads slug={funil.slug} produto={funil.produtoNome} papel={leadsAberto} onFechar={() => setLeadsAberto(null)} /> : null}

      {mostrarMini ? <Minimapa nivel={nivel} visao={visao} tela={tam} onCentrar={(x, y) => { mexeu.current = true; setVisao((v) => ({ ...v, x: tam.w / 2 - x * v.s, y: tam.h / 2 - y * v.s })); }} /> : null}

      <div className="absolute bottom-4 right-4 flex items-center gap-1 rounded-full border border-[#E4E7EA] bg-white p-1 shadow-[0_8px_30px_-12px_rgba(17,17,17,.35)]" onPointerDown={(e) => e.stopPropagation()} data-barra-do-quadro="">
        <button type="button" className="flex h-9 items-center gap-1.5 rounded-full bg-[#111] px-3.5 text-[13px] font-semibold text-white" onClick={() => { mexeu.current = false; ajustar(); }} title={DICA_DO_QUADRO}>
          <Maximize className="h-4 w-4" aria-hidden="true" /> Caber na tela
        </button>
        {p.onOrganizar ? (
          <button type="button" className="flex h-9 items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold text-[#111] hover:bg-[#F1F3F5]" onClick={organizar} title="Organizar automaticamente em colunas por seção" data-organizar="">
            <LayoutGrid className="h-4 w-4 text-[#00A500]" aria-hidden="true" /> Organizar
          </button>
        ) : null}
        {funil ? (
          <button type="button" className={`flex h-9 items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold hover:bg-[#F1F3F5] ${aoVivoLigado ? "text-[#007A00]" : "text-[#111]"}`} onClick={() => { setAoVivoLigado(!aoVivoLigado); setLeadsAberto(null); }} aria-pressed={aoVivoLigado} title="CRM, Rafael e n8n ao vivo (só leitura)" data-alternar-ao-vivo="">
            <Activity className="h-4 w-4" aria-hidden="true" /> Ao vivo
          </button>
        ) : null}
        <button type="button" className="flex h-9 w-9 items-center justify-center rounded-full text-[#111] hover:bg-[#F1F3F5]" onClick={() => zoomNoCentro(1 / 1.2)} aria-label="Diminuir zoom">
          <Minus className="h-4 w-4" />
        </button>
        <button type="button" className={`flex h-9 w-9 items-center justify-center rounded-full hover:bg-[#F1F3F5] ${mostrarMini ? "text-[#007A00]" : "text-[#111]"}`} onClick={() => setMiniLigado(!mostrarMini)} aria-pressed={mostrarMini} aria-label={mostrarMini ? "Esconder o mini-mapa" : "Mostrar o mini-mapa"} title="Mini-mapa" data-alternar-minimapa="">
          <MapIcon className="h-4 w-4" />
        </button>
        <span className="w-12 text-center text-[12px] tabular-nums text-[#4A5057]">{Math.round(visao.s * 100)}%</span>
        <button type="button" className="flex h-9 w-9 items-center justify-center rounded-full text-[#111] hover:bg-[#F1F3F5]" onClick={() => zoomNoCentro(1.2)} aria-label="Aumentar zoom">
          <Plus className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

function CampoDeNome({ valor, multilinha, onPronto }: { valor: string; multilinha: boolean; onPronto: (v: string | null) => void }) {
  const [v, setV] = useState(valor);
  const ref = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  useEffect(() => { ref.current?.focus(); ref.current?.select(); }, []);
  const props = {
    ref,
    value: v,
    onChange: (ev: React.ChangeEvent<HTMLInputElement & HTMLTextAreaElement>) => setV(ev.target.value),
    onPointerDown: (ev: React.PointerEvent) => ev.stopPropagation(),
    onBlur: () => onPronto(v),
    onKeyDown: (ev: React.KeyboardEvent) => {
      ev.stopPropagation();
      if (ev.key === "Escape") onPronto(null);
      if (ev.key === "Enter" && (!multilinha || ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); onPronto(v); }
    },
    "data-campo-de-nome": "",
    "aria-label": multilinha ? "Texto da nota" : "Nome da etapa",
  };
  return multilinha
    ? <textarea {...props} className="absolute inset-0 z-20 resize-none rounded-[14px] border-2 border-[#00A500] bg-white p-3 text-[14px] text-[#111] outline-none" />
    : <input {...props} maxLength={120} className="absolute left-1/2 top-1/2 z-20 h-10 w-[min(260px,100%)] min-w-[200px] -translate-x-1/2 -translate-y-1/2 rounded-xl border-2 border-[#00A500] bg-white px-3 text-[15px] font-semibold text-[#111] shadow-lg outline-none" />;
}

const soValor = (t: string) => t.replace(/^\s*\+/, "").trim().toLowerCase();
/** O preço aparece uma vez só: se a seta que chega já traz esse valor, o cartão não repete a etiqueta. */
function precoJaNaSeta(e: EtapaDoMapa, nivel: NivelDoMapa): boolean {
  if (!e.preco) return false;
  return nivel.setas.some((s) => s.para === e.id && ((s.rotulo && soValor(s.rotulo) === soValor(e.preco as string)) || (s.valor && soValor(s.valor) === soValor(e.preco as string))));
}
