import { useEffect, useRef, useState } from "react";
import { Download, Layers, Loader2, PenTool } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { textoDoErro, usd } from "@/lib/mesa/api";
import { type AlvoDasCamadas, type CamadaDaImagem, camadasExistentes, ESTIMATIVA_DAS_CAMADAS_USD, separarEmCamadas } from "./ferramentasApi";
import { EditorDeCamadas } from "./EditorDeCamadas";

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

  return (
    <div className={`flex flex-col gap-2 ${className}`} data-separar-em-camadas="">
      <div className="flex flex-wrap gap-2">
        {camadas.length > 1 ? (
          <Button type="button" size="sm" onClick={() => setEditando(true)} disabled={separando || ocupado} title="Mover, redimensionar, esconder ou excluir elementos direto na imagem">
            <PenTool className="mr-1 h-3.5 w-3.5" /> Editar camadas
          </Button>
        ) : null}
        <Button
          type="button"
          size="sm"
          variant={armado ? "default" : "outline"}
          disabled={separando || ocupado}
          aria-busy={separando}
          title="Nano Banana 3: fundo refeito atrás dos objetos e cada objeto ou texto como PNG transparente, para editar camada a camada. Tudo vai para o acervo; a original não muda."
          onClick={() => void separar()}
        >
          {separando ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Layers className="mr-1 h-3.5 w-3.5" />}
          {separando ? `Separando · ${segundos}s` : armado ? `Confirmar ~${usd(ESTIMATIVA_DAS_CAMADAS_USD)}` : `${camadas.length ? "Separar de novo" : "Separar em camadas"} · ~${usd(ESTIMATIVA_DAS_CAMADAS_USD)}`}
        </Button>
      </div>
      {separando ? <p className="text-[12px] text-muted-foreground">Costuma levar de 20 a 40 s. Deixe esta tela aberta até terminar.</p> : null}
      {camadas.length ? (
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4" data-camadas-da-imagem="">
          {camadas.map((c) => (
            <figure key={c.imagemId || c.ordem} className="flex flex-col gap-1">
              <div
                className="aspect-square overflow-hidden rounded-md border border-border"
                style={{ backgroundImage: "repeating-conic-gradient(#d4d4d4 0% 25%, #ffffff 0% 50%)", backgroundSize: "16px 16px" }}
              >
                {c.url ? <img src={c.url} alt={c.nome} className="h-full w-full object-contain" loading="lazy" /> : null}
              </div>
              <figcaption className="flex items-center justify-between gap-1 text-[11px] text-muted-foreground">
                <span>{c.papel === "fundo" ? "Fundo" : `Camada ${c.ordem}`}</span>
                {c.url ? (
                  <a href={c.url} download target="_blank" rel="noreferrer" aria-label={`Baixar ${c.papel === "fundo" ? "fundo" : `camada ${c.ordem}`}`} className="hover:text-foreground">
                    <Download className="h-3 w-3" />
                  </a>
                ) : null}
              </figcaption>
            </figure>
          ))}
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
