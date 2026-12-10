import { localDay, slaTone, timestamp } from "./sla";
import type { Account, Billing, Card, Charge, ColumnId, Handoff, Lead, Profile, Risk, Snapshot } from "./types";

export const COLUMNS: { id: ColumnId; title: string; action: string }[] = [
  { id: 1, title: "Pago, aguardando cadastro", action: "Conferir cadastro" },
  { id: 2, title: "Cadastrado e acesso liberado", action: "Conferir envio do acesso" },
  { id: 3, title: "Link enviado", action: "Conferir aviso ao Almir" },
  { id: 4, title: "Aguardando grupo (Almir)", action: "Criar grupo" },
  { id: 5, title: "Grupo criado e boas-vindas", action: "Dar boas-vindas" },
  { id: 6, title: "Onboarding em andamento", action: "Conferir itens pendentes" },
  { id: 7, title: "Ativo", action: "Acompanhar cliente" },
  { id: 8, title: "Em risco", action: "Revisar pendência" },
];

export const money = (value: number) => value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const number = (value: number | null | undefined) => Number.isFinite(Number(value)) ? Number(value) : 0;
/** Defesa extra para contatos digitados em campos de empresa/nome/plano. */
export function safeLabel(value: string | null | undefined): string {
  return (value || "").replace(/\S+@\S+/g, "[contato oculto]")
    .replace(/(?:https?:\/\/|www\.)\S+/gi, "[link oculto]")
    .replace(/\+?\d[\d\s().-]{6,}\d/g, "[contato oculto]").trim();
}
export const firstName = (value: string | null | undefined) => safeLabel(value).split(/\s+/)[0] || "Contato não registrado";
const sorted = <T,>(rows: T[], date: (row: T) => string | null, newest = false) => [...rows].sort((a, b) => {
  const da = timestamp(date(a)), db = timestamp(date(b));
  if (!Number.isFinite(da)) return Number.isFinite(db) ? 1 : 0;
  if (!Number.isFinite(db)) return -1;
  return newest ? db - da : da - db;
});
const bestDate = (...dates: (string | null | undefined)[]) => dates.find((d) => Number.isFinite(timestamp(d))) || null;
const overdue = (date: string | null, today: string) => !!date && /^\d{4}-\d{2}-\d{2}/.test(date) && date.slice(0, 10) < today;

type Entity = { id: string; clientId: string | null; leads: Lead[]; profile?: Profile; charges: Charge[]; handoffs: Handoff[]; accounts: Account[]; billing: Billing[] };

