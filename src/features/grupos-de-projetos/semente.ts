import { criarProjeto } from "@/lib/laboratorio/api";
import { modeloSugerido, ofertaDoProduto, produtoDaAceleriq, produtosDaAceleriq } from "@/features/lab-canvas/dono";
import { canvasDoMapa } from "@/features/lab-canvas/persistencia";
import { modeloPorId } from "@/features/lab-canvas/templates";
import type { MapaDoLab } from "@/features/lab-canvas/tipos";
import { GRUPO_DO_PRODUTO, type ProdutoDoSeed } from "./sugeridos";

/**
 * "Montar funil a partir do seed" (INF-26): cria UM mapa rascunho do produto, com o modelo que o
 * jeito de vender sugere, a oferta e o preço lidos do seed como estão (nada inventado).
 * Só roda por clique, produto a produto: não existe ação em massa.
 */

export function produtosDoSeed(): ProdutoDoSeed[] {
  return produtosDaAceleriq().map((d) => ({ id: d.produto.id, nome: d.produto.nome, slug: d.produto.slug }));
}

/** O grupo (por nome) em que o produto entra; sem regra, undefined. */
export const nomeDoGrupoDoProduto = (produtoId: string): string | undefined => GRUPO_DO_PRODUTO[produtoId];

export function mapaRascunhoDoProduto(produtoId: string): MapaDoLab | null {
  const detalhe = produtoDaAceleriq(produtoId);
  if (!detalhe) return null;
  const modelo = modeloPorId(modeloSugerido(detalhe));
  if (!modelo) return null;
  const oferta = ofertaDoProduto(detalhe);
  const nome = `Rascunho · ${detalhe.produto.nome}`.slice(0, 110);
  return {
    formato: "lab-canvas-v1",
    modelo: modelo.id,
    nome,
    dono: { tipo: "aceleriq", produtoId: detalhe.produto.id },
    oferta: oferta || { objetivo: null, produto: null, preco: null, entregas: [] },
    respostas: { origem: "seed ofertas-icps (rascunho)", slug_painel: detalhe.produto.slug },
    raiz: modelo.montar(oferta),
  };
}

/** Cria o projeto (rascunho) no Lab. Quem chama coloca no grupo e anota a semente. */
export async function montarRascunhoDoSeed(produtoId: string): Promise<{ projetoId: string; nome: string }> {
  const mapa = mapaRascunhoDoProduto(produtoId);
  if (!mapa) throw new Error("Esse produto não está no seed de ofertas.");
  const p = await criarProjeto({ nome: mapa.nome, client_id: null, contexto: "Rascunho montado a partir do seed de ofertas (produto da Aceleriq). Confira antes de usar.", canvas: canvasDoMapa(mapa) });
  return { projetoId: p.id, nome: mapa.nome };
}
