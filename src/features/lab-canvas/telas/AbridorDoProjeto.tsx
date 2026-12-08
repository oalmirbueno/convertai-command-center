import { lazy, Suspense, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { lerProjeto } from "@/lib/laboratorio/api";
import { ehCanvasDeMapa } from "../persistencia";

const EditorDoMapa = lazy(() => import("./EditorDoMapa"));

/**
 * Abre um projeto do Laboratório no editor certo: o mapa (canvas branco novo,
 * INF-24) quando o canvas é `lab-canvas-v1`; senão, o editor atual.
 */
export default function AbridorDoProjeto({ projetoId, clientes, onVoltar, antigo }: { projetoId: string; clientes: { id: string; nome: string }[]; onVoltar: () => void; antigo: ReactNode }) {
  const q = useQuery({ queryKey: ["laboratorio", "projeto", projetoId, "mapa"], queryFn: () => lerProjeto(projetoId), staleTime: Infinity, refetchOnWindowFocus: false, retry: 1 });
  if (q.isLoading) return <div className="flex h-[60vh] items-center justify-center text-muted-foreground"><Loader2 className="mr-2 h-5 w-5 animate-spin" /> Abrindo…</div>;
  if (q.data && ehCanvasDeMapa(q.data.projeto.canvas)) {
    return (
      <Suspense fallback={<div className="flex h-[60vh] items-center justify-center text-muted-foreground"><Loader2 className="mr-2 h-5 w-5 animate-spin" /> Abrindo o mapa…</div>}>
        <EditorDoMapa projetoId={projetoId} clientes={clientes} onVoltar={onVoltar} />
      </Suspense>
    );
  }
  return <>{antigo}</>;
}
