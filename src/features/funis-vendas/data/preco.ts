import type { Preco } from "../tipos";

const VAZIO = new Set(["", "—", "-", "–", "a definir", "n/a", "nao se aplica", "não se aplica"]);

/** Rótulo curto do status, só quando o mapa já tem um valor para mostrar. */
const STATUS_CURTO: Record<string, string> = {
  definido: "definido",
  praticado: "já cobrado",
  proposto: "proposta",
  referencia_freela: "referência",
  historico: "histórico",
  incluso: "incluso",
};

/**
 * Preço na tela.
 * "decisao_almir" vira exatamente "Decisão do Almir".
 * "pendente" vira exatamente "pendente".
 * Vazio ou não comprovado vira "sem dado".
 * Nenhum número é calculado ou completado aqui.
 */
export function rotuloDoPreco(preco: Preco | null | undefined): string {
  if (!preco) return "sem dado";
  const status = (preco.status || "").trim().toLowerCase();
  const valor = (preco.valor || "").trim();
  const baixo = valor.toLowerCase();
  if (status === "decisao_almir" || status === "decisao_do_almir" || /decis[aã]o do almir/.test(baixo)) {
    return "Decisão do Almir";
  }
  if (status === "pendente" || baixo === "pendente") return "pendente";
  if (!valor || VAZIO.has(baixo)) return "sem dado";
  return valor;
}

export function statusCurtoDoPreco(preco: Preco | null | undefined): string | null {
  const rotulo = rotuloDoPreco(preco);
  if (rotulo === "Decisão do Almir" || rotulo === "pendente" || rotulo === "sem dado") return null;
  const status = (preco?.status || "").trim().toLowerCase();
  return STATUS_CURTO[status] || null;
}

export function normalizarPreco(bruto: { valor?: unknown; status?: unknown; nota?: unknown } | null | undefined): Preco {
  return {
    valor: typeof bruto?.valor === "string" ? bruto.valor : bruto?.valor === null ? null : null,
    status: typeof bruto?.status === "string" ? bruto.status : "",
    nota: typeof bruto?.nota === "string" && bruto.nota.trim() ? bruto.nota.trim() : null,
  };
}
