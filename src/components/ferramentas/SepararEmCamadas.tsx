import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronRight, Download, Layers, Loader2, PenTool, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { textoDoErro, usd } from "@/lib/mesa/api";
import { type AlvoDasCamadas, type CamadaDaImagem, camadasExistentes, ESTIMATIVA_DAS_CAMADAS_USD, separarEmCamadas } from "./ferramentasApi";
import { baixarArquivo, EditorDeCamadas } from "./EditorDeCamadas";

/**
 * "Separar em camadas" (08/12/2026, Nano Banana 3): na Mesa Foto (foto do
 * acervo) e no Estúdio da Mesa (arte da lâmina). O fundo volta refeito atrás
 * dos objetos e cada objeto ou texto vem como PNG transparente; tudo entra no
 * acervo e a origem não muda. Custo à vista e segundo clique para confirmar.
 */
export function SepararEmCamadas({
  alvo,
  ocupado = false,
  aoSeparar,
  aoSalvarEdicao,
  className = "",
}: {
  alvo: AlvoDasCamadas;
  /** Depois de salvar no editor (ex.: recarregar a lâmina com a versão nova). */
  aoSalvarEdicao?: (r: { versao: number | null; url: string | null }) => void;
  /** Outra ferramenta rodando: o botão espera. */
  ocupado?: boolean;
  aoSeparar?: (camadas: CamadaDaImagem[]) => void;
  className?: string;
}) {
  const [armado, setArmado] = useState(false);
  const [separando, setSeparando] = useState(false);
  const [camadas, setCamadas] = useState<CamadaDaImagem[]>([]);
  const [segundos, setSegundos] = useState(0);
  const [origemUrl, setOrigemUrl] = useState<string | null>(null);
  const [editando, setEditando] = useState(false);
  // Recolhido por padrão: a lâmina fica limpa; abre quando há camadas para ver.
  const [aberto, setAberto] = useState(false);
  const baixarTodas = async () => {
    for (const c of camadas.filter((x) => x.url)) {
      await baixarArquivo(c.url!, `${c.papel === "fundo" ? "fundo" : `elemento-${c.ordem}`}.png`).catch(() => {});
      await new Promise((r) => window.setTimeout(r, 350));
    }
  };
  const vivo = useRef(true);
  const chave = "trabalhoId" in alvo ? `${alvo.trabalhoId}:${alvo.ordem}:${alvo.versao ?? ""}` : alvo.imagemId;

  useEffect(() => {
    vivo.current = true;
    return () => {
      vivo.current = false;
    };
  }, []);
  // Camadas já separadas desta imagem ou lâmina: o editor abre sem pagar de novo.
  useEffect(() => {
    setCamadas([]);
    setOrigemUrl(null);
    let vivo = true;
    camadasExistentes(alvo)
      .then((r) => {
        if (!vivo) return;
        setCamadas(r.camadas);
        setOrigemUrl(r.origemUrl);
      })
      .catch(() => {});
    return () => {
      vivo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chave]);
  useEffect(() => {
    if (!separando) return;
    setSegundos(0);
    const inicio = Date.now();
    const id = window.setInterval(() => setSegundos(Math.round((Date.now() - inicio) / 1000)), 1000);
    return () => window.clearInterval(id);
  }, [separando]);

  const separar = async () => {
    if (separando || ocupado) return;
    if (!armado) {
      setArmado(true);
      window.setTimeout(() => setArmado(false), 6000);
      return;
    }
    setArmado(false);
    setSeparando(true);
    try {
      const r = await separarEmCamadas(alvo);
      if (!vivo.current) return;
      setCamadas(r.camadas);
      if (r.camadas.length > 1) setEditando(true);
      if (!origemUrl) camadasExistentes(alvo).then((x) => vivo.current && setOrigemUrl(x.origemUrl)).catch(() => {});
      toast.success(`${r.camadas.length} camada${r.camadas.length === 1 ? "" : "s"} no acervo`, {
        description: [`Custo ${usd(r.custoUsd)}. A original não muda.`, r.avisos[r.avisos.length - 1] || ""].filter(Boolean).join(" "),
      });
      if (aoSeparar) aoSeparar(r.camadas);
    } catch (e) {
      toast.error("Não foi possível separar em camadas", { description: textoDoErro(e) });
    } finally {
      if (vivo.current) setSeparando(false);
    }
  };

  const temCamadas = camadas.length > 1;
  return (
    <div className={`rounded-md border border-border bg-card/40 ${className}`} data-separar-em-camadas="">
      {/* Cabeçalho: sempre uma linha só; o resto recolhe. */}
      <div className="flex flex-wrap items-center gap-2 px-2.5 py-2">
        <button
          type="button"
          className="flex items-center gap-1.5 text-[12px] font-medium"
          onClick={() => setAberto((a) => !a)}
          aria-expanded={aberto}
          title={aberto ? "Recolher" : "Mostrar as camadas"}
        >
          {aberto ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          <Layers className="h-3.5 w-3.5" />
          Camadas{temCamadas ? ` · ${camadas.length}` : ""}
        </button>
        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          {temCamadas ? (
            <Button type="button" size="sm" className="h-7 px-2.5 text-[12px]" onClick={() => setEditando(true)} disabled={separando || ocupado} title="Mover, redimensionar, esconder ou excluir elementos direto na imagem">
              <PenTool className="mr-1 h-3.5 w-3.5" /> Editar na imagem
            </Button>
          ) : null}
          <Button
            type="button"
            size="sm"
            className="h-7 px-2.5 text-[12px]"
            variant={armado ? "default" : temCamadas ? "ghost" : "outline"}
            disabled={separando || ocupado}
            aria-busy={separando}
            title="Nano Banana 3: fundo refeito atrás dos objetos e cada objeto ou texto como PNG transparente. Tudo vai para o acervo; a original não muda."
            onClick={() => void separar()}
          >
            {separando ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : temCamadas ? <RefreshCw className="mr-1 h-3.5 w-3.5" /> : <Layers className="mr-1 h-3.5 w-3.5" />}
            {separando ? `Separando · ${segundos}s` : armado ? `Confirmar ~${usd(ESTIMATIVA_DAS_CAMADAS_USD)}` : temCamadas ? "Separar de novo" : `Separar em camadas · ~${usd(ESTIMATIVA_DAS_CAMADAS_USD)}`}
          </Button>
        </div>
      </div>
      {separando ? <p className="px-2.5 pb-2 text-[12px] text-muted-foreground">Costuma levar de 20 a 40 s. Deixe esta tela aberta; o editor abre sozinho.</p> : null}
      {aberto && temCamadas ? (
        <div className="border-t border-border px-2.5 py-2">
          <div className="flex gap-1.5 overflow-x-auto pb-1" data-camadas-da-imagem="">
            {camadas.map((c) => (
              <button
                key={c.imagemId || c.ordem}
                type="button"
                onClick={() => setEditando(true)}
                title={`${c.papel === "fundo" ? "Fundo" : `Elemento ${c.ordem}`}: abrir no editor`}
                className="h-14 w-14 shrink-0 overflow-hidden rounded border border-border hover:border-primary"
                style={{ backgroundImage: "repeating-conic-gradient(#d4d4d4 0% 25%, #ffffff 0% 50%)", backgroundSize: "8px 8px" }}
              >
                {c.url ? <img src={c.url} alt={c.nome} className="h-full w-full object-contain" loading="lazy" /> : null}
              </button>
            ))}
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
            <span>Fundo + {camadas.length - 1} elemento{camadas.length - 1 === 1 ? "" : "s"}, já no acervo.</span>
            <button type="button" className="inline-flex items-center gap-1 hover:text-foreground" onClick={() => void baixarTodas()}>
              <Download className="h-3 w-3" /> Baixar elementos
            </button>
          </div>
        </div>
      ) : null}
      {editando ? (
        <EditorDeCamadas
          aberto={editando}
          onFechar={() => setEditando(false)}
          alvo={alvo}
          camadas={camadas}
          origemUrl={origemUrl}
          aoSalvar={aoSalvarEdicao}
        />
      ) : null}
    </div>
  );
}

export default SepararEmCamadas;
