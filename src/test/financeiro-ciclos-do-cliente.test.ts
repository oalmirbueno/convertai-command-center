import { describe, expect, it } from "vitest";
import {
  filtrarHistorico,
  grupoDaCobranca,
  marcaDoProjeto,
  montarTitulos,
  previsoesDoCiclo,
  projetoNaMarca,
  recortarMes,
  resumirCliente,
  saldoLiquidoDaCobranca,
  saldoLiquidoDaParcela,
  somarMeses,
  vencimentoNoMes,
  ROTULO_DA_SITUACAO_NO_PORTAL,
  type ClienteBruto,
  type CobrancaBruta,
  type ExtraBruto,
  type PlanoDePagamentoBruto,
} from "@/lib/financeiro/ciclosDoCliente";

/**
 * Ciclos do cliente (14/12/2026): separar mensalidade, adicionais e avulsos/parcelas por serviço no mesmo
 * cliente, manter vencidos na virada do mês, total para ficar em dia sem previsão nem saldo em dobro,
 * previsão só de serviço ativo e deduplicada, perdão fora de abertos sem mexer no recebido.
 * Dados fictícios.
 */

const HOJE = "2026-12-14";
const C1 = "c1";

const cliente: ClienteBruto = {
  id: C1,
  plan_status: "active",
  plan_value: 1000,
  plan_name: "Pro",
  plan_renewal_date: "2026-12-10",
  client_type: "hybrid",
  services_config: {},
};

const extras: ExtraBruto[] = [
  { id: "X1", client_id: C1, nome: "Suporte", cobranca: "mensal", valor: 200, inicio: "2026-06-20", dia_vencimento: 20, status: "ativo" },
  { id: "X2", client_id: C1, nome: "Sistema", cobranca: "unico", valor: 600, inicio: null, status: "ativo" },
  { id: "X3", client_id: C1, nome: "CRM antigo", cobranca: "mensal", valor: 90, inicio: "2026-01-05", dia_vencimento: 5, status: "encerrado", encerrado_em: "2026-08-31" },
  { id: "X4", client_id: C1, nome: "E-mail", cobranca: "mensal", valor: 50, inicio: null, status: "aguardando" },
  { id: "X5", client_id: C1, nome: "Comissão", cobranca: "comissao", valor: 0, inicio: "2026-01-01", status: "ativo" },
];

const cobrancas: CobrancaBruta[] = [
  { id: "r_oct", client_id: C1, type: "renewal", status: "paid", amount: 1000, paid_amount: 1000, due_date: "2026-10-10", paid_date: "2026-10-10", description: "Renovação · Pro" },
  { id: "r_nov", client_id: C1, type: "renewal", status: "pending", amount: 1000, due_date: "2026-11-10", description: "Renovação · Pro" },
  { id: "r_dec", client_id: C1, type: "renewal", status: "pending", amount: 1000, due_date: "2026-12-10", description: "Renovação · Pro" },
  { id: "x1_nov", client_id: C1, type: "extra", status: "paid", amount: 200, paid_amount: 200, due_date: "2026-11-20", paid_date: "2026-11-21", extra_id: "X1", competencia: "2026-11-01", description: "Suporte · 11/2026" },
  { id: "x1_dec", client_id: C1, type: "extra", status: "pending", amount: 200, due_date: "2026-12-20", extra_id: "X1", competencia: "2026-12-01", description: "Suporte · 12/2026" },
  { id: "x2_parcial", client_id: C1, type: "one_off", status: "partial", amount: 600, paid_amount: 200, due_date: "2026-11-05", paid_date: "2026-11-06", extra_id: "X2", description: "Sistema · pagamento único (parcial: R$ 200,00 de R$ 600,00)" },
  { id: "x2_saldo", client_id: C1, type: "one_off", status: "pending", amount: 400, due_date: "2026-11-05", extra_id: "X2", description: "Saldo restante: R$ 400,00" },
  { id: "avulso_jan", client_id: C1, type: "extra_service", status: "pending", amount: 150, due_date: "2027-01-15", description: "Ajuste de layout" },
  { id: "ads", client_id: C1, type: "ads_recharge", status: "pending", amount: 500, due_date: "2026-11-01", description: "Recarga" },
  { id: "outro", client_id: "c2", type: "renewal", status: "pending", amount: 777, due_date: "2026-11-01", description: "Outro cliente" },
];

