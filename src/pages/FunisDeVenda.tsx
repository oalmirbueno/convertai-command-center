import { Link, useParams } from "react-router-dom";
import { CabecalhoDePagina, botao } from "@/components/sistema";
import { repositorioLocalDeFunis } from "@/features/funis-vendas/data/repositorioLocal";
import EditorDoFunilDeVenda from "@/features/funis-vendas/telas/EditorDoFunilDeVenda";
import ListaDeFunisDeVenda from "@/features/funis-vendas/telas/ListaDeFunisDeVenda";

/**
 * Área de funis de venda. Admin na rota. Dados do seed local, sem banco.
 */
export default function FunisDeVenda() {
  const { slug } = useParams();
  const repositorio = repositorioLocalDeFunis;
  if (!slug) return <ListaDeFunisDeVenda mapa={repositorio.lerMapa()} />;
  const detalhe = repositorio.lerFunil(slug);
  if (!detalhe) {
    return (
      <div className="min-w-0 space-y-6">
        <CabecalhoDePagina titulo="Funil não encontrado" voltar={{ para: "/funis", rotulo: "Funis" }} />
        <Link to="/funis" className={botao.secundario}>Voltar aos funis</Link>
      </div>
    );
  }
  return <EditorDoFunilDeVenda key={detalhe.funil.id} detalhe={detalhe} />;
}
