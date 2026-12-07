import seed from "@/features/funis-vendas/seed/ofertas-icps.json";
import { mapaDoSeed } from "@/features/funis-vendas/data/mapear";
import { rotuloDoPreco } from "@/features/funis-vendas/data/preco";
import type { DetalheDoFunil } from "@/features/funis-vendas/tipos";
import type { OfertaDoMapa } from "./tipos";

/**
 * Dono do produto = Aceleriq: o canvas se preenche com objetivo, produto, preço
 * e entregas do seed de ofertas v2 (comercial-aceleriq/ofertas-icps). O preço é
 * lido do arquivo como está: "Decisão do Almir", "pendente" e "sem dado"
 * aparecem exatamente assim. Nada é calculado ou completado.
 */

let cache: DetalheDoFunil[] | null = null;

export function produtosDaAceleriq(): DetalheDoFunil[] {
  if (!cache) cache = mapaDoSeed(seed).detalhes;
  return cache;
}

export function produtoDaAceleriq(id: string | null | undefined): DetalheDoFunil | null {
  if (!id) return null;
  return produtosDaAceleriq().find((p) => p.produto.id === id || p.produto.slug === id) || null;
}

/** A oferta principal do produto vira o objetivo, o produto, o preço e as entregas do mapa. */
export function ofertaDoProduto(detalhe: DetalheDoFunil | null, indiceDaOferta = 0): OfertaDoMapa | null {
  if (!detalhe) return null;
  const oferta = detalhe.ofertas[indiceDaOferta] || detalhe.ofertas[0] || null;
  const objetivo = detalhe.metricaPrimaria || detalhe.produto.resumo || null;
  return {
    objetivo: objetivo || null,
    produto: oferta ? oferta.nome : detalhe.produto.nome,
    preco: oferta ? rotuloDoPreco(oferta.preco) : "sem dado",
    entregas: oferta ? oferta.inclui.slice(0, 8) : [],
  };
}

/** Sugestão de modelo pelo jeito que o produto é vendido (só sugestão; a pessoa escolhe). */
export function modeloSugerido(detalhe: DetalheDoFunil | null): string {
  if (!detalhe) return "tripwire";
  const c = detalhe.funil.canal;
  if (c === "whatsapp" || c === "direct") return "receptivo";
  if (c === "resposta_direta") return "high-ticket";
  if (c === "landing_page") return "low-ticket";
  return "tripwire";
}
