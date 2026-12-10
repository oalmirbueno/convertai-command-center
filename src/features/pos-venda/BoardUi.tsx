import { CheckCircle2, ClipboardList, CreditCard, Link2, MessageCircle, ShieldAlert, UserCheck, Users } from "lucide-react";
import { timestamp } from "./sla";
import type { Card, ColumnId } from "./types";

export function greeting(now: number) {
  const hour = Number(new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "numeric", hourCycle: "h23" }).format(now));
  return hour < 12 ? "Bom dia" : hour < 18 ? "Boa tarde" : "Boa noite";
}

export function CompanyAvatar({ name }: { name: string }) {
  const words = name.trim().split(/\s+/);
  const initials = words.slice(0, 2).map((word) => Array.from(word)[0] || "").join("").toLocaleUpperCase("pt-BR");
  const hash = Array.from(name).reduce((value, char) => (value * 31 + char.charCodeAt(0)) >>> 0, 0);
  const tones = ["bg-success-soft text-success", "bg-muted text-foreground", "bg-success/10 text-success"];
  return <span aria-hidden="true" className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${tones[hash % tones.length]}`}>{initials}</span>;
}

export const columnUi = {
  1: { icon: CreditCard, tone: "pv-tone-ok", description: "Cobrança comercial paga sem cliente vinculado ao lead, ou sem lead disponível." },
  2: { icon: UserCheck, tone: "pv-tone-ok", description: "Lead ganho com cliente ativo e sem nenhum repasse registrado para esse lead." },
  3: { icon: Link2, tone: "pv-tone-neutral", description: "O envio do link de acesso ainda não é rastreado nesta fase." },
  4: { icon: Users, tone: "pv-tone-neutral", description: "Repasse de fechamento novo, aguardando criar o grupo." },
  5: { icon: MessageCircle, tone: "pv-tone-neutral", description: "A criação do grupo e as boas-vindas ainda não são rastreadas nesta fase." },
  6: { icon: ClipboardList, tone: "pv-tone-warning", description: "Cliente com perfil ativo e checklist pendente, sem prioridade nas etapas anteriores." },
  7: { icon: CheckCircle2, tone: "pv-tone-ok", description: "Perfil ou conta de produto ativo, sem etapa anterior ou risco identificado nas fontes disponíveis." },
  8: { icon: ShieldAlert, tone: "pv-tone-danger", description: "Inadimplência, SLA vermelho ou saída sem resposta há mais de 48h nas etapas 1–6." },
} as const;

export function EmptyLane({ column, filtered }: { column: ColumnId; filtered: boolean }) {
  const { icon: Icon, description } = columnUi[column];
  const phaseB = column === 3 || column === 5;
  return <div className="rounded-2xl border border-dashed border-border bg-card/50 px-4 py-8 text-center">
    <span className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-full bg-muted text-muted-foreground"><Icon aria-hidden="true" className="h-5 w-5" /></span>
    <h3 className="text-sm font-medium">{phaseB ? "Rastreada a partir da Fase B" : filtered ? "Nenhum card com estes filtros" : "Nenhum card nesta etapa"}</h3>
    <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{filtered && !phaseB ? "Ajuste a busca ou os filtros para ver os clientes desta etapa." : description}</p>
  </div>;
}

/** Presentation-only inventory; classification and source data remain unchanged. */
export function missingCardData(card: Card): string[] {
  return [
    card.products.includes("produto não registrado") && "Produto",
    card.plan === "plano não registrado" && "Plano",
    !Number.isFinite(timestamp(card.paidAt)) && "Pagamento",
    /^\d{4}-\d{2}-\d{2}$/.test(card.paidAt || "") && "Horário do pagamento",
    card.origin === "origem não registrada" && "Origem",
    card.column === 8 && !card.originColumn && "Etapa de origem",
    !Number.isFinite(timestamp(card.since)) && "Tempo",
    card.value === null && "Valor",
    card.valueType === "tipo não registrado" && "Tipo de valor",
    card.firstName === "Contato não registrado" && "Contato",
  ].filter((field): field is string => typeof field === "string");
}
