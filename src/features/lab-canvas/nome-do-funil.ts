import { produtoDaAceleriq } from "./dono";
import type { DonoDoMapa, NivelDoMapa } from "./tipos";

/**
 * Nome e contagem do cartão do funil (INF-27, 08/12/2026). Só EXIBIÇÃO: o nome salvo em lab_projetos
 * não muda (renomear no banco pede o OK do Almir).
 * - "Rascunho · Tráfego pago (Pulso, Ritmo e Potência)" → "Tráfego pago": sem o prefixo e sem o
 *   parêntese do fim, pelo nome do produto do seed quando ele bate com o do projeto.
 * - Nós do canvas novo: todas as etapas do mapa (com as dos canvas internos), "1 nó" / "N nós".
 */

const PREFIXO = /^\s*rascunho\s*[·•\-–—:]\s*/i;
const semParentese = (t: string) => t.replace(/\s*\([^()]*\)\s*$/, "").trim() || t.trim();

export function nomeCurtoDoFunil(nome: string, dono?: DonoDoMapa | null): string {
  const n = (nome || "").trim();
  if (!PREFIXO.test(n)) return n;
  const resto = n.replace(PREFIXO, "").trim();
  if (!resto) return n;
  const det = dono && dono.tipo === "aceleriq" ? produtoDaAceleriq(dono.produtoId) : null;
  if (det && det.produto.nome.trim() === resto) return semParentese(det.produto.nome);
  return semParentese(resto);
}

export function contarNosDoMapa(raiz: NivelDoMapa | null | undefined): number {
  if (!raiz) return 0;
  let total = raiz.etapas.length;
  for (const f of Object.values(raiz.filhos || {})) total += contarNosDoMapa(f);
  return total;
}

export const rotuloDeNos = (n: number) => `${n} ${n === 1 ? "nó" : "nós"}`;
