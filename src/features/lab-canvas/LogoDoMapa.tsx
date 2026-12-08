import logoAceleriq from "@/assets/logo-aceleriq-256.png";
import logoAtrai from "@/assets/produtos/atrai.svg";
import logoClinica from "@/assets/produtos/aceleriq-clinica.svg";
import logoJaLimpo from "@/assets/produtos/ja-limpo.png";
import { produtoDaAceleriq } from "./dono";
import type { DonoDoMapa } from "./tipos";

/**
 * Leva E (INF-26, 08/12): a logo no cartão do mapa. Ordem: logo própria do produto (as que existem no painel e no
 * repositório do produto) → logo da empresa (Aceleriq, para os produtos da casa; a logo do cliente, quando o mapa é de
 * cliente e o painel tem) → monograma no padrão Aceleriq. Lista dos produtos sem logo própria: docs/laboratorio/GRUPOS.md.
 */
export const LOGOS_DOS_PRODUTOS: Record<string, string> = {
  atrai: logoAtrai,
  "aceleriq-clinica": logoClinica,
  /** 08/12 18h02: Almir aprovou usar a logo do Já Limpo (símbolo aprovado, do storage privado mcp-files). */
  "ja-limpo": logoJaLimpo,
};
/** Fora da Aceleriq (loja à parte): sem a logo da casa, vai o monograma. */
const FORA_DA_CASA = new Set(["gatum"]);

export function monograma(nome: string): string {
  const limpo = (nome || "").replace(/^(Rascunho|Modelo)\s*·\s*/i, "").replace(/\(.*?\)/g, " ").trim();
  const palavras = limpo.split(/\s+/).filter((p) => /[A-Za-zÀ-ú0-9]/.test(p) && !/^(de|da|do|e|com|para)$/i.test(p));
  return ((palavras[0]?.[0] || "?") + (palavras[1]?.[0] || "")).toUpperCase();
}

export interface LogoResolvida { tipo: "produto" | "empresa" | "monograma"; src?: string; texto: string; rotulo: string }

export function logoDoMapa(dono: DonoDoMapa | null | undefined, nome: string, logoDoCliente?: string | null): LogoResolvida {
  if (dono && dono.tipo === "aceleriq" && dono.produtoId) {
    const p = produtoDaAceleriq(dono.produtoId);
    const rotulo = p?.produto.nome || nome;
    if (LOGOS_DOS_PRODUTOS[dono.produtoId]) return { tipo: "produto", src: LOGOS_DOS_PRODUTOS[dono.produtoId], texto: monograma(rotulo), rotulo };
    if (FORA_DA_CASA.has(dono.produtoId)) return { tipo: "monograma", texto: monograma(rotulo), rotulo };
    return { tipo: "empresa", src: logoAceleriq, texto: monograma(rotulo), rotulo: `Aceleriq · ${rotulo}` };
  }
  if (dono && dono.tipo === "cliente") return logoDoCliente ? { tipo: "empresa", src: logoDoCliente, texto: monograma(dono.nome), rotulo: dono.nome } : { tipo: "monograma", texto: monograma(dono.nome), rotulo: dono.nome };
  return { tipo: "monograma", texto: monograma(nome), rotulo: nome };
}

export function LogoDoMapa({ logo, tamanho = 36 }: { logo: LogoResolvida; tamanho?: number }) {
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center overflow-hidden rounded-[10px] border border-[#E4E7EA] bg-white"
      style={{ width: tamanho, height: tamanho }}
      title={logo.rotulo}
      data-logo-do-mapa={logo.tipo}
    >
      {logo.src ? (
        <img src={logo.src} alt={logo.rotulo} className="h-full w-full object-contain p-1" loading="lazy" />
      ) : (
        <span className="flex h-full w-full items-center justify-center bg-[#111] text-[12px] font-bold tracking-wide text-[#00D52B]" aria-label={logo.rotulo}>{logo.texto}</span>
      )}
    </span>
  );
}
