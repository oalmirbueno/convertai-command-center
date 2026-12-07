import bruto from "../seed/ofertas-icps.json";
import type { ConsultaDeKpiDeAnuncio, DetalheDoFunil, KpiDeVenda, LeitorDeAnuncios, MapaDaTela, RepositorioDeFunisDeVenda } from "../tipos";
import { lerKpisDeAnuncio as lerSerieDeAnuncio } from "./kpis";
import { mapaDoSeed } from "./mapear";

const carregado = mapaDoSeed(bruto);

function porSlug(slug: string): DetalheDoFunil | null {
  return carregado.detalhes.find((item) => item.produto.slug === slug) || null;
}

function porFunil(funilId: string): DetalheDoFunil | null {
  return carregado.detalhes.find((item) => item.funil.id === funilId) || null;
}

/**
 * Repositório local da Fase A. Lê o JSON versionado.
 * Não abre o banco, não chama n8n e não chama o Hermes.
 */
export function criarRepositorioLocal(): RepositorioDeFunisDeVenda {
  return {
    lerMapa(): MapaDaTela {
      return carregado.mapa;
    },
    lerFunil(slug: string): DetalheDoFunil | null {
      return porSlug(slug);
    },
    lerKpis(funilId: string): KpiDeVenda[] {
      return porFunil(funilId)?.kpis || [];
    },
    lerKpisDeAnuncio(consulta: ConsultaDeKpiDeAnuncio, leitor?: LeitorDeAnuncios): Promise<KpiDeVenda[]> {
      const detalhe = porFunil(consulta.funilId);
      return lerSerieDeAnuncio(consulta, detalhe?.produto.id || consulta.produtoSlug, leitor);
    },
  };
}

export const repositorioLocalDeFunis = criarRepositorioLocal();

/** Mesmo endereço que o Laboratório já usa para abrir um projeto. */
export function enderecoNoLaboratorio(projetoId: string): string {
  return `/laboratorio?aba=projetos&projeto=${encodeURIComponent(projetoId)}`;
}
