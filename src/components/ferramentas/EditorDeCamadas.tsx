import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as MouseDoReact, type PointerEvent as PointerDoReact } from "react";
import {
  ArrowDownToLine,
  ArrowUpToLine,
  ChevronLeft,
  ChevronRight,
  Copy,
  Crosshair,
  Download,
  Eye,
  EyeOff,
  GripVertical,
  Layers,
  Loader2,
  Lock,
  MoveDown,
  MoveUp,
  Redo2,
  RotateCcw,
  Save,
  Trash2,
  Undo2,
  Unlock,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { textoDoErro } from "@/lib/mesa/api";
import { type AlvoDasCamadas, type CamadaDaImagem, salvarComposicaoDasCamadas } from "./ferramentasApi";

/**
 * Editor de camadas (08/12/2026, refeito 10/12 a pedido do dono: "arrastar
 * ruim, um elemento atrapalha o outro, pesado, botão direito com opções").
 *
 * Como funciona (igual Figma/Photoshop):
 * - Passe o mouse: o contorno mostra o que o clique vai pegar.
 * - Clique pega o elemento visível no ponto; clique de novo no mesmo lugar
 *   pega o de trás (os que estão empilhados ali, em ciclo).
 * - O selecionado arrasta mesmo se outro estiver na frente dele.
 * - Fundo começa travado (cadeado): não sai do lugar sem querer.
 * - Arrasto por transform (GPU) a cada quadro, com guias que puxam para o
 *   centro, as bordas, os outros elementos e a posição original. Shift trava o eixo.
 * - Quatro cantos redimensionam pelo canto oposto.
 * - Botão direito: frente/trás, duplicar, centralizar, voltar ao lugar,
 *   esconder, travar, baixar, excluir e "camadas neste ponto".
 * - Ctrl+Z / Ctrl+Shift+Z, Ctrl+D, Ctrl+] e Ctrl+[, setas, Delete, Esc.
 * Salvar recompõe no navegador no tamanho da arte: na lâmina vira a versão
 * seguinte, na Mesa Foto uma imagem nova no acervo. Nada é apagado.
 */

type Alfa = { largura: number; altura: number; dados: Uint8ClampedArray } | null;
type Caixa = [number, number, number, number];
/** base: largura e altura da camada no quadro (fração) quando s = 1, encaixada na proporção dela sem esticar. */
type CamadaNoEditor = CamadaDaImagem & {
  chave: string;
  x: number;
  y: number;
  s: number;
  visivel: boolean;
  excluida: boolean;
  travada: boolean;
  img: HTMLImageElement | null;
  alfa: Alfa;
  caixa: Caixa;
  base: [number, number];
  miniatura: string | null;
};
type Guia = { eixo: "v" | "h"; pos: number };
type Menu = { x: number; y: number; chave: string | null; aqui: string[] };
type ItemDoMenu = { rotulo: string; icone?: JSX.Element; atalho?: string; acao: () => void; destrutivo?: boolean; ativo?: boolean } | "sep" | { titulo: string };

const LADO_DO_ALFA = 256;
const LIMIAR_DO_ALFA = 24;
const IMA_PX = 7;

/** Lê o canal alfa (reduzido) e a caixa do que é visível na camada. */
export function caixaDoAlfa(alfa: Alfa): Caixa {
  if (!alfa) return [0, 0, 1, 1];
  const { largura: w, altura: h, dados } = alfa;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (dados[(y * w + x) * 4 + 3] > LIMIAR_DO_ALFA) {
        if (x < x0) x0 = x;
        if (y < y0) y0 = y;
        if (x > x1) x1 = x;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) return [0, 0, 1, 1];
  return [x0 / w, y0 / h, (x1 + 1) / w, (y1 + 1) / h];
}

/** O ponto (frações do quadro) cai num pixel visível desta camada? */
export function acertaCamada(c: Pick<CamadaNoEditor, "x" | "y" | "s" | "alfa" | "caixa"> & { base?: [number, number] }, px: number, py: number): boolean {
  const [bw, bh] = c.base ?? [1, 1];
  const u = (px - c.x) / (c.s * bw);
  const v = (py - c.y) / (c.s * bh);
  if (u < 0 || v < 0 || u >= 1 || v >= 1) return false;
  if (!c.alfa) return u >= c.caixa[0] && u <= c.caixa[2] && v >= c.caixa[1] && v <= c.caixa[3];
  const { largura: w, altura: h, dados } = c.alfa;
  return dados[(Math.floor(v * h) * w + Math.floor(u * w)) * 4 + 3] > LIMIAR_DO_ALFA;
}

/**
 * Encaixa a camada no quadro sem esticar (08/12: camadas 1:1 sobre lâmina 4:5
 * apareciam deformadas e fora do lugar). Mesma proporção: ocupa o quadro todo.
 */
export function encaixe(proporcaoDaCamada: number, proporcaoDoQuadro: number): { x: number; y: number; base: [number, number] } {
  if (!(proporcaoDaCamada > 0) || !(proporcaoDoQuadro > 0) || Math.abs(proporcaoDaCamada / proporcaoDoQuadro - 1) < 0.02) return { x: 0, y: 0, base: [1, 1] };
  if (proporcaoDaCamada > proporcaoDoQuadro) {
    const h = proporcaoDoQuadro / proporcaoDaCamada;
    return { x: 0, y: (1 - h) / 2, base: [1, h] };
  }
  const w = proporcaoDaCamada / proporcaoDoQuadro;
  return { x: (1 - w) / 2, y: 0, base: [w, 1] };
}

/** Caixa do que é visível da camada, em frações do quadro. */
export function caixaNoQuadro(c: Pick<CamadaNoEditor, "x" | "y" | "s" | "caixa" | "base">): Caixa {
  return [
    c.x + c.caixa[0] * c.base[0] * c.s,
    c.y + c.caixa[1] * c.base[1] * c.s,
    c.x + c.caixa[2] * c.base[0] * c.s,
    c.y + c.caixa[3] * c.base[1] * c.s,
  ];
}

/**
 * Ímã do arrasto: quanto corrigir para a borda ou o centro mais próximo
 * encostar num alvo, se estiver a menos de `limite`. null = longe de tudo.
 */
export function ima(pontos: number[], alvos: number[], limite: number): { ajuste: number; alvo: number } | null {
  let melhor: { ajuste: number; alvo: number } | null = null;
  for (const p of pontos) {
    for (const a of alvos) {
      const d = a - p;
      if (Math.abs(d) <= limite && (!melhor || Math.abs(d) < Math.abs(melhor.ajuste))) melhor = { ajuste: d, alvo: a };
    }
  }
  return melhor;
}

/** Nome legível: "Lâmina 1 v1 (Xícara)" vira "Xícara"; o antigo "(camada 3)" vira "Elemento 3". */
export function rotuloDaCamada(c: Pick<CamadaDaImagem, "papel" | "ordem" | "nome">): string {
  if (c.papel === "fundo") return "Fundo";
  const m = /\(([^()]+)\)\s*$/.exec(c.nome || "");
  const dentro = m?.[1]?.trim() ?? "";
  if (!dentro || /^camada \d+$/i.test(dentro) || /^fundo$/i.test(dentro)) return `Elemento ${c.ordem}`;
  return dentro.charAt(0).toUpperCase() + dentro.slice(1);
}

/** Baixa um arquivo de outra origem (URL assinada): o atributo download sozinho só abre a aba. */
export async function baixarArquivo(url: string, nome: string) {
  const blob = url.startsWith("data:") ? await (await fetch(url)).blob() : await (await fetch(url, { mode: "cors" })).blob();
  const local = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = local;
  a.download = nome;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(local), 4000);
}