export function classify(snapshot: Snapshot, now: number): Card[] {
  const entities = new Map<string, Entity>();
  const leadsById = new Map(snapshot.leads.map((lead) => [lead.id, lead]));
  const organizations = new Map(snapshot.organizations.map((org) => [org.id, org.name]));
  const entity = (id: string, clientId: string | null = null) => {
    if (!entities.has(id)) entities.set(id, { id, clientId, leads: [], charges: [], handoffs: [], accounts: [], billing: [] });
    return entities.get(id)!;
  };
  const forLead = (lead: Lead) => entity(lead.won_client_id ? `client:${lead.won_client_id}` : `lead:${lead.id}`, lead.won_client_id);
  snapshot.profiles.filter((p) => !p.deleted_at).forEach((p) => { entity(`client:${p.id}`, p.id).profile = p; });
  snapshot.leads.forEach((lead) => forLead(lead).leads.push(lead));
  snapshot.charges.forEach((charge) => {
    const lead = charge.lead_id ? leadsById.get(charge.lead_id) : null;
    // Sem vínculo visível não se mescla por nome/contato: uma cobrança = uma entidade.
    (lead ? forLead(lead) : entity(`charge:${charge.id}`)).charges.push(charge);
  });
  snapshot.handoffs.forEach((handoff) => {
    const lead = leadsById.get(handoff.lead_id);
    (lead ? forLead(lead) : entity(`lead:${handoff.lead_id}`)).handoffs.push(handoff);
  });
  snapshot.accounts.forEach((account) => {
    entity(account.client_id ? `client:${account.client_id}` : `account:${account.id}`, account.client_id).accounts.push(account);
  });
  snapshot.billing.forEach((bill) => {
    if (bill.client_id) entity(`client:${bill.client_id}`, bill.client_id).billing.push(bill);
  });
  const today = localDay(now);
  const cards: Card[] = [];
  for (const e of entities.values()) {
    const paid = sorted(e.charges.filter((c) => c.situacao === "paga"), (c) => bestDate(c.paga_em, c.created_at));
    const unregistered = paid.filter((c) => !c.lead_id || !leadsById.get(c.lead_id)?.won_client_id);
    const registered = sorted(e.leads.filter((l) => l.stage === "ganho" && l.won_client_id && e.profile?.plan_status === "active" && !e.handoffs.some((h) => h.lead_id === l.id)), (l) => bestDate(l.closed_at, l.created_at));
    const waiting = sorted(e.handoffs.filter((h) => h.tipo === "fechou" && h.situacao === "nova"), (h) => h.created_at);
    const items = snapshot.onboarding.filter((item) => item.client_id === e.clientId);
    const pendingItems = sorted(items.filter((i) => !i.is_done && !i.is_skipped), (i) => i.created_at);
    const active = e.profile?.plan_status === "active";
    let originColumn: ColumnId | null = null;
    let since: string | null = null;
    let sinceSource = "data não registrada";
    let preferredLead: Lead | undefined;
    if (unregistered.length) {
      originColumn = 1;
      const c = unregistered[0];
      preferredLead = c.lead_id ? leadsById.get(c.lead_id) : undefined;
      since = bestDate(c.paga_em, c.created_at);
      sinceSource = c.paga_em ? "pagamento da cobrança mais antiga sem cadastro" : "criação da cobrança (pagamento sem data)";
    } else if (registered.length) {
      originColumn = 2;
      preferredLead = registered[0];
      since = bestDate(preferredLead.closed_at, e.profile?.created_at, preferredLead.created_at);
      sinceSource = preferredLead.closed_at ? "fechamento do lead" : "cadastro do perfil ou criação do lead";
    } else if (waiting.length) {
      originColumn = 4;
      preferredLead = leadsById.get(waiting[0].lead_id);
      since = bestDate(waiting[0].created_at, waiting[0].repassado_em);
      sinceSource = "criação do repasse aberto mais antigo";
    } else if (active && pendingItems.length) {
      originColumn = 6;
      since = bestDate(pendingItems[0].created_at, e.profile?.created_at);
      sinceSource = "criação do item pendente mais antigo";
    } else if (active || e.accounts.some((a) => a.estado === "ativa")) {
      originColumn = 7;
      since = bestDate(e.profile?.created_at, e.accounts[0]?.criado_em);
      sinceSource = "cadastro do perfil ou da conta (sem SLA)";
    }
    const debt = !!e.profile?.overdue_since || e.accounts.some((a) => !!a.atrasada_desde)
      || e.billing.some((b) => b.status === "pending" && overdue(b.due_date, today))
      || e.charges.some((c) => c.situacao === "aguardando" && overdue(c.vencimento, today));
    const sla = originColumn ? slaTone(originColumn, since, now) : "neutro";
    const noReply = originColumn !== null && originColumn <= 6 && e.leads.some((lead) => {
      const messages = snapshot.messages.filter((m) => m.lead_id === lead.id && timestamp(m.enviada_em) <= now);
      const outgoing = Math.max(...messages.filter((m) => m.direcao === "saida").map((m) => timestamp(m.enviada_em)).filter(Number.isFinite));
      const incoming = Math.max(...messages.filter((m) => m.direcao === "entrada").map((m) => timestamp(m.enviada_em)).filter(Number.isFinite));
      return Number.isFinite(outgoing) && now - outgoing > 48 * 3600_000 && incoming < outgoing;
    });
    const risks: Risk[] = [...(debt ? ["inadimplente" as const] : []), ...(sla === "vermelho" ? ["atraso" as const] : []), ...(noReply ? ["sem resposta" as const] : [])];
    if (!originColumn && !risks.length) continue;
    const column = risks.length ? 8 : originColumn!;
    const lead = preferredLead || sorted(e.leads, (l) => bestDate(l.closed_at, l.created_at), true)[0];
    const charge = (originColumn === 1 ? unregistered[0] : undefined) || sorted(paid, (c) => bestDate(c.paga_em, c.created_at), true)[0]
      || sorted(e.charges.filter((c) => c.situacao === "aguardando"), (c) => c.created_at, true)[0];
    const paidBill = sorted(e.billing.filter((b) => b.status === "paid"), (b) => b.paid_date, true)[0];
    const bill = paidBill || sorted(e.billing.filter((b) => b.status === "pending"), (b) => b.created_at, true)[0];
    const products = [...new Set(e.leads.map((l) => safeLabel(l.produto_slug)).filter(Boolean))];
    // Conta de produto só oferece flags; não se adivinha produto pelo nome/plano.
    if (!products.length && e.accounts.some((a) => a.crm_ativo)) products.push("crm");
    if (e.accounts.some((a) => a.email_ativo) && !products.includes("email")) products.push("email");
    if (!products.length) products.push("produto não registrado");
    const withoutLead = e.leads.length === 0 && e.charges.length > 0;
    const tags = [...(withoutLead ? ["sem lead"] : []), ...(waiting.some((h) => !h.repassado_em) ? ["aviso não repassado"] : [])];
    let valueType = "tipo não registrado";
    if (charge) {
      if (lead && lead.entrada_recebida != null && number(lead.entrada_recebida) === number(charge.valor)) valueType = "entrada (vínculo por valor)";
      else if (lead && lead.monthly_value > 0 && !lead.one_off_value) valueType = "mensal (pelo lead)";
      else if (lead && lead.one_off_value > 0 && !lead.monthly_value) valueType = "único (pelo lead)";
    } else if (bill) valueType = bill.type === "recurring" ? "mensal" : bill.type === "one_off" ? "único" : "tipo não registrado";
    else if (e.profile?.plan_value != null) valueType = "mensal (pelo plano)";
    cards.push({ id: e.id, column, originColumn, company: safeLabel((lead?.organization_id && organizations.get(lead.organization_id)) || lead?.company || e.profile?.company_name || e.accounts[0]?.nome) || "Empresa não registrada",
      firstName: firstName(lead?.name || e.profile?.full_name || charge?.nome), products,
      plan: safeLabel(charge?.plano_nome || e.profile?.plan_name || e.accounts[0]?.plano_id) || "plano não registrado",
      value: charge ? number(charge.valor) : bill ? number(bill.status === "paid" ? bill.paid_amount ?? bill.amount : bill.amount) : e.profile?.plan_value ?? null,
      valueType, paidAt: charge ? (charge.situacao === "paga" ? charge.paga_em : null) : paidBill?.paid_date || null,
      origin: safeLabel(lead?.origin) || (withoutLead ? "sem lead" : "origem não registrada"), owner: "Almir",
      nextAction: debt ? "Conferir cobrança vencida" : noReply ? "Conferir retorno do cliente" : COLUMNS.find((c) => c.id === (originColumn || column))!.action,
      since, sinceSource, sla, risks, tags, withoutLead, leadIds: e.leads.map((l) => l.id), clientId: e.clientId,
      leads: e.leads, charges: e.charges, billing: e.billing, handoffs: e.handoffs, onboarding: items,
      progress: { done: items.filter((i) => i.is_done).length, total: items.length, skipped: items.filter((i) => i.is_skipped && !i.is_done).length },
    });
  }
  return cards.sort((a, b) => (timestamp(a.since) || 0) - (timestamp(b.since) || 0) || a.id.localeCompare(b.id));
}

