import { supabase } from "@/integrations/supabase/client";
import type { OrigemDoTitulo } from "@/lib/financeiro/ciclosDoCliente";

/**
 * Perdão de saldo (14/12/2026). Quem decide é o servidor (`financeiro_perdoar_titulo`): admin autenticado,
 * confirmação explícita do título e do saldo, trava contra corrida e duplicação, autor e data auditáveis.
 * Perdoar não marca como pago, não mexe no caixa e não avisa o cliente. Aqui só o pedido e as mensagens.
 */

export const PALAVRA_DE_CONFIRMACAO = "PERDOAR";

export interface PedidoDePerdao {
  origem: OrigemDoTitulo;
  tituloId: string;
  /** O saldo que o admin viu e confirmou; o servidor recusa se mudou. */
  saldoConfirmado: number;
  /** O admin digitou a palavra de confirmação. */
  confirmacao: string;
  motivo?: string;
  /** Mesma chave = mesmo pedido (clique duplo, rede repetindo). */
  chave: string;
}

export interface PerdaoRegistrado {
  id: string;
  repetido: boolean;
  saldoPerdoado: number;
}

export interface PerdaoDoHistorico {
  id: string;
  client_id: string;
  origem: OrigemDoTitulo;
  titulo_id: string;
  descricao: string | null;
  competencia: string | null;
  vencimento: string | null;
  valor_do_titulo: number;
  recebido_antes: number;
  saldo_perdoado: number;
  motivo: string | null;
  perdoado_por: string;
  perdoado_em: string;
  desfeito_em: string | null;
}

const MENSAGENS: Array<[string, string]> = [
  ["PERDAO_EXIGE_LOGIN", "Entre de novo para perdoar."],
  ["PERDAO_SO_ADMIN", "Só o admin pode perdoar saldo."],
  ["CONFIRMACAO_OBRIGATORIA", `Digite ${PALAVRA_DE_CONFIRMACAO} para confirmar.`],
  ["SALDO_CONFIRMADO_OBRIGATORIO", "Confirme o saldo que será perdoado."],
  ["SALDO_MUDOU", "O saldo deste título mudou. Atualize a tela e confira antes de perdoar."],
  ["TITULO_JA_PERDOADO", "Este título já foi perdoado."],
  ["TITULO_SEM_SALDO", "Este título não tem saldo em aberto."],
  ["TITULO_FORA_DO_PERDAO", "Recarga de anúncio e parcela do Freela não entram no perdão."],
  ["TITULO_NAO_ENCONTRADO", "Título não encontrado. Atualize a tela."],
  ["CHAVE_JA_USADA_EM_OUTRO_TITULO", "Pedido repetido em outro título. Feche e abra o perdão de novo."],
  ["MOTIVO_LONGO", "O motivo passa de 500 caracteres."],
];

/** Texto para a tela a partir do erro do servidor (nada técnico nem interno). */
export function mensagemDoPerdao(erro: unknown): string {
  const e = erro as { message?: string; code?: string } | null;
  const texto = String(e?.message || erro || "");
  if (e?.code === "PGRST202" || (/financeiro_perdoar_titulo/.test(texto) && /(not find|does not exist|schema cache)/i.test(texto))) {
    return "O perdão fica disponível depois que a atualização do banco for aplicada.";
  }
  for (const [codigo, msg] of MENSAGENS) if (texto.indexOf(codigo) >= 0) return msg;
  return "Não foi possível perdoar agora. Nada foi alterado; tente de novo.";
}

/** Chave de idempotência de um pedido (estável enquanto o diálogo estiver aberto). */
export function novaChaveDePerdao(tituloId: string): string {
  const aleatorio =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  return `perdao:${tituloId.slice(0, 8)}:${aleatorio}`.slice(0, 120);
}

/** O pedido só sai com a palavra exata e um saldo positivo. */
export function pedidoValido(p: PedidoDePerdao): string | null {
  if (p.confirmacao.trim() !== PALAVRA_DE_CONFIRMACAO) return `Digite ${PALAVRA_DE_CONFIRMACAO} para confirmar.`;
  if (!(p.saldoConfirmado > 0)) return "Este título não tem saldo em aberto.";
  if ((p.motivo || "").length > 500) return "O motivo passa de 500 caracteres.";
  return null;
}

export async function perdoarTitulo(p: PedidoDePerdao): Promise<PerdaoRegistrado> {
  const invalido = pedidoValido(p);
  if (invalido) throw new Error(invalido);
  const { data, error } = await (supabase as unknown as {
    rpc: (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message?: string; code?: string } | null }>;
  }).rpc("financeiro_perdoar_titulo", {
    _origem: p.origem,
    _titulo_id: p.tituloId,
    _saldo_confirmado: Math.round(p.saldoConfirmado * 100) / 100,
    _confirmacao: p.confirmacao.trim(),
    _motivo: (p.motivo || "").trim() || null,
    _chave: p.chave,
  });
  if (error) throw new Error(mensagemDoPerdao(error));
  const r = (data || {}) as { id?: string; repetido?: boolean; saldo_perdoado?: number | string };
  if (!r.id) throw new Error("Não foi possível confirmar o perdão. Atualize a tela antes de tentar de novo.");
  return { id: r.id, repetido: !!r.repetido, saldoPerdoado: Number(r.saldo_perdoado) || 0 };
}

/** Perdões do cliente (só admin lê; antes da migração devolve lista vazia). */
export async function lerPerdoesDoCliente(clientId: string): Promise<PerdaoDoHistorico[]> {
  const { data, error } = await (supabase as unknown as {
    from: (t: string) => {
      select: (c: string) => {
        eq: (k: string, v: string) => { order: (k: string, o: { ascending: boolean }) => Promise<{ data: unknown; error: unknown }> };
      };
    };
  })
    .from("financeiro_perdoes")
    .select("id, client_id, origem, titulo_id, descricao, competencia, vencimento, valor_do_titulo, recebido_antes, saldo_perdoado, motivo, perdoado_por, perdoado_em, desfeito_em")
    .eq("client_id", clientId)
    .order("perdoado_em", { ascending: false });
  if (error) return [];
  return (data || []) as PerdaoDoHistorico[];
}
