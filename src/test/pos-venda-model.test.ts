import { describe, expect, it } from "vitest";
import { classify, EMPTY_FILTERS, filterCards, filterOptions, kpis, presales, safeLabel, timeline } from "@/features/pos-venda/model";
import { dateLabel, elapsed, localDay, slaTone } from "@/features/pos-venda/sla";
import { account, ago, bill, charge, handoff, item, lead, message, NOW, profile, snapshot } from "./pos-venda-fixtures";

describe("classificação do pós-venda", () => {
  it("classifica 1, 2, 4, 6 e 7; 3 e 5 nunca são inferidas", () => {
    const s = snapshot({
      leads: [lead(), lead({ id: "l2", stage: "ganho", won_client_id: "p2" }), lead({ id: "l4" })],
      charges: [charge()], profiles: [profile({ id: "p2" }), profile({ id: "p6" }), profile({ id: "p7" })],
      handoffs: [handoff({ lead_id: "l4" })], onboarding: [item({ client_id: "p6" })],
    });
    expect(classify(s, NOW).map((c) => c.column).sort()).toEqual([1, 2, 4, 6, 7]);
  });
  it("aceita pagamento sem lead com etiqueta e não tenta vincular por nome", () => {
    const cards = classify(snapshot({ charges: [charge({ lead_id: null }), charge({ id: "b", lead_id: "ausente" })] }), NOW);
    expect(cards).toHaveLength(2);
    expect(cards.every((c) => c.column === 1 && c.withoutLead && c.tags.includes("sem lead") && c.origin === "sem lead")).toBe(true);
  });
  it("valor, plano e pagamento pertencem à mesma cobrança representativa", () => {
    const s = snapshot({ leads: [lead()], charges: [charge({ valor: 100, plano_nome: "Primeiro", paga_em: ago(50) }), charge({ id: "nova", valor: 200, plano_nome: "Segundo", paga_em: ago(5) })] });
    expect(classify(s, NOW)[0]).toMatchObject({ value: 100, plan: "Primeiro", paidAt: ago(50) });
    s.charges[0].paga_em = null;
    s.charges[0].created_at = ago(60);
    expect(classify(s, NOW)[0]).toMatchObject({ value: 100, paidAt: null });
  });
  it("qualquer handoff bloqueia 2; somente fechou nova entra em 4", () => {
    const s = snapshot({ leads: [lead({ stage: "ganho", won_client_id: "client-a" })], profiles: [profile()], handoffs: [handoff({ tipo: "avancou" })] });
    expect(classify(s, NOW)[0].column).toBe(7);
    s.handoffs = [handoff({ situacao: "assumida" })];
    expect(classify(s, NOW)[0].column).toBe(7);
    s.handoffs = [handoff({ repassado_em: null })];
    expect(classify(s, NOW)[0]).toMatchObject({ column: 4, tags: ["aviso não repassado"] });
  });
  it("prioriza 1 > 4 e 2 > 6, sem duplicar cliente, contas ou cobranças", () => {
    expect(classify(snapshot({ leads: [lead()], charges: [charge(), charge({ id: "b" })], handoffs: [handoff()] }), NOW)).toHaveLength(1);
    expect(classify(snapshot({ leads: [lead()], charges: [charge()], handoffs: [handoff()] }), NOW)[0].column).toBe(1);
    const cards = classify(snapshot({ leads: [lead({ won_client_id: "client-a", stage: "ganho" }), lead({ id: "l2", won_client_id: "client-a", stage: "ganho" })], profiles: [profile()], accounts: [account({ client_id: "client-a" })], charges: [charge()], onboarding: [item()] }), NOW);
    expect(cards).toHaveLength(1);
    expect(cards[0].column).toBe(2);
  });
  it("prioriza 4 > 6 e considera pendente somente não feito e não dispensado", () => {
    const s = snapshot({ leads: [lead({ won_client_id: "client-a", stage: "ganho" })], profiles: [profile()], handoffs: [handoff()], onboarding: [item()] });
    expect(classify(s, NOW)[0].column).toBe(4);
    s.handoffs = [handoff({ situacao: "concluida" })];
    expect(classify(s, NOW)[0].column).toBe(6);
    s.onboarding = [item({ is_skipped: true }), item({ id: "b", is_done: true }), item({ id: "c", is_skipped: null })];
    expect(classify(s, NOW)[0].progress).toEqual({ done: 1, total: 3, skipped: 1 });
    s.onboarding.pop();
    expect(classify(s, NOW)[0].column).toBe(7);
  });
  it("popula ativos sem lead e contas ativas, sem inventar origem nem valor", () => {
    const cards = classify(snapshot({ profiles: [profile(), profile({ id: "inactive", plan_status: "inactive" })], accounts: [account()] }), NOW);
    expect(cards).toHaveLength(2);
    expect(cards.every((c) => c.column === 7)).toBe(true);
    expect(cards.find((c) => c.id.startsWith("account"))).toMatchObject({ value: null, origin: "origem não registrada" });
  });
  it.each([
    snapshot({ profiles: [profile({ overdue_since: "2026-12-01" })] }),
    snapshot({ profiles: [profile()], billing: [bill({ status: "pending", due_date: "2026-12-08" })] }),
    snapshot({ accounts: [account({ atrasada_desde: "2026-12-01", estado: "atrasada" })] }),
    snapshot({ charges: [charge({ situacao: "aguardando", vencimento: "2026-12-08", paga_em: null })] }),
  ])("cada fonte de inadimplência entra em 8", (s) => {
    expect(classify(s, NOW)[0]).toMatchObject({ column: 8, risks: ["inadimplente"] });
  });
  it("não considera vencida hoje nem cobrança cancelada; usa o dia de São Paulo", () => {
    const s = snapshot({ profiles: [profile()], billing: [bill({ status: "pending", due_date: "2026-12-09" })], charges: [charge({ situacao: "cancelada", vencimento: "2026-01-01" })] });
    expect(classify(s, NOW)[0].column).toBe(7);
    expect(classify(s, Date.parse("2026-12-10T02:00:00Z"))[0].column).toBe(7);
    expect(classify(s, Date.parse("2026-12-10T03:01:00Z"))[0].column).toBe(8);
  });
  it("risco conserva origem; vermelho é atraso e não é duplicado", () => {
    const cards = classify(snapshot({ leads: [lead()], charges: [charge({ paga_em: ago(61) })] }), NOW);
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ column: 8, originColumn: 1, risks: ["atraso"], sla: "vermelho" });
  });
  it("sem resposta exige última saída >48h sem entrada posterior nas colunas 1–6", () => {
    const s = snapshot({ leads: [lead({ won_client_id: "client-a" })], profiles: [profile()], onboarding: [item()], messages: [message()] });
    expect(classify(s, NOW)[0]).toMatchObject({ column: 8, originColumn: 6, risks: ["sem resposta"] });
    s.messages.push(message({ id: "entrada", direcao: "entrada", enviada_em: ago(60) }));
    expect(classify(s, NOW)[0].column).toBe(6);
    s.messages = [message({ enviada_em: ago(48 * 60) })];
    expect(classify(s, NOW)[0].column).toBe(6);
    s.messages = [message()]; s.onboarding = [];
    expect(classify(s, NOW)[0].column).toBe(7);
  });
  it("empresa prioriza organização, contato só primeiro nome; timeline não fabrica grupo", () => {
    const s = snapshot({ leads: [lead({ organization_id: "org" })], organizations: [{ id: "org", name: "Organização fictícia" }], charges: [charge()], handoffs: [handoff()] });
    const card = classify(s, NOW)[0];
    expect(card).toMatchObject({ company: "Organização fictícia", firstName: "Lia" });
    expect(timeline(card, s).map((e) => e.label)).toEqual(expect.arrayContaining(["Cobrança paga", "Aviso repassado"]));
    expect(timeline(card, s).some((e) => /grupo/i.test(e.label))).toBe(false);
  });
});