export interface Filters { product: string; owner: string; origin: string; late: boolean; withoutLead: boolean; search: string }
export const EMPTY_FILTERS: Filters = { product: "", owner: "", origin: "", late: false, withoutLead: false, search: "" };
const normalized = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR");
export function filterCards(cards: Card[], filters: Filters): Card[] {
  const search = normalized(filters.search.trim());
  return cards.filter((c) => (!filters.product || c.products.includes(filters.product))
    && (!filters.owner || c.owner === filters.owner) && (!filters.origin || c.origin === filters.origin)
    && (!filters.late || c.sla !== "neutro") && (!filters.withoutLead || c.withoutLead)
    && (!search || normalized(`${c.company} ${c.firstName}`).includes(search)));
}
export function filterOptions(cards: Card[]) {
  const unique = (values: string[]) => [...new Set(values)].sort((a, b) => a.localeCompare(b, "pt-BR"));
  return { product: unique(cards.flatMap((c) => c.products)), owner: unique(cards.map((c) => c.owner)), origin: unique(cards.map((c) => c.origin)) };
}

export function kpis(snapshot: Snapshot, cards: Card[], now: number) {
  const payments = [
    ...snapshot.charges.filter((c) => c.situacao === "paga").map((c) => ({ at: c.paga_em, value: number(c.valor) })),
    ...snapshot.billing.filter((b) => b.status === "paid").map((b) => ({ at: b.paid_date, value: number(b.paid_amount ?? b.amount) })),
  ].filter((p) => Number.isFinite(timestamp(p.at)) && timestamp(p.at) <= now);
  const last30 = payments.filter((p) => timestamp(p.at) >= now - 30 * 86400_000);
  const today = payments.filter((p) => localDay(timestamp(p.at)) === localDay(now));
  const sum = (rows: { value: number }[]) => Math.round(rows.reduce((total, p) => total + p.value, 0) * 100) / 100;
  return { paid30: { count: last30.length, value: sum(last30) }, paidToday: { count: today.length, value: sum(today) },
    aboveSla: cards.filter((c) => c.sla !== "neutro").length,
    atRisk: sum(cards.filter((c) => c.column === 8).map((c) => ({ value: c.value ?? 0 }))),
    groupTime: "sem dado até a Fase B" };
}