const planos: PlanoDePagamentoBruto[] = [
  {
    id: "P1",
    client_id: C1,
    project_id: "proj1",
    total_value: 1300,
    project: { name: "Site novo", project_type: "site", brand: "aceleriq" },
    installments: [
      { id: "i0", installment_number: 0, amount: 500, paid_amount: 500, status: "paid", due_date: "2026-10-25", paid_date: "2026-10-25", description: "Entrada" },
      { id: "i1", installment_number: 1, amount: 400, paid_amount: 100, status: "partial", due_date: "2026-11-25", paid_date: "2026-11-26", description: "Parcela 1/2" },
      { id: "i2", installment_number: 2, amount: 400, paid_amount: 0, status: "pending", due_date: "2027-01-25", description: "Parcela 2/2" },
    ],
  },
];

const resumo = (over: Partial<{ cliente: ClienteBruto; cobrancas: CobrancaBruta[]; planos: PlanoDePagamentoBruto[]; extras: ExtraBruto[]; hoje: string }> = {}) =>
  resumirCliente({ cliente, cobrancas, planos, extras, hoje: HOJE, ...over });

describe("datas e saldo líquido", () => {
  it("soma meses atravessando o ano e acerta o último dia do mês curto", () => {
    expect(somarMeses("2026-12", 1)).toBe("2027-01");
    expect(somarMeses("2027-01", -1)).toBe("2026-12");
    expect(vencimentoNoMes("2027-02", 31)).toBe("2027-02-28");
    expect(vencimentoNoMes("2028-02", 30)).toBe("2028-02-29");
  });

  it("cobrança parcial não deve nada (o saldo mora na nova pending); parcela parcial deve amount - paid", () => {
    expect(saldoLiquidoDaCobranca(cobrancas.find((c) => c.id === "x2_parcial")!)).toBe(0);
    expect(saldoLiquidoDaCobranca(cobrancas.find((c) => c.id === "x2_saldo")!)).toBe(400);
    expect(saldoLiquidoDaParcela(planos[0].installments![1])).toBe(300);
    expect(saldoLiquidoDaParcela({ id: "p", status: "partial", amount: 400, paid_amount: 100, perdao_id: "pd" })).toBe(0);
    expect(saldoLiquidoDaCobranca({ id: "f", status: "forgiven", amount: 100 })).toBe(0);
  });
});

describe("classificação: marca explícita precede tipo", () => {
  const mapa = new Map(extras.map((e) => [e.id, e]));
  it("extra ligado decide o grupo antes do type", () => {
    expect(grupoDaCobranca({ id: "a", type: "renewal", extra_id: "X1" }, mapa)).toBe("adicional");
    expect(grupoDaCobranca({ id: "b", type: "extra", extra_id: "X2" }, mapa)).toBe("avulso");
    expect(grupoDaCobranca({ id: "c", type: "renewal" }, mapa)).toBe("mensalidade");
    expect(grupoDaCobranca({ id: "d", type: "extra" }, mapa)).toBe("adicional");
    expect(grupoDaCobranca({ id: "e", type: "extra_service" }, mapa)).toBe("avulso");
    expect(grupoDaCobranca({ id: "f", type: "ads_recharge" }, mapa)).toBeNull();
    expect(grupoDaCobranca({ id: "g", type: "freela" }, mapa)).toBeNull();
  });

  it("sem acesso aos extras (portal), mensal/comissão seguem adicional e único segue avulso pelo type", () => {
    expect(grupoDaCobranca({ id: "a", type: "extra", extra_id: "X1", competencia: "2026-12-01" })).toBe("adicional");
    expect(grupoDaCobranca({ id: "b", type: "one_off", extra_id: "X2" })).toBe("avulso");
  });

  it("marca do projeto: brand explícito vence o tipo; cartões e listas usam o mesmo filtro", () => {
    expect(marcaDoProjeto({ brand: "aceleriq", project_type: "site" })).toBe("AcelerIQ");
    expect(marcaDoProjeto({ brand: "sitebolt", project_type: "social_media" })).toBe("SiteBolt");
    expect(marcaDoProjeto({ project_type: "site" })).toBe("SiteBolt");
    expect(marcaDoProjeto({ project_type: "automation" })).toBe("AcelerIQ + SiteBolt");
    expect(projetoNaMarca({ brand: "aceleriq", project_type: "site" }, "sitebolt")).toBe(false);
    expect(projetoNaMarca({ brand: "aceleriq", project_type: "site" }, "aceleriq")).toBe(true);
    expect(projetoNaMarca({ project_type: "automation" }, "sitebolt")).toBe(true);
    const titulos = montarTitulos([], planos, { hoje: HOJE });
    expect(titulos.every((t) => t.marca === "AcelerIQ")).toBe(true);
  });
});