export function nomeDoArquivo(c: Pick<CamadaDaImagem, "papel" | "ordem" | "nome">) {
  const base = rotuloDaCamada(c).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return `${base || "elemento"}.png`;
}

function carregar(url: string): Promise<HTMLImageElement> {
  return new Promise((ok, falha) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    img.onload = () => ok(img);
    img.onerror = () => falha(new Error("A camada não abriu."));
    img.src = url;
  });
}

function lerAlfa(img: HTMLImageElement): Alfa {
  try {
    const escala = Math.min(1, LADO_DO_ALFA / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * escala));
    const h = Math.max(1, Math.round(img.naturalHeight * escala));
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, w, h);
    return { largura: w, altura: h, dados: ctx.getImageData(0, 0, w, h).data };
  } catch {
    return null;
  }
}

/** Miniatura recortada no que é visível (o elemento aparece grande, não perdido num quadrado vazio). */
function miniaturaDe(img: HTMLImageElement | null, caixa: Caixa): string | null {
  if (!img) return null;
  try {
    const sx = caixa[0] * img.naturalWidth, sy = caixa[1] * img.naturalHeight;
    const sw = Math.max(1, (caixa[2] - caixa[0]) * img.naturalWidth), sh = Math.max(1, (caixa[3] - caixa[1]) * img.naturalHeight);
    const lado = 72;
    const k = Math.min(lado / sw, lado / sh);
    const c = document.createElement("canvas");
    c.width = lado;
    c.height = lado;
    const ctx = c.getContext("2d")!;
    ctx.drawImage(img, sx, sy, sw, sh, (lado - sw * k) / 2, (lado - sh * k) / 2, sw * k, sh * k);
    return c.toDataURL("image/png");
  } catch {
    return null;
  }
}

type Arrasto =
  | { modo: "mover"; chave: string; inicio: [number, number]; x0: number; y0: number; moveu: boolean; ciclar: boolean; aqui: string[]; guardado: boolean }
  | { modo: "escala"; chave: string; inicio: [number, number]; s0: number; ancora: [number, number]; ancoraNaCaixa: [number, number]; guardado: boolean };