export function presales(snapshot: Snapshot) {
  const leads = snapshot.leads.filter((l) => !l.archived_at);
  return { waiting: snapshot.charges.filter((c) => c.situacao === "aguardando"),
    negotiating: leads.filter((l) => l.stage === "proposta" || l.stage === "negociacao"),
    newCount: leads.filter((l) => l.stage === "novo").length, contactCount: leads.filter((l) => l.stage === "contato").length };
}

export function timeline(card: Card, snapshot: Snapshot) {
  const entries: { id: string; at: string | null; label: string }[] = [];
  card.charges.forEach((c) => {
    entries.push({ id: `charge:${c.id}`, at: c.created_at, label: `Cobrança criada · ${money(number(c.valor))}` });
    if (c.situacao === "paga") entries.push({ id: `paid:${c.id}`, at: c.paga_em, label: "Cobrança paga" });
  });
  card.billing.filter((b) => b.status === "paid").forEach((b) => entries.push({ id: `bill:${b.id}`, at: b.paid_date, label: "Pagamento no financeiro" }));
  card.leads.filter((l) => l.stage === "ganho").forEach((l) => entries.push({ id: `won:${l.id}`, at: l.closed_at, label: "Lead ganho" }));
  card.handoffs.forEach((h) => {
    entries.push({ id: `handoff:${h.id}`, at: h.created_at, label: h.tipo === "fechou" ? "Repasse de fechamento criado" : "Repasse de outro tipo criado" });
    if (h.repassado_em) entries.push({ id: `forwarded:${h.id}`, at: h.repassado_em, label: "Aviso repassado" });
  });
  card.onboarding.forEach((i) => {
    const label = safeLabel(snapshot.templates.find((t) => t.id === i.template_item_id)?.label) || "Item do onboarding";
    entries.push({ id: `item:${i.id}`, at: i.created_at, label: `${label} · criado` });
    if (i.is_done) entries.push({ id: `done:${i.id}`, at: i.completed_at, label: `${label} · concluído` });
  });
  return sorted(entries, (e) => e.at);
}
