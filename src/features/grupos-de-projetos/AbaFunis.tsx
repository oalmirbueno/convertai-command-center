import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { FolderOpen, Route } from "lucide-react";
import { Carregando, EstadoDeErro, botao, texto, juntar } from "@/components/sistema";
import { CartaoDeProjeto } from "@/components/laboratorio/CartaoDeProjeto";
import { type ClienteDoLab } from "@/components/laboratorio/Seletores";
import { chaveDosProjetos, ehProjetoDeSistema, listarProjetos } from "@/lib/laboratorio/api";
import { textoDoErro } from "@/lib/mesa/api";
import ListaAgrupada from "./ListaAgrupada";
import { lerIdsDosMapas } from "./repositorio";

/**
 * Aba "Funis" do Laboratório (INF-26): os mapas de funil (canvas), organizados nos mesmos grupos dos projetos.
 * Mapa = projeto no formato lab-canvas-v1. Se o banco não deixar descobrir o formato, vale o critério dos nós (mapa tem 1 nó).
 * Em cada grupo, "Montar funil do seed" oferece o rascunho de cada produto do seed de ofertas (um por clique).
 */
export default function AbaFunis({ clientes, onAbrir }: { clientes: ClienteDoLab[]; onAbrir: (id: string) => void }) {
  const projetos = useQuery({ queryKey: chaveDosProjetos, queryFn: listarProjetos, staleTime: 30_000 });
  const mapas = useQuery({ queryKey: ["laboratorio", "ids-dos-mapas"], queryFn: lerIdsDosMapas, staleTime: 30_000 });
  const itens = useMemo(() => {
    const ids = mapas.data ?? null;
    return (projetos.data || [])
      .filter((p) => p.status === "ativo" && !ehProjetoDeSistema(p.nome))
      .filter((p) => (ids ? ids.has(p.id) : p.total_nos === 1))
      .map((p) => ({ id: p.id, nome: p.nome, busca: p.cliente_nome || "", p }));
  }, [projetos.data, mapas.data]);

  return (
    <div className="min-w-0 space-y-4" data-aba-funis="">
      <div className="flex min-w-0 items-baseline gap-3">
        <h2 className={juntar(texto.tituloSecao, "shrink-0")}>Funis</h2>
        <p className={juntar(texto.auxiliar, "min-w-0 truncate")}>Os mapas de funil do Laboratório, por grupo. Arraste um cartão para outro grupo.</p>
      </div>
      {projetos.isLoading || mapas.isLoading ? (
        <Carregando forma="grade" rotulo="Lendo os funis" />
      ) : projetos.isError ? (
        <EstadoDeErro titulo="Não deu para ler os funis" descricao={textoDoErro(projetos.error)} acao={<button type="button" className={botao.secundario} onClick={() => void projetos.refetch()}>Tentar de novo</button>} />
      ) : (
        <ListaAgrupada
          vista="funis"
          itens={itens}
          classeDaGrade="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
          oferecerSeed
          onAbrirProjeto={onAbrir}
          vazio={
            <p className="flex items-center gap-2 rounded-2xl border border-dashed border-[#D5D9DD] bg-white px-5 py-6 text-[15px] text-[#6B7178]" data-funis-vazio="">
              <Route className="h-5 w-5" aria-hidden="true" /> Nenhum funil montado ainda. Crie os grupos e use “Montar funil do seed”, ou peça um funil na Início.
            </p>
          }
          renderItem={({ p }, { itensDeMover }) => (
            <CartaoDeProjeto projeto={p} clientes={clientes} onAbrir={() => onAbrir(p.id)} acoes={[{ rotulo: "Abrir", icone: <FolderOpen className="h-4 w-4" />, aoEscolher: () => onAbrir(p.id) }, ...itensDeMover]} />
          )}
        />
      )}
    </div>
  );
}