describe("cliente híbrido: grupos e serviços separados no mesmo cliente", () => {
  const r = resumo();

  it("separa mensalidade, adicional e avulsos/parcelas por serviço", () => {
    expect(r.grupos.map((g) => g.grupo)).toEqual(["mensalidade", "adicional", "avulso"]);
    const avulso = r.grupos.find((g) => g.grupo === "avulso")!;
    expect(avulso.servicos.map((s) => s.servico.chave).sort()).toEqual(["avulso:outros", "extra:X2", "projeto:proj1"]);
    expect(r.grupos.find((g) => g.grupo === "adicional")!.servicos.map((s) => s.servico.nome)).toEqual(["Suporte"]);
    expect(r.grupos.find((g) => g.grupo === "mensalidade")!.servicos[0].servico.nome).toBe("Pro");
  });

  it("isolamento: nada de outro cliente nem recarga entra", () => {
    expect(r.titulos.some((t) => t.id === "outro" || t.id === "ads")).toBe(false);
    expect(r.titulos.every((t) => t.clientId === C1)).toBe(true);
  });

  it("faixas: vencidos com competência e vencimento originais, mês atual e próximo separados", () => {
    expect(r.faixas.vencido.map((t) => t.id)).toEqual(["x2_saldo", "r_nov", "i1", "r_dec"]);
    const nov = r.faixas.vencido.find((t) => t.id === "r_nov")!;
    expect(nov.competencia).toBe("2026-11");
    expect(nov.vencimento).toBe("2026-11-10");
    expect(nov.situacao).toBe("atrasado");
    expect(r.faixas.mes_atual.map((t) => t.id)).toEqual(["x1_dec"]);
    expect(r.faixas.proximo_mes.map((t) => t.id)).toEqual(["avulso_jan", "i2"]);
  });

  it("para ficar em dia soma só o vencido, sem previsão e sem o saldo da parcial em dobro", () => {
    expect(r.totais.paraFicarEmDia).toBe(2700);
    expect(r.totais.mesAtual).toBe(200);
    expect(r.totais.proximoMes).toBe(550);
    expect(r.totais.emAberto).toBe(3450);
    expect(r.totais.recebido).toBe(2000);
  });

  it("previsão do próximo ciclo: só mensalidade e adicional mensal ativos, deduplicados", () => {
    expect(r.previsoes.map((p) => [p.servico.chave, p.competencia, p.vencimento, p.valor])).toEqual([
      ["plano", "2027-01", "2027-01-10", 1000],
      ["extra:X1", "2027-01", "2027-01-20", 200],
    ]);
    expect(r.totais.previstoMesAtual).toBe(0);
    expect(r.totais.previstoProximoMes).toBe(1200);
    // Nada de único, comissão, encerrado ou aguardando.
    expect(r.previsoes.some((p) => ["extra:X2", "extra:X3", "extra:X4", "extra:X5"].includes(p.servico.chave))).toBe(false);
  });
});

