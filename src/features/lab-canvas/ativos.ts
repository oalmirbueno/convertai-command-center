import {
  ativoDaEtapa,
  escolhaValida,
  linkDaEscolha,
  type EscolhaDoAtivo,
  type LinksDoCliente,
  type RedeDoCliente,
} from "../../../supabase/functions/mcp-server/modulos/links-do-cliente";
import type { EtapaDoMapa, NivelDoMapa } from "./tipos";
import { RECEBEM_CHECKOUT_DO_PRODUTO, RECEBEM_PAGINA_DO_PRODUTO } from "./campos-de-link";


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

// ------------------------------------------------------------------ leva D: lógicas automáticas


export interface ProdutoParaPreencher { id?: string; landing: string | null; checkout: string | null }

/** O produto da base que o nó aponta (página ou checkout). */
export function produtoDaEtapa(e: Pick<EtapaDoMapa, "escolhas">): string | null {
  const a = escolhaDaEtapa(e);
  return a && a.tipo === "produto" ? a.id : null;
}

/** O produto mais usado no nível: nó novo herda ele. */
export function produtoDoMapa(n: NivelDoMapa): string | null {
  const conta: Record<string, number> = {};
  for (const e of n.etapas) { const p = produtoDaEtapa(e); if (p) conta[p] = (conta[p] || 0) + 1; }
  const top = Object.keys(conta).sort((a, b) => conta[b] - conta[a])[0];
  return top || null;
}

/** Preenche página ou checkout do nó com o produto, só se o nó ainda não tem link nem escolha. */
export function preencherComProduto(e: EtapaDoMapa, p: ProdutoParaPreencher): EtapaDoMapa {
  if ((e.url && e.url.trim()) || escolhaDaEtapa(e)) return e;
  const pagina = (RECEBEM_PAGINA_DO_PRODUTO as string[]).indexOf(e.tipo) >= 0;
  const checkout = (RECEBEM_CHECKOUT_DO_PRODUTO as string[]).indexOf(e.tipo) >= 0;
  const link = pagina ? p.landing : checkout ? p.checkout : null;
  if (!link) return e;
  const escolhas = p.id ? escolhasComAtivo(e, { tipo: "produto", id: p.id, campo: checkout ? "checkout" : "landing" }) : e.escolhas;
  return { ...e, url: link, ...(escolhas ? { escolhas } : {}) };
}

/** Escolheu o produto num nó: os nós ligados (até 2 setas, nos dois sentidos) que estão vazios recebem página e checkout. */
export function propagarProduto(n: NivelDoMapa, origemId: string, p: ProdutoParaPreencher): NivelDoMapa {
  const perto = new Set<string>([origemId]);
  let borda = [origemId];
  for (let passo = 0; passo < 2; passo++) {
    const prox: string[] = [];
    for (const s of n.setas) {
      if (borda.indexOf(s.de) >= 0 && !perto.has(s.para)) { perto.add(s.para); prox.push(s.para); }
      if (borda.indexOf(s.para) >= 0 && !perto.has(s.de)) { perto.add(s.de); prox.push(s.de); }
    }
    borda = prox;
  }
  let mudou = false;
  const etapas = n.etapas.map((e) => {
    if (e.id === origemId || !perto.has(e.id)) return e;
    const x = preencherComProduto(e, p);
    if (x !== e) mudou = true;
    return x;
  });
  return mudou ? { ...n, etapas } : n;
}
