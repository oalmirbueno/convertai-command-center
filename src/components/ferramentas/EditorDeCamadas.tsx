import { useCallback, useEffect, useRef, useState, type PointerEvent as PointerDoReact } from "react";
import { ArrowDown, ArrowUp, Eye, EyeOff, Loader2, RotateCcw, Save, Trash2, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { textoDoErro } from "@/lib/mesa/api";
import { type AlvoDasCamadas, type CamadaDaImagem, salvarComposicaoDasCamadas } from "./ferramentasApi";

/**
 * Editor de camadas (08/12/2026; dono: "área pra editar ali mesmo na imagem,
 * igual Figma e Photoshop: mover, arrastar, excluir elementos"). Recebe as
 * camadas que o Nano Banana 3 separou (fundo + PNGs transparentes no tamanho
 * da arte) e deixa: clicar no elemento para selecionar (pelo pixel visível),
 * arrastar para mover, puxar o canto para aumentar ou diminuir, setas para
 * ajuste fino, Delete para excluir, olho para esconder, subir e descer na
 * pilha, Ctrl+Z para desfazer. Salvar recompõe tudo no navegador (canvas) no
 * tamanho da arte original: na lâmina vira a versão seguinte, na Mesa Foto
 * uma imagem nova no acervo. Nada é apagado: a original e as camadas ficam.
 */

type Transformacao = { x: number; y: number; s: number; visivel: boolean; excluida: boolean };
type Alfa = { largura: number; altura: number; dados: Uint8ClampedArray } | null;
type Caixa = [number, number, number, number];
type CamadaNoEditor = CamadaDaImagem & Transformacao & { chave: string; img: HTMLImageElement | null; alfa: Alfa; caixa: Caixa };
type Retrato = { chave: string; t: Transformacao }[];

const LADO_DO_ALFA = 256;
const LIMIAR_DO_ALFA = 24;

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
export function acertaCamada(c: Pick<CamadaNoEditor, "x" | "y" | "s" | "alfa" | "caixa">, px: number, py: number): boolean {
  const u = (px - c.x) / c.s;
  const v = (py - c.y) / c.s;
  if (u < 0 || v < 0 || u >= 1 || v >= 1) return false;
  if (!c.alfa) return u >= c.caixa[0] && u <= c.caixa[2] && v >= c.caixa[1] && v <= c.caixa[3];
  const { largura: w, altura: h, dados } = c.alfa;
  return dados[(Math.floor(v * h) * w + Math.floor(u * w)) * 4 + 3] > LIMIAR_DO_ALFA;
}

function carregar(url: string): Promise<HTMLImageElement> {
  return new Promise((ok, falha) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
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
    const ctx = c.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, w, h);
    return { largura: w, altura: h, dados: ctx.getImageData(0, 0, w, h).data };
  } catch {
    return null;
  }
}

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
  const [camadas, setCamadas] = useState<CamadaNoEditor[]>([]);
  const [carregando, setCarregando] = useState(false);
  const [selecionada, setSelecionada] = useState<string | null>(null);
  const [historico, setHistorico] = useState<Retrato[]>([]);
  const [salvando, setSalvando] = useState(false);
  const [quadro, setQuadro] = useState({ largura: 480, altura: 600 });
  const [tamanhoFinal, setTamanhoFinal] = useState<{ largura: number; altura: number } | null>(null);
  const palco = useRef<HTMLDivElement | null>(null);
  const arrasto = useRef<null | { modo: "mover" | "escala"; chave: string; px: number; py: number; t: Transformacao; centro: [number, number]; bc: [number, number] }>(null);

  // Abre as camadas (com CORS, para ler o alfa e exportar) e o tamanho da origem.
  useEffect(() => {
    if (!aberto) return;
    let vivo = true;
    setCarregando(true);
    setSelecionada(null);
    setHistorico([]);
    Promise.all(entrada.map(async (c, i) => {
      const img = c.url ? await carregar(c.url).catch(() => null) : null;
      const alfa = img && c.papel !== "fundo" ? lerAlfa(img) : null;
      return { ...c, chave: c.imagemId || `c${i}`, x: 0, y: 0, s: 1, visivel: true, excluida: false, img, alfa, caixa: c.papel === "fundo" ? [0, 0, 1, 1] as Caixa : caixaDoAlfa(alfa) };
    })).then(async (lista) => {
      const origem = origemUrl ? await carregar(origemUrl).catch(() => null) : null;
      const base = origem ?? lista.find((c) => c.img)?.img ?? null;
      if (!vivo) return;
      setCamadas(lista.sort((a, b) => a.ordem - b.ordem));
      setTamanhoFinal(base ? { largura: base.naturalWidth, altura: base.naturalHeight } : null);
      setCarregando(false);
    });
    return () => {
      vivo = false;
    };
  }, [aberto, entrada, origemUrl]);

  // Tamanho do quadro na tela: cabe em ~62% da largura e 74% da altura da janela, na proporção da arte.
  useEffect(() => {
    const medir = () => {
      const p = tamanhoFinal ? tamanhoFinal.largura / tamanhoFinal.altura : 0.8;
      const maxL = Math.max(240, window.innerWidth * (window.innerWidth < 768 ? 0.9 : 0.6));
      const maxA = Math.max(240, window.innerHeight * 0.72);
      const largura = Math.floor(Math.min(maxL, maxA * p));
      setQuadro({ largura, altura: Math.round(largura / p) });
    };
    medir();
    window.addEventListener("resize", medir);
    return () => window.removeEventListener("resize", medir);
  }, [tamanhoFinal]);

  const retrato = useCallback((): Retrato => camadas.map((c) => ({ chave: c.chave, t: { x: c.x, y: c.y, s: c.s, visivel: c.visivel, excluida: c.excluida } })), [camadas]);
  const guardar = useCallback(() => setHistorico((h) => h.concat([retrato()]).slice(-40)), [retrato]);
  const desfazer = useCallback(() => {
    setHistorico((h) => {
      const ultimo = h[h.length - 1];
      if (!ultimo) return h;
      const ordem = ultimo.map((r) => r.chave);
      setCamadas((cs) => ordem.map((k) => {
        const c = cs.find((x) => x.chave === k)!;
        return { ...c, ...ultimo.find((r) => r.chave === k)!.t };
      }));
      return h.slice(0, -1);
    });
  }, []);
  const mudar = (chave: string, parcial: Partial<Transformacao>) => setCamadas((cs) => cs.map((c) => (c.chave === chave ? { ...c, ...parcial } : c)));

  const excluir = useCallback((chave: string) => {
    guardar();
    mudar(chave, { excluida: true });
    setSelecionada(null);
  }, [guardar]);

  const mover = (chave: string, passo: -1 | 1) => {
    guardar();
    setCamadas((cs) => {
      const i = cs.findIndex((c) => c.chave === chave);
      const j = i + passo;
      if (i < 0 || j < 0 || j >= cs.length) return cs;
      const nova = cs.slice();
      [nova[i], nova[j]] = [nova[j], nova[i]];
      return nova;
    });
  };

  // Teclado: Delete exclui, setas movem, Ctrl+Z desfaz.
  useEffect(() => {
    if (!aberto) return;
    const aoTeclar = (e: KeyboardEvent) => {
      const alvoDoTeclado = e.target as HTMLElement | null;
      if (alvoDoTeclado && /INPUT|TEXTAREA/.test(alvoDoTeclado.tagName)) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        desfazer();
        return;
      }
      if (!selecionada) return;
      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        excluir(selecionada);
        return;
      }
      const passo = e.shiftKey ? 0.01 : 0.002;
      const d = { ArrowLeft: [-passo, 0], ArrowRight: [passo, 0], ArrowUp: [0, -passo], ArrowDown: [0, passo] }[e.key];
      if (d) {
        e.preventDefault();
        setCamadas((cs) => cs.map((c) => (c.chave === selecionada ? { ...c, x: c.x + d[0], y: c.y + d[1] } : c)));
      }
    };
    window.addEventListener("keydown", aoTeclar);
    return () => window.removeEventListener("keydown", aoTeclar);
  }, [aberto, selecionada, desfazer, excluir]);

  const pontoNoQuadro = (e: PointerDoReact) => {
    const r = palco.current!.getBoundingClientRect();
    return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height] as [number, number];
  };

  const aoApertar = (e: PointerDoReact<HTMLDivElement>) => {
    if (!palco.current) return;
    const [px, py] = pontoNoQuadro(e);
    // De cima para baixo: o primeiro pixel visível ganha (o fundo só se nada mais estiver ali).
    const candidatas = camadas.filter((c) => c.visivel && !c.excluida).reverse();
    const achada = candidatas.find((c) => c.papel !== "fundo" && acertaCamada(c, px, py)) ?? candidatas.find((c) => c.papel === "fundo" && acertaCamada(c, px, py));
    if (!achada) {
      setSelecionada(null);
      return;
    }
    setSelecionada(achada.chave);
    guardar();
    palco.current.setPointerCapture(e.pointerId);
    arrasto.current = { modo: "mover", chave: achada.chave, px, py, t: achada, centro: [0, 0], bc: [0, 0] };
  };

  const aoApertarAlca = (e: PointerDoReact<HTMLDivElement>, c: CamadaNoEditor) => {
    e.stopPropagation();
    if (!palco.current) return;
    const [px, py] = pontoNoQuadro(e);
    const bc: [number, number] = [(c.caixa[0] + c.caixa[2]) / 2, (c.caixa[1] + c.caixa[3]) / 2];
    guardar();
    palco.current.setPointerCapture(e.pointerId);
    arrasto.current = { modo: "escala", chave: c.chave, px, py, t: c, centro: [c.x + bc[0] * c.s, c.y + bc[1] * c.s], bc };
  };

  const aoMover = (e: PointerDoReact<HTMLDivElement>) => {
    const a = arrasto.current;
    if (!a) return;
    const [px, py] = pontoNoQuadro(e);
    if (a.modo === "mover") {
      mudar(a.chave, { x: a.t.x + (px - a.px), y: a.t.y + (py - a.py) });
      return;
    }
    const antes = Math.hypot(a.px - a.centro[0], a.py - a.centro[1]) || 1e-6;
    const agora = Math.hypot(px - a.centro[0], py - a.centro[1]);
    const s = Math.min(5, Math.max(0.05, a.t.s * (agora / antes)));
    mudar(a.chave, { s, x: a.centro[0] - a.bc[0] * s, y: a.centro[1] - a.bc[1] * s });
  };

  const aoSoltar = (e: PointerDoReact<HTMLDivElement>) => {
    if (arrasto.current && palco.current?.hasPointerCapture(e.pointerId)) palco.current.releasePointerCapture(e.pointerId);
    arrasto.current = null;
  };

  const salvar = async () => {
    const W = tamanhoFinal?.largura ?? 1080;
    const H = tamanhoFinal?.altura ?? 1350;
    let dataUrl = "";
    try {
      const c = document.createElement("canvas");
      c.width = W;
      c.height = H;
      const ctx = c.getContext("2d")!;
      ctx.imageSmoothingQuality = "high";
      for (const k of camadas) {
        if (!k.visivel || k.excluida || !k.img) continue;
        ctx.drawImage(k.img, k.x * W, k.y * H, k.s * W, k.s * H);
      }
      dataUrl = c.toDataURL("image/png");
    } catch {
      toast.error("Não foi possível montar a imagem", { description: "O navegador bloqueou a leitura das camadas. Recarregue a página e tente de novo." });
      return;
    }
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

  const sel = camadas.find((c) => c.chave === selecionada) ?? null;
  const visiveis = camadas.filter((c) => c.visivel && !c.excluida);
  const rotulo = (c: CamadaNoEditor) => (c.papel === "fundo" ? "Fundo" : `Elemento ${c.ordem}`);

  return (
    <Dialog open={aberto} onOpenChange={(v) => !v && !salvando && onFechar()}>
      <DialogContent className="max-w-[96vw] w-auto p-4" data-editor-de-camadas="">
        <DialogTitle className="text-[15px]">Editar camadas {ehLamina ? "da lâmina" : "da imagem"}</DialogTitle>
        <div className="flex flex-col gap-4 md:flex-row">
          <div className="flex flex-col gap-2">
            <div
              ref={palco}
              className="relative touch-none select-none overflow-hidden rounded-md border border-border"
              style={{
                width: quadro.largura,
                height: quadro.altura,
                backgroundImage: "repeating-conic-gradient(#e5e5e5 0% 25%, #ffffff 0% 50%)",
                backgroundSize: "16px 16px",
                cursor: arrasto.current ? "grabbing" : "default",
              }}
              onPointerDown={aoApertar}
              onPointerMove={aoMover}
              onPointerUp={aoSoltar}
              onPointerCancel={aoSoltar}
            >
              {carregando ? (
                <div className="absolute inset-0 flex items-center justify-center text-[13px] text-muted-foreground">
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Abrindo as camadas
                </div>
              ) : null}
              {visiveis.map((c) =>
                c.url ? (
                  <img
                    key={c.chave}
                    src={c.url}
                    alt={rotulo(c)}
                    draggable={false}
                    crossOrigin="anonymous"
                    className="pointer-events-none absolute max-w-none"
                    style={{ left: c.x * quadro.largura, top: c.y * quadro.altura, width: c.s * quadro.largura, height: c.s * quadro.altura }}
                  />
                ) : null
              )}
              {sel && sel.visivel && !sel.excluida ? (
                <div
                  className="pointer-events-none absolute border-2 border-primary"
                  style={{
                    left: (sel.x + sel.caixa[0] * sel.s) * quadro.largura,
                    top: (sel.y + sel.caixa[1] * sel.s) * quadro.altura,
                    width: (sel.caixa[2] - sel.caixa[0]) * sel.s * quadro.largura,
                    height: (sel.caixa[3] - sel.caixa[1]) * sel.s * quadro.altura,
                  }}
                >
                  <div
                    role="slider"
                    aria-label="Redimensionar o elemento"
                    aria-valuenow={Math.round(sel.s * 100)}
                    className="pointer-events-auto absolute -bottom-2 -right-2 h-4 w-4 cursor-nwse-resize rounded-sm border-2 border-primary bg-background"
                    onPointerDown={(e) => aoApertarAlca(e, sel)}
                  />
                </div>
              ) : null}
            </div>
            <p className="max-w-[60ch] text-[12px] text-muted-foreground">
              Clique num elemento para selecionar. Arraste para mover e puxe o canto para aumentar ou diminuir. As setas fazem o ajuste fino (Shift anda mais), Delete exclui e Ctrl+Z desfaz.
            </p>
          </div>
          <div className="flex min-w-[220px] flex-col gap-2">
            <div className="text-[12px] font-medium text-muted-foreground">Camadas (a de cima fica na frente)</div>
            <ul className="flex max-h-[52vh] flex-col gap-1 overflow-auto">
              {camadas.slice().reverse().map((c) => (
                <li
                  key={c.chave}
                  className={`flex items-center gap-2 rounded-md border px-2 py-1 text-[12px] ${c.chave === selecionada ? "border-primary bg-primary/5" : "border-border"} ${c.excluida ? "opacity-50" : ""}`}
                >
                  <button type="button" className="flex flex-1 items-center gap-2 text-left" onClick={() => setSelecionada(c.chave)} disabled={c.excluida}>
                    <span
                      className="h-8 w-8 shrink-0 overflow-hidden rounded border border-border"
                      style={{ backgroundImage: "repeating-conic-gradient(#e5e5e5 0% 25%, #ffffff 0% 50%)", backgroundSize: "8px 8px" }}
                    >
                      {c.url ? <img src={c.url} alt="" className="h-full w-full object-contain" /> : null}
                    </span>
                    <span className={c.excluida ? "line-through" : ""}>{rotulo(c)}</span>
                  </button>
                  {c.excluida ? (
                    <Button type="button" variant="ghost" size="sm" className="h-6 px-1.5 text-[11px]" onClick={() => { guardar(); mudar(c.chave, { excluida: false }); }}>
                      Voltar
                    </Button>
                  ) : (
                    <>
                      <button type="button" aria-label={c.visivel ? "Esconder" : "Mostrar"} title={c.visivel ? "Esconder" : "Mostrar"} onClick={() => { guardar(); mudar(c.chave, { visivel: !c.visivel }); }}>
                        {c.visivel ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                      </button>
                      <button type="button" aria-label="Para a frente" title="Para a frente" onClick={() => mover(c.chave, 1)}>
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button type="button" aria-label="Para trás" title="Para trás" onClick={() => mover(c.chave, -1)}>
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      <button type="button" aria-label="Excluir" title="Excluir" onClick={() => excluir(c.chave)}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </>
                  )}
                </li>
              ))}
            </ul>
            <div className="mt-auto flex flex-wrap gap-2 pt-2">
              <Button type="button" variant="outline" size="sm" onClick={desfazer} disabled={!historico.length}>
                <Undo2 className="mr-1 h-3.5 w-3.5" /> Desfazer
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  guardar();
                  setCamadas((cs) => cs.slice().sort((a, b) => a.ordem - b.ordem).map((c) => ({ ...c, x: 0, y: 0, s: 1, visivel: true, excluida: false })));
                }}
              >
                <RotateCcw className="mr-1 h-3.5 w-3.5" /> Recomeçar
              </Button>
              <Button type="button" size="sm" onClick={() => void salvar()} disabled={salvando || carregando || !visiveis.length}>
                {salvando ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Save className="mr-1 h-3.5 w-3.5" />}
                {ehLamina ? "Salvar como nova versão" : "Salvar no acervo"}
              </Button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default EditorDeCamadas;
