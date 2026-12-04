import { supabase } from "@/integrations/supabase/client";
import { tabelaAusente } from "@/lib/anunciosHoje";
import { marcadorDaRodada } from "../../../supabase/functions/_shared/arquivo-da-reprovacao";

/**
 * Revisão do PR #174 (04/12/2026): leitura da baixa da entrega reprovada para a tela do Estúdio.
 *
 * A baixa mora em estudio_entrega_arquivos (RLS: equipe com acesso ao cliente lê; ninguém grava direto).
 * Aqui só se lê, em lotes, as linhas ativas dos trabalhos já carregados e se junta a da rodada atual como
 * `arquivo_da_entrega`. Nenhuma coluna do trabalho muda.
 *
 * Banco sem a migration (deploy incremental: frontend antes do banco): a tabela não existe, nenhuma baixa
 * pode existir, e os trabalhos seguem sem marcador. Qualquer outro erro sobe, como o da leitura dos trabalhos.
 */

const LOTE = 100;

export interface LinhaDaBaixa {
  trabalho_id: string;
  rodada: number;
  arquivado_em: string;
  arquivado_por: string | null;
  motivo: string | null;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function lerBaixasAtivas(ids: string[], db: any = supabase): Promise<LinhaDaBaixa[]> {
  const unicos = Array.from(new Set(ids.filter(Boolean)));
  const linhas: LinhaDaBaixa[] = [];
  for (let i = 0; i < unicos.length; i += LOTE) {
    const { data, error } = await db
      .from("estudio_entrega_arquivos")
      .select("trabalho_id, rodada, arquivado_em, arquivado_por, motivo")
      .in("trabalho_id", unicos.slice(i, i + LOTE))
      .is("desarquivado_em", null);
    if (error) {
      if (tabelaAusente(error)) return [];
      throw error;
    }
    linhas.push(...((data || []) as LinhaDaBaixa[]));
  }
  return linhas;
}

/**
 * Os mesmos trabalhos; o que tem baixa ativa na rodada atual ganha `arquivo_da_entrega`. Os outros voltam
 * como vieram (o mesmo objeto), para não mudar a forma dos dados de quem não tem baixa.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function comBaixasDoEstudio<T extends { id: string; entrega_rodada?: number | null }>(trabalhos: T[], db: any = supabase): Promise<T[]> {
  if (!trabalhos.length) return [];
  const linhas = await lerBaixasAtivas(trabalhos.map((t) => t.id), db);
  if (!linhas.length) return trabalhos;
  return trabalhos.map((t) => {
    const marcador = marcadorDaRodada(linhas, t);
    return marcador ? { ...t, arquivo_da_entrega: marcador } : t;
  });
}
