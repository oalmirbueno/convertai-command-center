import {
  ativoDaEtapa,
  escolhaValida,
  linkDaEscolha,
  type EscolhaDoAtivo,
  type LinksDoCliente,
  type RedeDoCliente,
} from "../../../supabase/functions/mcp-server/modulos/links-do-cliente";
import type { EtapaDoMapa, NivelDoMapa } from "./tipos";

/**
 * Leva C (t146u): o nó do Lab aponta para um ativo da base do cliente (produto, grupo, rede)
 * em vez de guardar o link digitado. A escolha mora em etapa.escolhas (ativo_tipo, ativo_id,
 * ativo_campo); o link vem sempre da base, então mudar na base muda no Lab.
 */

export function escolhaDaEtapa(e: Pick<EtapaDoMapa, "escolhas">): EscolhaDoAtivo | null {
  const s = e.escolhas || {};
  return escolhaValida({ tipo: s.ativo_tipo, id: s.ativo_id, campo: s.ativo_campo });
}

export function escolhasComAtivo(e: Pick<EtapaDoMapa, "escolhas">, a: EscolhaDoAtivo | null): Record<string, string> {
  const resto: Record<string, string> = {};
  Object.keys(e.escolhas || {}).forEach((k) => { if (k !== "ativo_tipo" && k !== "ativo_id" && k !== "ativo_campo") resto[k] = (e.escolhas as Record<string, string>)[k]; });
  if (!a) return resto;
  return { ...resto, ativo_tipo: a.tipo, ativo_id: a.id, ...(a.campo ? { ativo_campo: a.campo } : {}) };
}

/** A etapa com o link de hoje da base (só na tela; grava quando a pessoa mexe na etapa). */
export function etapaComLinkVivo(e: EtapaDoMapa, links: LinksDoCliente, redes: RedeDoCliente[]): EtapaDoMapa {
  const a = escolhaDaEtapa(e);
  if (!a) return e;
  const vivo = linkDaEscolha(a, links, redes);
  const igual = (a?: string | null, b?: string | null) => String(a || "").replace(/\/+$/, "") === String(b || "").replace(/\/+$/, "");
  if (!vivo || !vivo.link || igual(vivo.link, e.url)) return e;
  return { ...e, url: vivo.link };
}

export function nivelComLinksVivos(n: NivelDoMapa, links: LinksDoCliente, redes: RedeDoCliente[]): NivelDoMapa {
  let mudou = false;
  const etapas = n.etapas.map((e) => { const x = etapaComLinkVivo(e, links, redes); if (x !== e) mudou = true; return x; });
  return mudou ? { ...n, etapas } : n;
}

export { ativoDaEtapa, linkDaEscolha };
export type { EscolhaDoAtivo };