describe("SLA e datas", () => {
  it.each([[1, 15, 60], [2, 30, 120], [4, 120, 240], [5, 60, 240]] as const)("respeita limites estritos da coluna %s", (column, yellow, red) => {
    expect(slaTone(column, ago(yellow), NOW)).toBe("neutro");
    expect(slaTone(column, ago(yellow + 1), NOW)).toBe("amarelo");
    expect(slaTone(column, ago(red), NOW)).toBe("amarelo");
    expect(slaTone(column, ago(red + 1), NOW)).toBe("vermelho");
  });
  it("não inventa limite vermelho de onboarding nem SLA de ativo", () => {
    expect(slaTone(6, ago(49 * 60), NOW)).toBe("amarelo");
    expect(slaTone(7, ago(100_000), NOW)).toBe("neutro");
    expect(slaTone(1, null, NOW)).toBe("neutro");
    expect(slaTone(1, "inválida", NOW)).toBe("neutro");
    expect(elapsed(ago(180), NOW)).toBe("há 3 h");
  });
  it("exibe dia local e não inventa hora para billing date", () => {
    expect(localDay(Date.parse("2026-12-10T02:00:00Z"))).toBe("2026-12-09");
    expect(dateLabel("2026-12-09T15:00:00Z")).toBe("09/12/2026 12:00");
    expect(dateLabel("2026-12-09")).toBe("09/12/2026 (hora não registrada)");
  });
});

