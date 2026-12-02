/**
 * Cor de fundo da capa de um post da simulação (02/12/2026, aceleriq_simulacao_grade).
 *
 * Pedido: "mostre a cor de fundo quando comprovada por metadado ou algoritmo de
 * imagem local existente; se não houver fonte confiável, devolva null e explique;
 * não invente nem use IA paga".
 *
 * A fonte é uma só e é medida: os pixels da própria capa, lidos pelo algoritmo
 * que o painel já usa no recorte limpo (fundoPelaBorda, _shared/recorte-limpo.ts):
 * amostra o perímetro da imagem, tira a mediana e só chama de sólido quando pelo
 * menos 80% da borda está dentro da tolerância dessa cor. Foto, cena ou degradê
 * dão "misto" e a cor volta null com o motivo.
 *
 * O que NÃO entra, de propósito: a cor que a direção de arte pediu
 * (direcao.cards[].layout.cor_fundo). Ela é intenção: o gerador pode ter posto
 * foto por cima ou trocado o tom, então não comprova a cor da imagem pronta.
 *
 * Puro: recebe pixels, devolve a leitura. Quem baixa e abre a imagem é a função.
 * Sem regex moderna. Sem travessão.
 */

import { rgbParaHex } from "../../_shared/cores-da-marca.ts";
import { fundoPelaBorda, type PixelsRGBA } from "../../_shared/recorte-limpo.ts";

export type FonteDaCorDeFundo = "pixels_da_capa";

export type MotivoSemCorDeFundo =
  | "fundo_nao_solido"
  | "capa_transparente"
  | "capa_nao_lida"
  | "limite_de_leitura"
  | "nao_medida";

export type CorDeFundoDaCapa = {
  /** "#RRGGBB" medido na capa, ou null. */
  cor_de_fundo: string | null;
  cor_de_fundo_fonte: FonteDaCorDeFundo | null;
  /** Por que veio null (null quando há cor). */
  cor_de_fundo_motivo: MotivoSemCorDeFundo | null;
};

/** A frase de cada motivo, para quem lê não precisar adivinhar. */
export const EXPLICACAO_SEM_COR_DE_FUNDO: Record<MotivoSemCorDeFundo, string> = {
  fundo_nao_solido: "A borda da capa não tem uma cor só (foto, cena ou degradê): não há cor de fundo a afirmar.",
  capa_transparente: "A capa tem borda transparente: não há cor de fundo na imagem.",
  capa_nao_lida: "A capa não pôde ser aberta agora (arquivo ausente, formato não suportado ou leitura falhou).",
  limite_de_leitura: "A capa não foi aberta para caber no limite de processamento desta chamada (sem cópia leve e original grande).",
  nao_medida: "A medição da cor não foi pedida nesta chamada.",
};

export const EXPLICACAO_DA_COR_DE_FUNDO =
  "cor_de_fundo é medida nos pixels da capa (cor da borda, sólida em pelo menos 80% do perímetro), sem IA. Quando não dá para afirmar, vem null com cor_de_fundo_motivo. A cor pedida na direção de arte não é usada: é intenção, não prova.";

export const semCorDeFundo = (motivo: MotivoSemCorDeFundo): CorDeFundoDaCapa => ({
  cor_de_fundo: null,
  cor_de_fundo_fonte: null,
  cor_de_fundo_motivo: motivo,
});

/** Menor lado aceito: abaixo disso a borda não diz nada. */
const LADO_MINIMO = 16;

/** A cor de fundo da capa pelos pixels dela (RGBA, 4 bytes por pixel). Nunca lança. */
export function corDeFundoDosPixels(img: PixelsRGBA | null | undefined): CorDeFundoDaCapa {
  if (!img || !img.data || img.largura < LADO_MINIMO || img.altura < LADO_MINIMO) return semCorDeFundo("capa_nao_lida");
  if (img.data.length < img.largura * img.altura * 4) return semCorDeFundo("capa_nao_lida");
  let fundo: ReturnType<typeof fundoPelaBorda>;
  try {
    fundo = fundoPelaBorda(img);
  } catch {
    return semCorDeFundo("capa_nao_lida");
  }
  if (fundo.tipo === "transparente") return semCorDeFundo("capa_transparente");
  if (fundo.tipo !== "solido" || !fundo.cor) return semCorDeFundo("fundo_nao_solido");
  return {
    cor_de_fundo: rgbParaHex({ r: fundo.cor[0], g: fundo.cor[1], b: fundo.cor[2] }),
    cor_de_fundo_fonte: "pixels_da_capa",
    cor_de_fundo_motivo: null,
  };
}

/**
 * Orçamento de pixels abertos por chamada. Abrir imagem é o que custa CPU na
 * função (limite de 2 s; medido em 26/09: JPEG de 6 MP perto de 0,5 s). A cópia
 * leve do painel (lado maior 640) tem até 0,41 MP: doze delas ficam abaixo de
 * 5 MP. Original sem cópia leve só entra enquanto couber no que sobra.
 */
export const ORCAMENTO_DE_PIXELS_DA_COR = 5_000_000;

/** Decide, só pelo cabeçalho, se a imagem cabe no que resta do orçamento. */
export function cabeNoOrcamentoDaCor(dim: { largura: number; altura: number } | null, restante: number): boolean {
  if (!dim || !(dim.largura > 0) || !(dim.altura > 0)) return false;
  return dim.largura * dim.altura <= restante;
}
