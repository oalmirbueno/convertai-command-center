import { supabase } from "@/integrations/supabase/client";
import {
  lerOportunidade,
  oportunidadesPorSemana,
  type OportunidadeDoHype,
} from "../../../supabase/functions/mcp-server/modulos/hype-oportunidades-regras";

/**
 * Oportunidades registradas no Hype do Mês (02/12/2026, pedido do Radar pelo MCP:
 * aceleriq_mesa_hype_registrar_oportunidade). Moram na tabela mesa_hype_oportunidades, à parte da leitura
 * gerada (mesa_hypes), que o "Buscar o que está em alta agora" sobrescreve. A tela só LÊ (RLS da equipe):
 * registrar é pelo MCP. As regras (semana na segunda-feira, validade, destinos) são as de
 * supabase/functions/mcp-server/modulos/hype-oportunidades-regras.ts, as mesmas do servidor.
 */

export const chaveDasOportunidades = (clientId: string) => ["mesa", "hype-oportunidades", clientId] as const;

/** Quantas linhas a tela lê (as mais recentes): a aba mostra a semana atual, as próximas e a da leitura na tela. */
const TETO_DA_TELA = 60;

/** Tabela ainda não criada (migração pendente) ou sem permissão: a aba segue como era, sem oportunidades. */
function semTabelaOuPermissao(erro: { code?: string; message?: string } | null): boolean {
  if (!erro) return false;
  const codigo = String(erro.code || "");
  if (codigo === "42P01" || codigo === "PGRST205" || codigo === "42501") return true;
  return /does not exist|Could not find the table|schema cache|permission denied/i.test(String(erro.message || ""));
}

export async function lerOportunidadesDoHype(clientId: string): Promise<OportunidadeDoHype[]> {
  const { data, error } = await (supabase as any)
    .from("mesa_hype_oportunidades")
    .select("id, client_id, semana, titulo, tipo, nota, fonte, data_fonte, validade, destino, gancho, criado_em")
    .eq("client_id", clientId)
    .order("semana", { ascending: false })
    .order("criado_em", { ascending: false })
    .limit(TETO_DA_TELA);
  if (error) {
    if (semTabelaOuPermissao(error)) return [];
    throw error;
  }
  return ((data || []) as unknown[]).map(lerOportunidade).filter((o): o is OportunidadeDoHype => o !== null);
}

/**
 * As que aparecem na visão "Da semana": as da semana atual em diante e as da semana da leitura gerada que
 * está na tela (quando ela é de uma semana anterior). Semana sem leitura gerada também aparece: basta ter
 * oportunidade. Uma resposta atrasada de outro cliente nunca entra. A ordem: semana mais próxima primeiro e,
 * dentro dela, a que ainda vale antes da vencida, depois a nota.
 */
export function oportunidadesDaVisao(
  lista: OportunidadeDoHype[] | null | undefined,
  clientId: string,
  semanaAtual: string,
  semanaDaLeitura: string | null,
  hoje: string,
): OportunidadeDoHype[] {
  const daVisao = (lista || []).filter((o) => o.client_id === clientId && (o.semana >= semanaAtual || o.semana === semanaDaLeitura));
  const porSemana = oportunidadesPorSemana(daVisao, hoje);
  const semanas = Array.from(porSemana.keys()).sort();
  // A semana atual primeiro, depois as próximas; a semana antiga da leitura (se houver) por último.
  const ordem = semanas.filter((s) => s >= semanaAtual).concat(semanas.filter((s) => s < semanaAtual));
  return ordem.reduce((saida, s) => saida.concat(porSemana.get(s) || []), [] as OportunidadeDoHype[]);
}
