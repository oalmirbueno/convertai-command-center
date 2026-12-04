/**
 * Baixa administrativa da entrega reprovada do Estúdio (revisão do PR #174, 04/12/2026).
 *
 * Regras puras de leitura, sem Deno e sem banco, usadas pela estudio-arte (reprovado_arquivar), pelo MCP
 * (aceleriq_estudio_trabalhos) e pela tela. A ação de baixa mora em estudio-arte/modulos/baixa-da-entrega.ts.
 *
 * - O marcador novo mora em `estudio_entrega_arquivos`, um por trabalho e rodada de entrega. A
 *   gravação é a função SQL `estudio_arquivar_entrega_reprovada`: trava a linha do trabalho, confere
 *   cliente, tipo 'social', origem 'mesa', entrega 'reprovado' e a rodada, e escreve só na tabela nova.
 *   Nenhuma coluna de estudio_trabalhos muda (nem `direcao`, nem `atualizado_em`), então a Agenda e os
 *   avisos de peças que compartilham pauta ou post não mudam de referência.
 * - A baixa vale só na rodada em que foi dada e enquanto a entrega segue reprovada: reabrir (sobe a
 *   rodada), reentregar ou aprovar devolvem o trabalho às listas sem precisar desfazer.
 * - O marcador legado da arte rápida (`direcao.arte_rapida.arquivada_em`, do rapida_arquivar)
 *   continua reconhecido na leitura, em qualquer situação, mas nunca é gravado por esta ação.
 * - Idempotente (repetir devolve `ja_estava`) e reversível (`desfazer` grava desarquivado_em).
 */

/** O marcador ativo, como a tela e o servidor o carregam junto do trabalho. */
export interface MarcadorDaBaixa {
  rodada: number;
  arquivado_em: string;
  arquivado_por?: string | null;
  motivo?: string | null;
}

/** O que a leitura precisa do trabalho. */
export interface TrabalhoComBaixa {
  entrega_status?: string | null;
  entrega_rodada?: number | null;
  direcao?: unknown;
  /** Marcador ativo lido de estudio_entrega_arquivos (null/ausente: sem baixa). */
  arquivo_da_entrega?: MarcadorDaBaixa | null;
  /** Atalho do marcador legado, quando a leitura não traz a direção inteira (MCP, caixa). */
  arte_rapida_arquivada_em?: string | null;
}

export type OrigemDoArquivo = "baixa" | "arte_rapida";

export interface EstadoDoArquivo {
  arquivado: boolean;
  arquivado_em: string | null;
  origem: OrigemDoArquivo | null;
  /** Há marcador novo, mas de outra rodada ou de entrega que já não está reprovada (não vale). */
  marcador_antigo: boolean;
}

const obj = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

export const rodadaDe = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1;
};

/** O marcador legado da arte rápida (data), lido da direção ou do atalho. */
export function arteRapidaArquivadaEm(t: Pick<TrabalhoComBaixa, "direcao" | "arte_rapida_arquivada_em">): string | null {
  if (typeof t.arte_rapida_arquivada_em === "string" && t.arte_rapida_arquivada_em) return t.arte_rapida_arquivada_em;
  const legado = obj(obj(t.direcao)?.arte_rapida)?.arquivada_em;
  return typeof legado === "string" && legado ? legado : null;
}

/** A baixa nova vale: entrega reprovada e o marcador é da rodada atual. */
export function baixaValida(t: Pick<TrabalhoComBaixa, "entrega_status" | "entrega_rodada" | "arquivo_da_entrega">): boolean {
  const m = obj(t.arquivo_da_entrega);
  if (!m || typeof m.arquivado_em !== "string" || !m.arquivado_em) return false;
  return t.entrega_status === "reprovado" && rodadaDe(m.rodada) === rodadaDe(t.entrega_rodada);
}

/** Leitura única do estado arquivado (tela, MCP e servidor). */
export function estadoDoArquivo(t: TrabalhoComBaixa): EstadoDoArquivo {
  const legado = arteRapidaArquivadaEm(t);
  if (legado) return { arquivado: true, arquivado_em: legado, origem: "arte_rapida", marcador_antigo: false };
  const m = obj(t.arquivo_da_entrega);
  if (!m) return { arquivado: false, arquivado_em: null, origem: null, marcador_antigo: false };
  return baixaValida(t)
    ? { arquivado: true, arquivado_em: String(m.arquivado_em), origem: "baixa", marcador_antigo: false }
    : { arquivado: false, arquivado_em: null, origem: null, marcador_antigo: true };
}

export const trabalhoArquivado = (t: TrabalhoComBaixa): boolean => estadoDoArquivo(t).arquivado;

/**
 * Escolhe, entre as linhas ativas de estudio_entrega_arquivos de um trabalho, a da rodada atual.
 * Linha de outra rodada não vale e não é carregada (reabrir não reaplica a baixa).
 */
export function marcadorDaRodada(
  linhas: ReadonlyArray<{ trabalho_id: string; rodada: number; arquivado_em: string; arquivado_por?: string | null; motivo?: string | null }>,
  trabalho: { id: string; entrega_rodada?: number | null },
): MarcadorDaBaixa | null {
  const rodada = rodadaDe(trabalho.entrega_rodada);
  const l = linhas.find((x) => x.trabalho_id === trabalho.id && rodadaDe(x.rodada) === rodada);
  return l ? { rodada, arquivado_em: l.arquivado_em, arquivado_por: l.arquivado_por ?? null, motivo: l.motivo ?? null } : null;
}