export function EditorDeCamadas({
  aberto,
  onFechar,
  alvo,
  camadas: entrada,
  origemUrl,
  aoSalvar,
}: {
  aberto: boolean;
  onFechar: () => void;
  alvo: AlvoDasCamadas;
  camadas: CamadaDaImagem[];
  /** Arte ou foto de origem: dá o tamanho final da composição. */
  origemUrl?: string | null;
  aoSalvar?: (r: { versao: number | null; url: string | null }) => void;
}) {
  const ehLamina = "trabalhoId" in alvo;
  const [camadas, setCamadasEstado] = useState<CamadaNoEditor[]>([]);
  const camadasRef = useRef<CamadaNoEditor[]>([]);
  const setCamadas = useCallback((f: CamadaNoEditor[] | ((cs: CamadaNoEditor[]) => CamadaNoEditor[])) => {
    const nova = typeof f === "function" ? f(camadasRef.current) : f;
    camadasRef.current = nova;
    setCamadasEstado(nova);
  }, []);
  const [carregando, setCarregando] = useState(false);
  const [selecionada, setSelecionada] = useState<string | null>(null);
  const [sobre, setSobre] = useState<string | null>(null);
  const [guias, setGuias] = useState<Guia[]>([]);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [desfeitos, setDesfeitos] = useState<CamadaNoEditor[][]>([]);
  const [refeitos, setRefeitos] = useState<CamadaNoEditor[][]>([]);
  const [salvando, setSalvando] = useState(false);
  const [quadro, setQuadro] = useState({ largura: 480, altura: 600 });
  const [tamanhoFinal, setTamanhoFinal] = useState<{ largura: number; altura: number } | null>(null);
  const [painelAberto, setPainelAberto] = useState(true);
  const [arrastandoNaLista, setArrastandoNaLista] = useState<string | null>(null);
  const [emArrasto, setEmArrasto] = useState(false);
  const palco = useRef<HTMLDivElement | null>(null);
  const conteudo = useRef<HTMLDivElement | null>(null);
  const inicial = useRef<CamadaNoEditor[]>([]);
  const arrasto = useRef<Arrasto | null>(null);
  const quadroPendente = useRef<number | null>(null);
  const ultimoPonteiro = useRef<{ px: number; py: number; shift: boolean } | null>(null);
  const duplicadas = useRef(0);

  // Abre as camadas (com CORS, para ler o alfa e exportar) e o tamanho da origem.
  useEffect(() => {
    if (!aberto) return;
    let vivo = true;
    setCarregando(true);
    setSelecionada(null);
    setDesfeitos([]);
    setRefeitos([]);
    Promise.all([
      origemUrl ? carregar(origemUrl).catch(() => null) : Promise.resolve(null),
      Promise.all(entrada.map(async (c) => ({ c, img: c.url ? await carregar(c.url).catch(() => null) : null }))),
    ]).then(([origem, abertas]) => {
      if (!vivo) return;
      const ref = origem ?? abertas.find((a) => a.img)?.img ?? null;
      const pQuadro = ref ? ref.naturalWidth / ref.naturalHeight : 0.8;
      const lista: CamadaNoEditor[] = abertas.map(({ c, img }, i) => {
        const fundo = c.papel === "fundo";
        const alfa = img && !fundo ? lerAlfa(img) : null;
        const caixa: Caixa = fundo ? [0, 0, 1, 1] : caixaDoAlfa(alfa);
        const e = encaixe(img ? img.naturalWidth / img.naturalHeight : pQuadro, pQuadro);
        return { ...c, chave: c.imagemId || `c${i}`, x: e.x, y: e.y, s: 1, base: e.base, visivel: true, excluida: false, travada: fundo, img, alfa, caixa, miniatura: miniaturaDe(img, caixa) };
      });
      // Fundo sempre embaixo; elementos na ordem em que o Nano Banana 3 devolveu.
      lista.sort((a, b) => (a.papel === "fundo" ? -1 : b.papel === "fundo" ? 1 : a.ordem - b.ordem));
      inicial.current = lista;
      setCamadas(lista);
      setTamanhoFinal(ref ? { largura: ref.naturalWidth, altura: ref.naturalHeight } : null);
      setCarregando(false);
    });
    return () => {
      vivo = false;
    };
  }, [aberto, entrada, origemUrl, setCamadas]);

  // Tamanho do quadro na tela, na proporção da arte.
  useEffect(() => {
    const medir = () => {
      const p = tamanhoFinal ? tamanhoFinal.largura / tamanhoFinal.altura : 0.8;
      const maxL = Math.max(240, window.innerWidth * (window.innerWidth < 768 ? 0.9 : painelAberto ? 0.62 : 0.85));
      const maxA = Math.max(240, window.innerHeight * 0.74);
      const largura = Math.floor(Math.min(maxL, maxA * p));
      setQuadro({ largura, altura: Math.round(largura / p) });
    };
    medir();
    window.addEventListener("resize", medir);
    return () => window.removeEventListener("resize", medir);
  }, [tamanhoFinal, painelAberto]);

  // ---------------------------------------------------------------- histórico
  const guardar = useCallback(() => {
    setDesfeitos((h) => h.concat([camadasRef.current]).slice(-60));
    setRefeitos([]);
  }, []);
  const desfazer = useCallback(() => {
    setDesfeitos((h) => {
      const ultimo = h[h.length - 1];
      if (!ultimo) return h;
      const atual = camadasRef.current;
      setRefeitos((r) => r.concat([atual]));
      setCamadas(ultimo);
      return h.slice(0, -1);
    });
  }, [setCamadas]);
  const refazer = useCallback(() => {
    setRefeitos((r) => {
      const ultimo = r[r.length - 1];
      if (!ultimo) return r;
      const atual = camadasRef.current;
      setDesfeitos((h) => h.concat([atual]));
      setCamadas(ultimo);
      return r.slice(0, -1);
    });
  }, [setCamadas]);

  /** Muda e guarda no histórico (ações de um clique só). */
  const acao = useCallback((f: (cs: CamadaNoEditor[]) => CamadaNoEditor[]) => {
    guardar();
    setCamadas(f);
  }, [guardar, setCamadas]);
  const mudarCamada = useCallback((chave: string, parcial: Partial<CamadaNoEditor>) => acao((cs) => cs.map((c) => (c.chave === chave ? { ...c, ...parcial } : c))), [acao]);

  // ------------------------------------------------------------------- ações
  const excluir = useCallback((chave: string) => {
    mudarCamada(chave, { excluida: true });
    setSelecionada((s) => (s === chave ? null : s));
  }, [mudarCamada]);

  /** Muda a posição na pilha. destino: +1 frente, -1 trás, "topo", "base" (logo acima do fundo). */
  const empilhar = useCallback((chave: string, destino: 1 | -1 | "topo" | "base") => {
    acao((cs) => {
      const i = cs.findIndex((c) => c.chave === chave);
      if (i < 0) return cs;
      const nova = cs.slice();
      const [c] = nova.splice(i, 1);
      const fundos = nova.filter((k) => k.papel === "fundo").length;
      const piso = c.papel === "fundo" ? 0 : fundos;
      const alvoNaPilha = destino === "topo" ? nova.length : destino === "base" ? piso : i + destino;
      nova.splice(Math.max(piso, Math.min(nova.length, alvoNaPilha)), 0, c);
      return nova;
    });
  }, [acao]);

  const duplicar = useCallback((chave: string) => {
    const c = camadasRef.current.find((k) => k.chave === chave);
    if (!c || c.papel === "fundo") return;
    duplicadas.current += 1;
    const nova: CamadaNoEditor = {
      ...c,
      chave: `${c.chave}-copia${duplicadas.current}`,
      x: c.x + 0.03,
      y: c.y + 0.03,
      travada: false,
      nome: `${(c.nome || "").replace(/\s*\(([^()]+)\)\s*$/, "")} (${rotuloDaCamada(c)} cópia)`,
    };
    acao((cs) => {
      const i = cs.findIndex((k) => k.chave === chave);
      const lista = cs.slice();
      lista.splice(i + 1, 0, nova);
      return lista;
    });
    setSelecionada(nova.chave);
  }, [acao]);

  const centralizar = useCallback((chave: string) => {
    const c = camadasRef.current.find((k) => k.chave === chave);
    if (!c) return;
    const b = caixaNoQuadro(c);
    mudarCamada(chave, { x: c.x + (0.5 - (b[0] + b[2]) / 2) });
  }, [mudarCamada]);

  const voltarAoLugar = useCallback((chave: string) => {
    const base = inicial.current.find((k) => k.chave === chave.replace(/-copia\d+$/, ""));
    if (base) mudarCamada(chave, { x: base.x, y: base.y, s: base.s });
  }, [mudarCamada]);

  const recomecar = useCallback(() => {
    acao(() => inicial.current);
    setSelecionada(null);
  }, [acao]);

  // ----------------------------------------------------------- seleção no quadro
  const pontoNoQuadro = (clientX: number, clientY: number) => {
    const r = palco.current!.getBoundingClientRect();
    return [(clientX - r.left) / r.width, (clientY - r.top) / r.height] as [number, number];
  };

  /** Camadas com pixel visível no ponto, da frente para trás. */
  const camadasNoPonto = useCallback((px: number, py: number, comTravadas: boolean) =>
    camadasRef.current
      .filter((c) => c.visivel && !c.excluida && (comTravadas || !c.travada))
      .reverse()
      .filter((c) => (c.papel === "fundo" ? px >= 0 && py >= 0 && px <= 1 && py <= 1 : acertaCamada(c, px, py)))
      .map((c) => c.chave), []);

  const aoApertar = (e: PointerDoReact<HTMLDivElement>) => {
    if (e.button !== 0 || !palco.current) return;
    setMenu(null);
    const [px, py] = pontoNoQuadro(e.clientX, e.clientY);
    const aqui = camadasNoPonto(px, py, false);
    const atual = selecionada ? camadasRef.current.find((c) => c.chave === selecionada) : null;
    // O selecionado continua na mão se o clique cai dentro da caixa dele, mesmo com outro na frente.
    let dentroDoAtual = false;
    if (atual && !atual.travada && atual.visivel && !atual.excluida) {
      const b = caixaNoQuadro(atual);
      dentroDoAtual = px >= b[0] && px <= b[2] && py >= b[1] && py <= b[3];
    }
    const chave = dentroDoAtual && atual ? atual.chave : aqui[0];
    if (!chave) {
      setSelecionada(null);
      return;
    }
    const c = camadasRef.current.find((k) => k.chave === chave)!;
    // Para o "clique de novo pega o de trás": quem tem pixel no ponto ou a caixa cobrindo o ponto.
    const ciclo = camadasRef.current
      .filter((k) => k.visivel && !k.excluida && !k.travada)
      .reverse()
      .filter((k) => {
        if (aqui.includes(k.chave)) return true;
        const b = caixaNoQuadro(k);
        return px >= b[0] && px <= b[2] && py >= b[1] && py <= b[3];
      })
      .map((k) => k.chave);
    setSelecionada(chave);
    palco.current.setPointerCapture(e.pointerId);
    arrasto.current = { modo: "mover", chave, inicio: [px, py], x0: c.x, y0: c.y, moveu: false, ciclar: dentroDoAtual && ciclo.length > 1, aqui: ciclo, guardado: false };
  };

  const aoApertarCanto = (e: PointerDoReact<HTMLDivElement>, c: CamadaNoEditor, canto: [0 | 1, 0 | 1]) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    if (!palco.current) return;
    const [px, py] = pontoNoQuadro(e.clientX, e.clientY);
    // Âncora: o canto oposto da caixa visível fica parado.
    const ancoraNaCaixa: [number, number] = [canto[0] ? c.caixa[0] : c.caixa[2], canto[1] ? c.caixa[1] : c.caixa[3]];
    const ancora: [number, number] = [c.x + ancoraNaCaixa[0] * c.base[0] * c.s, c.y + ancoraNaCaixa[1] * c.base[1] * c.s];
    palco.current.setPointerCapture(e.pointerId);
    arrasto.current = { modo: "escala", chave: c.chave, inicio: [px, py], s0: c.s, ancora, ancoraNaCaixa, guardado: false };
    setEmArrasto(true);
  };

  /** Um passo do arrasto por quadro de tela (requestAnimationFrame), não por evento do mouse. */
  const passoDoArrasto = useCallback(() => {
    quadroPendente.current = null;
    const a = arrasto.current;
    const p = ultimoPonteiro.current;
    if (!a || !p) return;
    const c = camadasRef.current.find((k) => k.chave === a.chave);
    if (!c) return;
    if (a.modo === "mover") {
      let dx = p.px - a.inicio[0];
      let dy = p.py - a.inicio[1];
      if (!a.moveu) {
        if (Math.hypot(dx * quadro.largura, dy * quadro.altura) < 3) return;
        a.moveu = true;
        setEmArrasto(true);
      }
      if (!a.guardado) {
        guardar();
        a.guardado = true;
      }
      if (p.shift) {
        if (Math.abs(dx * quadro.largura) > Math.abs(dy * quadro.altura)) dy = 0;
        else dx = 0;
      }
      let x = a.x0 + dx;
      let y = a.y0 + dy;
      // Ímã: bordas e centro da arte, dos outros elementos e a posição original.
      const b = caixaNoQuadro({ ...c, x, y });
      const outros = camadasRef.current.filter((k) => k.chave !== c.chave && k.visivel && !k.excluida && k.papel !== "fundo").map(caixaNoQuadro);
      const orig = inicial.current.find((k) => k.chave === c.chave.replace(/-copia\d+$/, ""));
      const bo = orig ? caixaNoQuadro(orig) : null;
      const alvosX = [0, 0.5, 1, ...outros.flatMap((o) => [o[0], (o[0] + o[2]) / 2, o[2]]), ...(bo ? [bo[0]] : [])];
      const alvosY = [0, 0.5, 1, ...outros.flatMap((o) => [o[1], (o[1] + o[3]) / 2, o[3]]), ...(bo ? [bo[1]] : [])];
      const novasGuias: Guia[] = [];
      const ix = p.shift && dx === 0 ? null : ima([b[0], (b[0] + b[2]) / 2, b[2]], alvosX, IMA_PX / quadro.largura);
      const iy = p.shift && dy === 0 ? null : ima([b[1], (b[1] + b[3]) / 2, b[3]], alvosY, IMA_PX / quadro.altura);
      if (ix) {
        x += ix.ajuste;
        novasGuias.push({ eixo: "v", pos: ix.alvo });
      }
      if (iy) {
        y += iy.ajuste;
        novasGuias.push({ eixo: "h", pos: iy.alvo });
      }
      setGuias(novasGuias);
      setCamadas((cs) => cs.map((k) => (k.chave === a.chave ? { ...k, x, y } : k)));
      return;
    }
    if (!a.guardado) {
      guardar();
      a.guardado = true;
    }
    const antes = Math.hypot((a.inicio[0] - a.ancora[0]) * quadro.largura, (a.inicio[1] - a.ancora[1]) * quadro.altura) || 1e-6;
    const agora = Math.hypot((p.px - a.ancora[0]) * quadro.largura, (p.py - a.ancora[1]) * quadro.altura);
    const s = Math.min(6, Math.max(0.05, a.s0 * (agora / antes)));
    setCamadas((cs) => cs.map((k) => (k.chave === a.chave ? { ...k, s, x: a.ancora[0] - a.ancoraNaCaixa[0] * k.base[0] * s, y: a.ancora[1] - a.ancoraNaCaixa[1] * k.base[1] * s } : k)));
  }, [guardar, quadro.altura, quadro.largura, setCamadas]);

  const aoMover = (e: PointerDoReact<HTMLDivElement>) => {
    if (!palco.current) return;
    const [px, py] = pontoNoQuadro(e.clientX, e.clientY);
    if (!arrasto.current) {
      // Contorno do que o clique vai pegar.
      const proximo = camadasNoPonto(px, py, false)[0] ?? null;
      if (proximo !== sobre) setSobre(proximo);
      return;
    }
    ultimoPonteiro.current = { px, py, shift: e.shiftKey };
    if (quadroPendente.current == null) quadroPendente.current = requestAnimationFrame(passoDoArrasto);
  };

  const aoSoltar = (e: PointerDoReact<HTMLDivElement>) => {
    const a = arrasto.current;
    if (palco.current?.hasPointerCapture(e.pointerId)) palco.current.releasePointerCapture(e.pointerId);
    if (quadroPendente.current != null) {
      cancelAnimationFrame(quadroPendente.current);
      passoDoArrasto();
    }
    arrasto.current = null;
    ultimoPonteiro.current = null;
    setGuias([]);
    setEmArrasto(false);
    // Clique sem arrastar em cima do já selecionado: pega o de trás (ciclo).
    if (a?.modo === "mover" && !a.moveu && a.ciclar) {
      const i = a.aqui.indexOf(a.chave);
      setSelecionada(a.aqui[(i + 1) % a.aqui.length] ?? a.chave);
    }
  };

  const abrirMenu = (clientX: number, clientY: number, chave: string | null, aqui: string[]) => {
    const r = conteudo.current?.getBoundingClientRect();
    if (!r) return;
    setMenu({ x: clientX - r.left, y: clientY - r.top + (conteudo.current?.scrollTop ?? 0), chave, aqui });
  };

  const aoBotaoDireito = (e: MouseDoReact<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!palco.current) return;
    const [px, py] = pontoNoQuadro(e.clientX, e.clientY);
    const aqui = camadasNoPonto(px, py, true);
    const livres = aqui.filter((k) => !camadasRef.current.find((c) => c.chave === k)?.travada);
    const chave = selecionada && aqui.includes(selecionada) ? selecionada : livres[0] ?? null;
    setSelecionada(chave);
    abrirMenu(e.clientX, e.clientY, chave, aqui);
  };

  // ----------------------------------------------------------------- teclado
  useEffect(() => {
    if (!aberto) return;
    const aoTeclar = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && /INPUT|TEXTAREA|SELECT/.test(t.tagName)) return;
      const ctrl = e.ctrlKey || e.metaKey;
      const tecla = e.key.toLowerCase();
      if (ctrl && tecla === "z") {
        e.preventDefault();
        if (e.shiftKey) refazer();
        else desfazer();
        return;
      }
      if (ctrl && tecla === "y") {
        e.preventDefault();
        refazer();
        return;
      }
      if (e.key === "Escape" && (menu || selecionada)) {
        e.preventDefault();
        e.stopPropagation();
        if (menu) setMenu(null);
        else setSelecionada(null);
        return;
      }
      if (!selecionada) return;
      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        excluir(selecionada);
        return;
      }
      if (ctrl && tecla === "d") {
        e.preventDefault();
        duplicar(selecionada);
        return;
      }
      if (ctrl && (e.code === "BracketRight" || e.code === "BracketLeft" || e.key === "]" || e.key === "[")) {
        e.preventDefault();
        const frente = e.code === "BracketRight" || e.key === "]";
        empilhar(selecionada, frente ? (e.shiftKey ? "topo" : 1) : e.shiftKey ? "base" : -1);
        return;
      }
      const c = camadasRef.current.find((k) => k.chave === selecionada);
      if (!c || c.travada) return;
      const px = (e.shiftKey ? 10 : 1) / quadro.largura;
      const py = (e.shiftKey ? 10 : 1) / quadro.altura;
      const d = ({ ArrowLeft: [-px, 0], ArrowRight: [px, 0], ArrowUp: [0, -py], ArrowDown: [0, py] } as Record<string, number[]>)[e.key];
      if (d) {
        e.preventDefault();
        if (!e.repeat) guardar();
        setCamadas((cs) => cs.map((k) => (k.chave === selecionada ? { ...k, x: k.x + d[0], y: k.y + d[1] } : k)));
      }
    };
    window.addEventListener("keydown", aoTeclar, true);
    return () => window.removeEventListener("keydown", aoTeclar, true);
  }, [aberto, selecionada, menu, desfazer, refazer, excluir, duplicar, empilhar, guardar, setCamadas, quadro.largura, quadro.altura]);

  // ----------------------------------------------------------------- saída
  /** Recompõe no tamanho da arte de origem; null se o navegador bloquear a leitura. */
  const compor = (): string | null => {
    const W = tamanhoFinal?.largura ?? 1080;
    const H = tamanhoFinal?.altura ?? 1350;
    try {
      const c = document.createElement("canvas");
      c.width = W;
      c.height = H;
      const ctx = c.getContext("2d")!;
      ctx.imageSmoothingQuality = "high";
      for (const k of camadasRef.current) {
        if (!k.visivel || k.excluida || !k.img) continue;
        ctx.drawImage(k.img, k.x * W, k.y * H, k.s * k.base[0] * W, k.s * k.base[1] * H);
      }
      return c.toDataURL("image/png");
    } catch {
      toast.error("Não foi possível montar a imagem", { description: "O navegador bloqueou a leitura das camadas. Recarregue a página e tente de novo." });
      return null;
    }
  };

  const baixarEditada = () => {
    const d = compor();
    if (d) void baixarArquivo(d, ehLamina ? "lamina-editada.png" : "imagem-editada.png");
  };

  const baixarElemento = (c: CamadaNoEditor) => {
    if (!c.url) return;
    baixarArquivo(c.url, nomeDoArquivo(c)).catch(() => toast.error("Não foi possível baixar este elemento."));
  };

  const baixarTodos = async () => {
    for (const c of camadasRef.current.filter((x) => !x.excluida && x.url && !/-copia\d+$/.test(x.chave))) {
      await baixarArquivo(c.url!, nomeDoArquivo(c)).catch(() => {});
      await new Promise((r) => window.setTimeout(r, 350));
    }
  };

  const salvar = async () => {
    const dataUrl = compor();
    if (!dataUrl) return;
    setSalvando(true);
    try {
      const r = await salvarComposicaoDasCamadas(alvo, dataUrl);
      toast.success(ehLamina ? `Versão ${r.versao ?? "nova"} da lâmina gravada` : "Imagem editada no acervo", {
        description: ehLamina ? "A versão anterior continua guardada (dá para voltar). Confira a lâmina." : "A original e as camadas continuam no acervo.",
      });
      if (aoSalvar) aoSalvar(r);
      onFechar();
    } catch (e) {
      toast.error("Não foi possível salvar", { description: textoDoErro(e) });
    } finally {
      setSalvando(false);
    }
  };

  // ----------------------------------------------------------------- tela
  const sel = camadas.find((c) => c.chave === selecionada) ?? null;
  const realce = sobre && sobre !== selecionada ? camadas.find((c) => c.chave === sobre) ?? null : null;
  const visiveis = camadas.filter((c) => c.visivel && !c.excluida);
  const excluidas = camadas.filter((c) => c.excluida);
  const naLista = useMemo(() => camadas.slice().reverse().filter((c) => !c.excluida), [camadas]);
  const xadrez = { backgroundImage: "repeating-conic-gradient(#e5e5e5 0% 25%, #ffffff 0% 50%)", backgroundSize: "16px 16px" };
  const emPx = (b: Caixa) => ({ left: b[0] * quadro.largura, top: b[1] * quadro.altura, width: (b[2] - b[0]) * quadro.largura, height: (b[3] - b[1]) * quadro.altura });
  const icone = "h-3.5 w-3.5";

  const itensDoMenu = (): ItemDoMenu[] => {
    if (!menu) return [];
    const c = menu.chave ? camadas.find((k) => k.chave === menu.chave) ?? null : null;
    const pilha = menu.aqui.map((k) => camadas.find((x) => x.chave === k)).filter((x): x is CamadaNoEditor => !!x);
    const itens: ItemDoMenu[] = [];
    if (c) {
      itens.push({ titulo: rotuloDaCamada(c) });
      itens.push({ rotulo: "Trazer para frente", icone: <MoveUp className={icone} />, atalho: "Ctrl+]", acao: () => empilhar(c.chave, 1) });
      itens.push({ rotulo: "Enviar para trás", icone: <MoveDown className={icone} />, atalho: "Ctrl+[", acao: () => empilhar(c.chave, -1) });
      itens.push({ rotulo: "Para a frente de tudo", icone: <ArrowUpToLine className={icone} />, atalho: "Ctrl+Shift+]", acao: () => empilhar(c.chave, "topo") });
      itens.push({ rotulo: "Para trás de tudo", icone: <ArrowDownToLine className={icone} />, atalho: "Ctrl+Shift+[", acao: () => empilhar(c.chave, "base") });
      itens.push("sep");
      if (c.papel !== "fundo") {
        itens.push({ rotulo: "Duplicar", icone: <Copy className={icone} />, atalho: "Ctrl+D", acao: () => duplicar(c.chave) });
        itens.push({ rotulo: "Centralizar na arte", icone: <Crosshair className={icone} />, acao: () => centralizar(c.chave) });
      }
      itens.push({ rotulo: "Voltar ao lugar original", icone: <RotateCcw className={icone} />, acao: () => voltarAoLugar(c.chave) });
      itens.push({ rotulo: c.visivel ? "Esconder" : "Mostrar", icone: c.visivel ? <EyeOff className={icone} /> : <Eye className={icone} />, acao: () => mudarCamada(c.chave, { visivel: !c.visivel }) });
      itens.push({ rotulo: c.travada ? "Destravar" : "Travar no lugar", icone: c.travada ? <Unlock className={icone} /> : <Lock className={icone} />, acao: () => mudarCamada(c.chave, { travada: !c.travada }) });
      if (c.url) itens.push({ rotulo: "Baixar este elemento (PNG)", icone: <Download className={icone} />, acao: () => baixarElemento(c) });
      itens.push({ rotulo: "Excluir da imagem", icone: <Trash2 className={icone} />, atalho: "Del", destrutivo: true, acao: () => excluir(c.chave) });
    } else {
      itens.push({ rotulo: "Desfazer", icone: <Undo2 className={icone} />, atalho: "Ctrl+Z", acao: desfazer });
      itens.push({ rotulo: "Refazer", icone: <Redo2 className={icone} />, atalho: "Ctrl+Shift+Z", acao: refazer });
      itens.push({ rotulo: "Mostrar tudo", icone: <Eye className={icone} />, acao: () => acao((cs) => cs.map((k) => ({ ...k, visivel: true }))) });
      itens.push({ rotulo: "Recomeçar como veio", icone: <RotateCcw className={icone} />, acao: recomecar });
      itens.push({ rotulo: "Baixar imagem editada", icone: <Download className={icone} />, acao: baixarEditada });
    }
    if (pilha.length > 1 || (pilha.length === 1 && pilha[0].chave !== c?.chave)) {
      itens.push("sep");
      itens.push({ titulo: "Camadas neste ponto" });
      for (const k of pilha) {
        itens.push({ rotulo: rotuloDaCamada(k), icone: k.travada ? <Lock className={icone} /> : <Layers className={icone} />, ativo: k.chave === selecionada, acao: () => setSelecionada(k.chave) });
      }
    }
    return itens;
  };

  const soltarNaLista = (sobreChave: string) => {
    const de = arrastandoNaLista;
    setArrastandoNaLista(null);
    if (!de || de === sobreChave) return;
    acao((cs) => {
      const lista = cs.slice();
      const i = lista.findIndex((k) => k.chave === de);
      const [m] = lista.splice(i, 1);
      const j = lista.findIndex((k) => k.chave === sobreChave);
      // Na lista, quem está em cima fica na frente: soltar sobre uma linha põe à frente dela.
      lista.splice(m.papel === "fundo" ? 0 : Math.max(lista.filter((k) => k.papel === "fundo").length, j + 1), 0, m);
      return lista;
    });
  };

  const linhaDaCamada = (c: CamadaNoEditor) => (
    <li
      key={c.chave}
      draggable
      onDragStart={(e) => {
        setArrastandoNaLista(c.chave);
        e.dataTransfer.effectAllowed = "move";
      }}
      onDragEnd={() => setArrastandoNaLista(null)}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        soltarNaLista(c.chave);
      }}
      onMouseEnter={() => setSobre(c.chave)}
      onMouseLeave={() => setSobre(null)}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setSelecionada(c.chave);
        abrirMenu(e.clientX, e.clientY, c.chave, []);
      }}
      className={`group flex items-center gap-1.5 rounded-md border px-1.5 py-1 text-[12px] transition-colors ${c.chave === selecionada ? "border-primary bg-primary/10" : "border-transparent hover:border-border hover:bg-muted/40"} ${c.visivel ? "" : "opacity-55"} ${arrastandoNaLista === c.chave ? "opacity-40" : ""}`}
    >
      <GripVertical className="h-3.5 w-3.5 shrink-0 cursor-grab text-muted-foreground/60" />
      <button type="button" className="flex min-w-0 flex-1 items-center gap-2 text-left" onClick={() => setSelecionada(c.chave)}>
        <span className="h-9 w-9 shrink-0 overflow-hidden rounded border border-border" style={{ ...xadrez, backgroundSize: "8px 8px" }}>
          {c.miniatura || c.url ? <img src={c.miniatura || c.url!} alt="" className="h-full w-full object-contain" /> : null}
        </span>
        <span className="truncate">{rotuloDaCamada(c)}</span>
      </button>
      <div className="flex items-center gap-1 text-muted-foreground">
        <button
          type="button"
          className={`hover:text-foreground ${c.travada ? "" : "opacity-0 group-hover:opacity-100"}`}
          aria-label={c.travada ? "Destravar" : "Travar"}
          title={c.travada ? "Travado (clique para soltar)" : "Travar no lugar"}
          onClick={() => mudarCamada(c.chave, { travada: !c.travada })}
        >
          {c.travada ? <Lock className={icone} /> : <Unlock className={icone} />}
        </button>
        <button type="button" className="hover:text-foreground" aria-label={c.visivel ? "Esconder" : "Mostrar"} title={c.visivel ? "Esconder" : "Mostrar"} onClick={() => mudarCamada(c.chave, { visivel: !c.visivel })}>
          {c.visivel ? <Eye className={icone} /> : <EyeOff className={icone} />}
        </button>
      </div>
    </li>
  );

  const itens = itensDoMenu();

  return (
    <Dialog open={aberto} onOpenChange={(v) => !v && !salvando && onFechar()}>
      <DialogContent
        ref={conteudo}
        className="max-w-[98vw] gap-3 p-3 sm:p-4"
        // Centralizada com left 50%, a janela "w-auto" encolhia para meia tela e espremia o painel.
        style={{ width: Math.min(window.innerWidth * 0.98, quadro.largura + (painelAberto ? 290 : 84) + 40) }}
        onContextMenu={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => {
          if (menu || selecionada) e.preventDefault();
        }}
        data-editor-de-camadas=""
      >
        {/* Barra de cima: desfazer à esquerda, saídas à direita. */}
        <div className="flex flex-wrap items-center gap-2 border-b border-border pb-3 pr-8">
          <DialogTitle className="mr-1 flex items-center gap-1.5 text-[15px]">
            <Layers className="h-4 w-4" /> Editar camadas {ehLamina ? "da lâmina" : "da imagem"}
          </DialogTitle>
          <div className="flex items-center gap-0.5">
            <Button type="button" variant="ghost" size="icon" className="h-8 w-8" onClick={desfazer} disabled={!desfeitos.length} title="Desfazer (Ctrl+Z)" aria-label="Desfazer">
              <Undo2 className="h-4 w-4" />
            </Button>
            <Button type="button" variant="ghost" size="icon" className="h-8 w-8" onClick={refazer} disabled={!refeitos.length} title="Refazer (Ctrl+Shift+Z)" aria-label="Refazer">
              <Redo2 className="h-4 w-4" />
            </Button>
            <Button type="button" variant="ghost" size="sm" className="h-8" onClick={recomecar} disabled={carregando} title="Voltar tudo como veio da separação">
              <RotateCcw className="mr-1 h-3.5 w-3.5" /> Recomeçar
            </Button>
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-1.5">
            <Button type="button" variant="outline" size="sm" className="h-8" onClick={baixarEditada} disabled={carregando || !visiveis.length} title="Baixa a composição como está agora (PNG)">
              <Download className="mr-1 h-3.5 w-3.5" /> Baixar imagem editada
            </Button>
            <Button type="button" size="sm" className="h-8" onClick={() => void salvar()} disabled={salvando || carregando || !visiveis.length}>
              {salvando ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Save className="mr-1 h-3.5 w-3.5" />}
              {ehLamina ? "Usar como lâmina (nova versão)" : "Salvar no acervo"}
            </Button>
          </div>
        </div>

        <div className="flex flex-col gap-3 md:flex-row md:items-start">
          {/* Quadro: a imagem montada, editável direto nela. */}
          <div className="flex flex-col items-center gap-2">
            <div
              ref={palco}
              data-palco-das-camadas=""
              className={`relative touch-none select-none overflow-hidden rounded-md border border-border shadow-sm ${emArrasto ? "cursor-grabbing" : sobre ? "cursor-move" : "cursor-default"}`}
              style={{ width: quadro.largura, height: quadro.altura, ...xadrez, contain: "strict" }}
              onPointerDown={aoApertar}
              onPointerMove={aoMover}
              onPointerUp={aoSoltar}
              onPointerCancel={aoSoltar}
              onPointerLeave={() => {
                if (!arrasto.current) setSobre(null);
              }}
              onContextMenu={aoBotaoDireito}
            >
              {carregando ? (
                <div className="absolute inset-0 z-10 flex items-center justify-center bg-background/70 text-[13px] text-muted-foreground">
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Montando as camadas
                </div>
              ) : null}
              {visiveis.map((c) =>
                c.url ? (
                  <img
                    key={c.chave}
                    src={c.url}
                    alt={rotuloDaCamada(c)}
                    draggable={false}
                    crossOrigin="anonymous"
                    className="pointer-events-none absolute left-0 top-0 max-w-none"
                    // Só transform muda no arrasto: a GPU move a imagem sem refazer o layout.
                    style={{
                      width: c.base[0] * quadro.largura,
                      height: c.base[1] * quadro.altura,
                      transform: `translate3d(${c.x * quadro.largura}px, ${c.y * quadro.altura}px, 0) scale(${c.s})`,
                      transformOrigin: "0 0",
                      willChange: "transform",
                    }}
                  />
                ) : null,
              )}
              {guias.map((g, i) => (
                <div
                  key={`${g.eixo}${i}`}
                  className="pointer-events-none absolute bg-fuchsia-500"
                  style={g.eixo === "v" ? { left: g.pos * quadro.largura - 0.5, top: 0, width: 1, height: "100%" } : { top: g.pos * quadro.altura - 0.5, left: 0, height: 1, width: "100%" }}
                />
              ))}
              {realce && !emArrasto ? (
                <div className="pointer-events-none absolute rounded-sm border border-primary/70" style={emPx(caixaNoQuadro(realce))}>
                  <span className="absolute -top-5 left-0 whitespace-nowrap rounded bg-background/90 px-1 text-[10px] text-foreground shadow">{rotuloDaCamada(realce)}</span>
                </div>
              ) : null}
              {sel && sel.visivel && !sel.excluida ? (
                <div className={`pointer-events-none absolute rounded-sm border-2 ${sel.travada ? "border-dashed border-muted-foreground" : "border-primary"}`} style={emPx(caixaNoQuadro(sel))}>
                  <span className="absolute -top-6 left-0 flex items-center gap-1 whitespace-nowrap rounded bg-primary px-1.5 py-0.5 text-[11px] text-primary-foreground">
                    {sel.travada ? <Lock className="h-3 w-3" /> : null}
                    {rotuloDaCamada(sel)} · {Math.round(sel.s * 100)}%
                  </span>
                  {!sel.travada
                    ? ([[0, 0], [1, 0], [0, 1], [1, 1]] as Array<[0 | 1, 0 | 1]>).map((k) => (
                        <div
                          key={k.join("")}
                          role="slider"
                          aria-label="Redimensionar o elemento"
                          aria-valuenow={Math.round(sel.s * 100)}
                          className={`pointer-events-auto absolute h-3 w-3 rounded-[2px] border-2 border-primary bg-background ${k[0] === k[1] ? "cursor-nwse-resize" : "cursor-nesw-resize"}`}
                          style={{ left: k[0] ? undefined : -7, right: k[0] ? -7 : undefined, top: k[1] ? undefined : -7, bottom: k[1] ? -7 : undefined }}
                          onPointerDown={(e) => aoApertarCanto(e, sel, k)}
                        />
                      ))
                    : null}
                </div>
              ) : null}
            </div>
            <p className="text-center text-[12px] text-muted-foreground" style={{ maxWidth: quadro.largura }}>
              {sel
                ? sel.travada
                  ? `${rotuloDaCamada(sel)} está travado. Botão direito para destravar ou escolher outra camada.`
                  : "Arraste para mover (Shift trava o eixo) · cantos mudam o tamanho · clique de novo para pegar o de trás · botão direito para mais opções"
                : "Clique num elemento para selecionar · botão direito para opções. Nada muda na original até você usar ou salvar."}
            </p>
          </div>

          {/* Painel das camadas: recolhe para a imagem ficar maior. */}
          {painelAberto ? (
            <div className="flex w-full flex-col gap-2 md:w-[250px]">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-medium">Camadas · {camadas.length - excluidas.length}</span>
                <div className="flex items-center gap-0.5">
                  <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-[12px]" onClick={() => void baixarTodos()} disabled={carregando} title="Baixa cada elemento em PNG transparente">
                    <Download className="mr-1 h-3.5 w-3.5" /> Baixar elementos
                  </Button>
                  <Button type="button" variant="ghost" size="sm" className="h-7 px-1.5" onClick={() => setPainelAberto(false)} aria-label="Recolher o painel" title="Recolher">
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                </div>
              </div>
              <p className="text-[11px] text-muted-foreground">De cima para baixo = da frente para trás. Arraste a linha para reordenar.</p>
              <ul className="flex max-h-[58vh] flex-col gap-0.5 overflow-auto pr-1">{naLista.map(linhaDaCamada)}</ul>
              {excluidas.length ? (
                <div className="rounded-md border border-dashed border-border p-2">
                  <div className="mb-1 text-[11px] text-muted-foreground">Excluídos ({excluidas.length})</div>
                  <div className="flex flex-wrap gap-1">
                    {excluidas.map((c) => (
                      <Button key={c.chave} type="button" variant="ghost" size="sm" className="h-6 px-1.5 text-[11px]" onClick={() => mudarCamada(c.chave, { excluida: false })} title="Trazer de volta">
                        <RotateCcw className="mr-1 h-3 w-3" /> {rotuloDaCamada(c)}
                      </Button>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          ) : (
            <Button type="button" variant="outline" size="sm" className="h-auto self-stretch px-1.5 py-3 md:flex-col" onClick={() => setPainelAberto(true)} aria-label="Abrir o painel das camadas" title="Camadas">
              <ChevronLeft className="h-4 w-4" />
              <Layers className="h-4 w-4" />
              <span className="text-[11px]">{camadas.length - excluidas.length}</span>
            </Button>
          )}
        </div>

        {/* Menu do botão direito: dentro da janela (fora dela o diálogo fecharia). */}
        {menu ? (
          <>
            <div
              className="absolute inset-0 z-40"
              onPointerDown={() => setMenu(null)}
              onContextMenu={(e) => {
                e.preventDefault();
                setMenu(null);
              }}
            />
            <div
              role="menu"
              data-menu-das-camadas=""
              className="absolute z-50 w-60 rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-lg"
              style={{
                left: Math.max(4, Math.min(menu.x, (conteudo.current?.clientWidth ?? 600) - 248)),
                top: Math.max(4, Math.min(menu.y, (conteudo.current?.scrollHeight ?? 600) - itens.length * 30 - 16)),
              }}
            >
              {itens.map((it, i) =>
                it === "sep" ? (
                  <div key={`s${i}`} className="my-1 h-px bg-border" />
                ) : "titulo" in it ? (
                  <div key={`t${i}`} className="truncate px-2 pb-1 pt-1.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                    {it.titulo}
                  </div>
                ) : (
                  <button
                    key={`${it.rotulo}${i}`}
                    type="button"
                    role="menuitem"
                    className={`flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-[13px] hover:bg-accent ${it.destrutivo ? "text-destructive hover:bg-destructive/10" : ""} ${it.ativo ? "bg-primary/10" : ""}`}
                    onClick={() => {
                      setMenu(null);
                      it.acao();
                    }}
                  >
                    <span className="text-muted-foreground">{it.icone}</span>
                    <span className="flex-1 truncate">{it.rotulo}</span>
                    {it.atalho ? <span className="text-[11px] text-muted-foreground">{it.atalho}</span> : null}
                  </button>
                ),
              )}
            </div>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

export default EditorDeCamadas;
