import type { EtapaDoMapa } from "./tipos";

export interface Capa {
  projeto: string;
  etapa: string;
  arquivo: string;
  imagem: string;
  origem: string;
}

function capaValida(valor: unknown): valor is Capa {
  if (!valor || typeof valor !== "object") return false;
  const c = valor as Record<string, unknown>;
  return ["projeto", "etapa", "arquivo", "imagem", "origem"].every(k => typeof c[k] === "string");
}

/** Índice opcional da prévia. Em produção o fallback HTML do SPA não é um índice. */
export async function lerCapasLocais(): Promise<Capa[]> {
  try {
    const resposta = await fetch("/lab-capas-previa/indice.json", { mode: "same-origin" });
    if (!resposta.ok || !/^application\/(?:[\w.-]+\+)?json(?:\s*;|$)/i.test(resposta.headers.get("content-type") || "")) return [];
    const dados: unknown = await resposta.json();
    if (!dados || typeof dados !== "object" || !("capas" in dados) || !Array.isArray(dados.capas) || !dados.capas.every(capaValida)) return [];
    return dados.capas;
  } catch {
    return [];
  }
}

/** Só leitura: exige a identidade exata do arquivo, etapa e projeto abertos. */
export function capaLocalDa(e: EtapaDoMapa, projetoId: string, capas: Capa[]): string | undefined {
  return capas.find(c => c.projeto === projetoId && c.etapa === e.id && c.arquivo === e.escolhas?.arquivo && c.imagem.startsWith("/lab-capas-previa/"))?.imagem;
}