describe("virada do mês", () => {
  it("em 02/01 o vencido de novembro e dezembro continua com a competência original e entra no total", () => {
    const r = resumo({ hoje: "2027-01-02" });
    const dec = r.titulos.find((t) => t.id === "r_dec")!;
    expect(dec.faixa).toBe("vencido");
    expect(dec.competencia).toBe("2026-12");
    expect(dec.vencimento).toBe("2026-12-10");
    expect(r.titulos.find((t) => t.id === "x1_dec")!.faixa).toBe("vencido");
    expect(r.titulos.find((t) => t.id === "avulso_jan")!.faixa).toBe("mes_atual");
    expect(r.totais.paraFicarEmDia).toBe(2900);
    // Previsão segue o calendário novo (jan e fev) e nunca entra no total para ficar em dia.
    expect(r.previsoes.filter((p) => p.servico.chave === "plano").map((p) => p.competencia)).toEqual(["2027-01", "2027-02"]);
  });

  it("recorte do mês: cartão Atrasado = vencidos anteriores + atrasados do mês (mesmas listas)", () => {
    const titulos = resumo().titulos;
    const recorte = recortarMes(titulos, "2026-12", HOJE);
    expect(recorte.vencidosAntes.map((t) => t.id)).toEqual(["x2_saldo", "r_nov", "i1"]);
    expect(recorte.doMes.map((t) => t.id)).toEqual(["r_dec", "x1_dec"]);
    expect(recorte.depois.map((t) => t.id)).toEqual(["avulso_jan", "i2"]);
    const somaLista = (l: typeof titulos) => l.reduce((s, t) => s + t.saldo, 0);
    expect(recorte.totais.vencidosAntes).toBe(somaLista(recorte.vencidosAntes));
    expect(recorte.totais.doMes).toBe(somaLista(recorte.doMes));
    expect(recorte.totais.atrasado).toBe(2700);
    expect(recorte.totais.atrasado).toBe(resumo().totais.paraFicarEmDia);
  });
});

describe("pausas, encerramentos e datas do serviço", () => {
  it.each([null, "onboarding", ""])("exige plano explicitamente ativo (%s)", (plan_status) => {
    expect(resumo({ cliente: { ...cliente, plan_status } }).previsoes).toEqual([]);
  });

  it("pausa (standby) não prevê, mas mantém o vencido", () => {
    const r = resumo({ cliente: { ...cliente, plan_status: "standby" } });
    expect(r.previsoes).toEqual([]);
    expect(r.semPrevisao).toBe("Serviço pausado");
    expect(r.totais.paraFicarEmDia).toBe(2700);
  });

  it("encerrado (inactive), apagado e empresa do grupo não preveem", () => {
    expect(resumo({ cliente: { ...cliente, plan_status: "inactive" } }).semPrevisao).toBe("Serviço encerrado");
    expect(resumo({ cliente: { ...cliente, deleted_at: "2026-12-01" } }).previsoes).toEqual([]);
    expect(resumo({ cliente: { ...cliente, services_config: { internal_company: true } } }).previsoes).toEqual([]);
  });

  it("adicional com encerramento marcado não prevê depois da data; com início futuro só prevê a partir dele", () => {
    const comFim = extras.map((e) => (e.id === "X1" ? { ...e, encerrado_em: "2027-01-10" } : e));
    expect(resumo({ extras: comFim }).previsoes.some((p) => p.servico.chave === "extra:X1")).toBe(false);
    const novo: ExtraBruto = { dia_vencimento: 1, id: "X6", client_id: C1, nome: "Automação", cobranca: "mensal", valor: 300, inicio: "2027-01-05", status: "ativo" };
    const prev = resumo({ extras: [...extras, novo] }).previsoes.filter((p) => p.servico.chave === "extra:X6");
    expect(prev.map((p) => [p.competencia, p.vencimento])).toEqual([["2027-01", "2027-01-05"]]);
  });

  it("plano com renovação futura não prevê o mês atual", () => {
    const r = resumo({ cliente: { ...cliente, plan_renewal_date: "2027-01-10" }, cobrancas: cobrancas.filter((c) => c.id !== "r_dec") });
    expect(r.previsoes.filter((p) => p.servico.chave === "plano").map((p) => p.competencia)).toEqual(["2027-01"]);
  });

  it("deduplica contra título existente pago, parcial ou perdoado", () => {
    for (const status of ["paid", "partial", "forgiven"]) {
      const jan: CobrancaBruta = { id: `jan-${status}`, client_id: C1, type: "renewal", status, amount: 1000, paid_amount: status === "forgiven" ? null : 400, due_date: "2027-01-10" };
      const r = resumo({ cobrancas: [...cobrancas, jan] });
      expect(r.previsoes.some((p) => p.servico.chave === "plano")).toBe(false);
    }
  });

  it("avulso não renova: cliente só com avulso não tem previsão", () => {
    const avulso: ClienteBruto = { id: "c9", plan_status: "active", plan_value: 0, client_type: "one_off" };
    const r = resumirCliente({
      cliente: avulso,
      cobrancas: [{ id: "u1", client_id: "c9", type: "one_off", status: "paid", amount: 900, paid_amount: 900, due_date: "2026-11-01" }],
      hoje: HOJE,
    });
    expect(r.previsoes).toEqual([]);
    expect(r.totais.paraFicarEmDia).toBe(0);
    // Plano com valor em cliente "one_off" também não prevê.
    expect(previsoesDoCiclo({ cliente: { ...avulso, plan_value: 500, plan_renewal_date: "2026-12-01" }, titulos: [], hoje: HOJE })).toEqual([]);
  });
});

