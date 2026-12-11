import { useLinksDoCliente } from "@/lib/linksDoCliente";
import { campoDaEtapa } from "./campos-de-link";
import { escolhasComAtivo } from "./ativos";
import { useFontesDeLinks } from "./fontes-de-links";
import { opcoesDoCampo, type OpcaoDeLink } from "./opcoes-de-link";
import type { AlvoDasFontes } from "./fontes";
import type { EtapaDoMapa } from "./tipos";

export interface ContextoDoLink {
  clienteId: string | null;
  alvo: AlvoDasFontes;
  ehAceleriq: boolean;
  projetoId?: string | null;
}

export function useOpcoesDeLink(e: EtapaDoMapa, contexto: ContextoDoLink, busca: string) {
  const campo = campoDaEtapa(e.tipo);
  const { links, redes, carregando } = useLinksDoCliente(contexto.clienteId);
  const { detectados, carregando: lendo } = useFontesDeLinks(contexto.clienteId, contexto.alvo, contexto.ehAceleriq, !!campo);
  const grupos = campo ? opcoesDoCampo(campo, links, redes, detectados, busca) : { daBase: [], detectadas: [], total: 0 };
  return { links, redes, carregando, lendo, grupos };
}

/** Só altera a etapa escolhida. Propagação de produto pertence ao painel da etapa. */
export function patchDoLink(e: EtapaDoMapa, op: Pick<OpcaoDeLink, "link" | "origem" | "escolha">): Partial<EtapaDoMapa> {
  const escolhas = escolhasComAtivo(e, op.escolha ?? null);
  delete escolhas.link_origem;
  delete escolhas.imagem_subida;
  if (!op.escolha) escolhas.link_origem = op.origem;
  return { url: op.link, escolhas };
}

export function removerLink(e: EtapaDoMapa): Partial<EtapaDoMapa> {
  const escolhas = escolhasComAtivo(e, null);
  delete escolhas.link_origem;
  delete escolhas.link_do_arquivo;
  delete escolhas.imagem_subida;
  return { url: "", imagem: null, escolhas };
}

/** Imagem subida no popover vale como a página do cartão: marca para o cartão não dizer "Sem página ligada". */
export function patchDaImagem(e: EtapaDoMapa, imagem: string): Partial<EtapaDoMapa> {
  return { imagem, escolhas: { ...(e.escolhas || {}), imagem_subida: "1" } };
}