describe("indicadores e filtros", () => {
  it("soma fontes pagas, respeita janela de 30d, hoje local e exclui futuro", () => {
    const s = snapshot({ charges: [charge(), charge({ id: "old", paga_em: ago(31 * 1440) }), charge({ id: "pending", situacao: "aguardando" }), charge({ id: "future", paga_em: ago(-10) })], billing: [bill({ paid_amount: 80 }), bill({ id: "b2", paid_date: "2026-12-08", paid_amount: null, amount: 20 })] });
    expect(kpis(s, classify(s, NOW), NOW)).toMatchObject({ paid30: { count: 3, value: 200 }, paidToday: { count: 2, value: 180 }, groupTime: "sem dado até a Fase B" });
  });
  it("conta cards SLA e risco sem repetir cliente por cobrança", () => {
    const s = snapshot({ leads: [lead()], charges: [charge({ paga_em: ago(61) }), charge({ id: "b", paga_em: ago(60) })] });
    expect(kpis(s, classify(s, NOW), NOW)).toMatchObject({ aboveSla: 1, atRisk: 100 });
  });
  it("combina filtros e busca por empresa/nome, ignora acentos e oferece só valores reais", () => {
    const cards = classify(snapshot({ leads: [lead()], charges: [charge({ paga_em: ago(20) }), charge({ id: "orphan", lead_id: null })], profiles: [profile()] }), NOW);
    expect(filterCards(cards, { ...EMPTY_FILTERS, product: "sitebolt", owner: "Almir", origin: "manual", late: true, search: "ficticia" })).toHaveLength(1);
    expect(filterCards(cards, { ...EMPTY_FILTERS, withoutLead: true })).toHaveLength(1);
    expect(filterCards(cards, { ...EMPTY_FILTERS, search: "lia" })).toHaveLength(2);
    expect(filterCards(cards, { ...EMPTY_FILTERS, origin: "inexistente" })).toHaveLength(0);
    expect(filterOptions(cards).owner).toEqual(["Almir"]);
  });
  it("pré-venda filtra arquivados e situação; não replica todos os leads", () => {
    const s = snapshot({ leads: [lead(), lead({ id: "novo", stage: "novo" }), lead({ id: "contato", stage: "contato" }), lead({ id: "arquivado", stage: "proposta", archived_at: ago(1) })], charges: [charge(), charge({ id: "pending", situacao: "aguardando" })] });
    const p = presales(s);
    expect(p.waiting).toHaveLength(1); expect(p.negotiating).toHaveLength(1);
    expect(p).toMatchObject({ newCount: 1, contactCount: 1 });
  });
  it("oculta contatos acidentais em rótulos", () => {
    expect(safeLabel("Empresa 11999999999 exemplo@example.invalid https://exemplo.invalid")).not.toMatch(/11999999999|@|https/);
  });
});