describe("perdão", () => {
  const perdoadas: CobrancaBruta[] = cobrancas.map((c) => (c.id === "r_nov" ? { ...c, status: "forgiven", perdao_id: "pd1" } : c));
  const planosPerdoados: PlanoDePagamentoBruto[] = [
    { ...planos[0], installments: planos[0].installments!.map((i) => (i.id === "i1" ? { ...i, perdao_id: "pd2" } : i)) },
  ];
  const r = resumo({ cobrancas: perdoadas, planos: planosPerdoados });

  it("sai de abertos e vencidos, sem virar pago", () => {
    const nov = r.titulos.find((t) => t.id === "r_nov")!;
    expect(nov.situacao).toBe("perdoado");
    expect(nov.faixa).toBe("historico");
    expect(nov.saldo).toBe(0);
    expect(nov.recebido).toBe(0);
    expect(r.faixas.vencido.map((t) => t.id)).toEqual(["x2_saldo", "r_dec"]);
    expect(r.totais.paraFicarEmDia).toBe(1400);
  });

  it("parcela parcial perdoada preserva o recebido anterior e soma o perdoado", () => {
    const i1 = r.titulos.find((t) => t.id === "i1")!;
    expect(i1.situacao).toBe("perdoado");
    expect(i1.recebido).toBe(100);
    expect(i1.perdoado).toBe(300);
    expect(r.totais.recebido).toBe(2000);
    expect(r.totais.perdoado).toBe(1300);
  });

  it("perdoar a renovação não faz a previsão do mesmo mês voltar", () => {
    expect(r.previsoes.some((p) => p.servico.chave === "plano" && p.competencia === "2026-11")).toBe(false);
  });

  it("no portal o rótulo é Dispensado (sem termo interno)", () => {
    expect(ROTULO_DA_SITUACAO_NO_PORTAL.perdoado).toBe("Dispensado");
  });
});

describe("histórico e filtros", () => {
  const r = resumo();
  it("filtra por situação, grupo, serviço e competência", () => {
    expect(filtrarHistorico(r.titulos, { situacao: "atrasados" }).map((t) => t.id).sort()).toEqual(["i1", "r_dec", "r_nov", "x2_saldo"]);
    expect(filtrarHistorico(r.titulos, { grupo: "adicional" }).map((t) => t.id)).toEqual(["x1_dec", "x1_nov"]);
    expect(filtrarHistorico(r.titulos, { servico: "extra:X2" }).map((t) => t.id).sort()).toEqual(["x2_parcial", "x2_saldo"]);
    expect(filtrarHistorico(r.titulos, { de: "2026-12", ate: "2026-12" }).map((t) => t.id).sort()).toEqual(["r_dec", "x1_dec"]);
    expect(filtrarHistorico(r.titulos, { situacao: "pagos" }).map((t) => t.id).sort()).toEqual(["i0", "r_oct", "x1_nov", "x2_parcial"]);
  });

  it("ordena do mais recente ao mais antigo", () => {
    const h = filtrarHistorico(r.titulos, {});
    for (let k = 1; k < h.length; k++) expect(h[k - 1].vencimento >= h[k].vencimento).toBe(true);
  });
});
