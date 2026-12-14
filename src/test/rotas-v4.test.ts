import { describe, expect, it } from "vitest";
import {
  CHAVE_ROTA_V4,
  CHAVE_ROTA_V4_EMPRESA,
  CHAVE_ROTA_V4_NECESSIDADE,
  CHAVE_ROTA_V4_ULTIMA,
  CHAVE_ROTA_V4_ULTIMA_EM,
  DECIDE_EXCECOES_V4,
  FILA_UNICA_V4,
  JORNADAS_V4,
  OFERTAS_V4,
  REGRA_DE_PAGAMENTO_V4,
  ROTAS_V4,
  VERSAO_ROTAS_V4,
  baixaAutorizadaV4,
  chaveDaConfirmacaoV4,
  classificarEntradaV4,
  contratoAssinadoV4,
  empresaNormalizada,
  lerMarcadorV4,
  marcadorDoLead,
  mesmaIdentidadeV4,
  montarMarcadorV4,
  necessidadeNormalizada,
  pagamentoConfirmadoV4,
  qualificacaoComRotaV4,
  qualificacaoDoRetorno,
  rotaV4,
  rotuloDoPrecoV4,
  situacaoDoPagamentoV4,
} from "@/lib/comercial/rotasV4";
import { ROTULO_DO_PRODUTO } from "@/lib/comercial/produto";

/** 14/12/2026: rotas V4 da agência. Dados 100% sintéticos (nenhum lead, empresa ou valor real). */

const AGORA = new Date("2026-12-14T15:00:00Z");
const CODIGOS_LEGADOS = Object.keys(ROTULO_DO_PRODUTO);

type LeadSintetico = {
  id: string;
  name: string;
  company: string | null;
  campaign_id: string | null;
  produto_slug: string | null;
  monthly_value: number;
  owner_id: string | null;
  agente_slug: string | null;
  qualificacao: Record<string, string>;
};

/** 118 leads legados, todos sem campanha, com os 21 códigos de produto (e alguns sem produto). */
function legadosSemCampanha(): LeadSintetico[] {
  return Array.from({ length: 118 }, (_, i) => ({
    id: `legado-${i + 1}`,
    name: `Contato ${i + 1}`,
    company: i % 9 === 0 ? null : `Empresa Sintética ${i + 1}`,
    campaign_id: null,
    produto_slug: i % 10 === 0 ? null : CODIGOS_LEGADOS[i % CODIGOS_LEGADOS.length],
    monthly_value: (i % 5) * 100,
    owner_id: i % 2 ? "dono-x" : null,
    agente_slug: i % 3 ? "mercurio" : null,
    qualificacao: i % 4 ? { problema: `dor ${i}`, oferta: "algo antigo" } : {},
  }));
}

const leadV4 = (id: string, company: string, rota: string, necessidade: string, extra: Partial<LeadSintetico> = {}): LeadSintetico => ({
  id,
  name: `Pessoa ${id}`,
  company,
  campaign_id: null,
  produto_slug: null,
  monthly_value: 0,
  owner_id: null,
  agente_slug: null,
  qualificacao: qualificacaoComRotaV4({}, montarMarcadorV4(rota, "indicacao", new Date("2026-12-01T12:00:00Z"))!, {
    empresa: empresaNormalizada(company),
    necessidade: necessidadeNormalizada(necessidade),
  }),
  ...extra,
});

describe("catálogo V4: 6 ofertas, 12 ângulos, 3 jornadas", () => {
  it("tem 6 ofertas com 2 ângulos cada e 12 rotas únicas", () => {
    expect(OFERTAS_V4.map((o) => o.id)).toEqual(["intelligence", "growth", "performance", "black", "sites", "sistemas"]);
    for (const o of OFERTAS_V4) expect(o.angulos).toHaveLength(2);
    expect(ROTAS_V4).toHaveLength(12);
    expect(new Set(ROTAS_V4.map((r) => r.id)).size).toBe(12);
    expect(ROTAS_V4.map((r) => r.id)).toEqual([
      "intelligence.verba", "intelligence.concorrencia",
      "growth.cobranca", "growth.improviso",
      "performance.desconto", "performance.curiosos",
      "black.direcao", "black.prioridade",
      "sites.destino", "sites.comparacao",
      "sistemas.retrabalho", "sistemas.aplicativo",
    ]);
  });

  it("cada rota cai na jornada certa e as jornadas têm as etapas na ordem", () => {
    const jornadaDe = Object.fromEntries(ROTAS_V4.map((r) => [r.id, r.jornada]));
    expect(jornadaDe["intelligence.verba"]).toBe("diagnostico");
    for (const id of ["growth.cobranca", "performance.curiosos", "black.prioridade"]) expect(jornadaDe[id]).toBe("recorrencia");
    for (const id of ["sites.destino", "sistemas.aplicativo"]) expect(jornadaDe[id]).toBe("projeto");
    expect(JORNADAS_V4.diagnostico.etapas).toHaveLength(7);
    expect(JORNADAS_V4.recorrencia.etapas).toHaveLength(10);
    expect(JORNADAS_V4.projeto.etapas).toHaveLength(8);
    expect(JORNADAS_V4.recorrencia.etapas.indexOf("capacidade validada")).toBeLessThan(JORNADAS_V4.recorrencia.etapas.indexOf("proposta"));
    expect(JORNADAS_V4.recorrencia.etapas.indexOf("cobrança")).toBeLessThan(JORNADAS_V4.recorrencia.etapas.indexOf("pagamento"));
  });

  it("preço nunca adivinhado: 997/2490/4990 fixos, Intelligence a definir pelo Almir, Tech sob orçamento separado", () => {
    const preco = Object.fromEntries(OFERTAS_V4.map((o) => [o.id, o.preco]));
    expect(preco.growth).toMatchObject({ tipo: "fixo", valor: 997 });
    expect(preco.performance).toMatchObject({ tipo: "fixo", valor: 2490 });
    expect(preco.black).toMatchObject({ tipo: "fixo", valor: 4990 });
    expect(preco.intelligence).toMatchObject({ tipo: "a_definir", decide: "Almir" });
    expect(preco.sites).toMatchObject({ tipo: "orcamento" });
    expect(preco.sistemas).toMatchObject({ tipo: "orcamento" });
    for (const id of ["intelligence", "sites", "sistemas"] as const) {
      expect(preco[id]).not.toHaveProperty("valor");
      expect(rotuloDoPrecoV4(id)).not.toMatch(/\d/);
    }
    expect(rotuloDoPrecoV4("growth")).toBe("R$ 997");
  });

  it("não carrega copy nem textos internos dos insumos (só ids e rótulos curtos)", () => {
    const tudo = JSON.stringify({ OFERTAS_V4, ROTAS_V4 });
    for (const proibido of [".html", "Quero ", "gancho", "criterio", "insumos", "contexto", "Se já sabe", "verba de anúncios separada"]) expect(tudo).not.toContain(proibido);
  });
});

describe("marcador versionado: origem + rota + vigência", () => {
  it("as 12 rotas gravam e leem de volta (ida e volta), com a versão e a origem", () => {
    for (const r of ROTAS_V4) {
      const m = montarMarcadorV4(r.id, "indicacao", AGORA)!;
      expect(m.startsWith(`${VERSAO_ROTAS_V4}|`)).toBe(true);
      expect(lerMarcadorV4(m)).toEqual({ versao: VERSAO_ROTAS_V4, origem: "indicacao", rota: r.id, oferta: r.oferta, angulo: r.angulo, jornada: r.jornada, vigencia: "2026-12-14" });
    }
  });

  it("a vigência é o dia em São Paulo (23h de SP ainda é o mesmo dia)", () => {
    expect(lerMarcadorV4(montarMarcadorV4("growth.cobranca", "manual", new Date("2026-12-15T02:30:00Z")))!.vigencia).toBe("2026-12-14");
  });

  it("origem vazia vira manual e é limpa; rota desconhecida não gera marcador", () => {
    expect(lerMarcadorV4(montarMarcadorV4("black.direcao", "", AGORA))!.origem).toBe("manual");
    expect(lerMarcadorV4(montarMarcadorV4("black.direcao", "Tráfego Pago|x=1", AGORA))!.origem).toBe("trfegopagox1");
    expect(montarMarcadorV4("black.inexistente", "manual", AGORA)).toBeNull();
  });

  it("recusa o que não é marcador: lixo, versão errada, jornada trocada e os 21 códigos legados", () => {
    expect(lerMarcadorV4(undefined)).toBeNull();
    expect(lerMarcadorV4("growth.cobranca")).toBeNull();
    expect(lerMarcadorV4("rotas-v3|origem=manual|rota=growth.cobranca|jornada=recorrencia|vigencia=2026-12-14")).toBeNull();
    expect(lerMarcadorV4("rotas-v4/1|origem=manual|rota=growth.cobranca|jornada=projeto|vigencia=2026-12-14")).toBeNull();
    expect(lerMarcadorV4("rotas-v4/1|origem=manual|rota=growth.cobranca|jornada=recorrencia|vigencia=ontem")).toBeNull();
    expect(CODIGOS_LEGADOS).toHaveLength(21);
    for (const codigo of CODIGOS_LEGADOS) {
      expect(rotaV4(codigo)).toBeNull();
      expect(lerMarcadorV4(`rotas-v4/1|origem=manual|rota=${codigo}|jornada=recorrencia|vigencia=2026-12-14`)).toBeNull();
    }
  });

  it("uma versão futura do catálogo continua legível se a rota existir", () => {
    expect(lerMarcadorV4("rotas-v4/2|origem=site|rota=sites.destino|jornada=projeto|vigencia=2027-01-02")!.versao).toBe("rotas-v4/2");
  });
});

describe("seleção versionada × 118 legados sem campanha", () => {
  it("nenhum dos 118 legados é lido como rota V4, e classificar não altera nenhum deles", () => {
    const legados = legadosSemCampanha();
    expect(legados).toHaveLength(118);
    expect(legados.every((l) => l.campaign_id === null)).toBe(true);
    expect(new Set(legados.map((l) => l.produto_slug).filter(Boolean)).size).toBe(21);
    const antes = JSON.stringify(legados);
    for (const l of legados) expect(marcadorDoLead(l)).toBeNull();
    for (const r of ROTAS_V4) classificarEntradaV4({ company: "Empresa Nova Sintética", necessidade: "atraso no recebimento", rota: r.id }, legados);
    expect(JSON.stringify(legados)).toBe(antes);
  });

  it("empresa nova com necessidade explícita entra como nova nas 12 rotas, com as chaves normalizadas", () => {
    const legados = legadosSemCampanha();
    for (const r of ROTAS_V4) {
      expect(classificarEntradaV4({ company: "Empresa Nova Sintética", necessidade: "  Atraso no RECEBIMENTO! ", rota: r.id }, legados)).toEqual({
        tipo: "nova",
        empresa: "empresa nova sintetica",
        necessidade: "atraso no recebimento",
      });
    }
  });

  it("sem empresa, sem necessidade ou necessidade = nome de oferta/ângulo: revisão, nunca nova", () => {
    const c = (company: string | null, necessidade: string | null) => classificarEntradaV4({ company, necessidade, rota: "growth.cobranca" }, []);
    expect(c("  ", "atraso no recebimento")).toEqual({ tipo: "revisao", motivo: "sem_empresa", leads: [] });
    expect(c(null, "atraso no recebimento")).toMatchObject({ tipo: "revisao", motivo: "sem_empresa" });
    expect(c("Empresa Sintética", "")).toMatchObject({ tipo: "revisao", motivo: "sem_necessidade" });
    expect(c("Empresa Sintética", "ok")).toMatchObject({ tipo: "revisao", motivo: "sem_necessidade" });
    for (const oferta of ["Growth", "growth", "Cobrança", "Growth · Cobrança", "Tech · Sites", "Recorrência", "performance"]) {
      expect(c("Empresa Sintética", oferta)).toMatchObject({ tipo: "revisao", motivo: "sem_necessidade" });
    }
    expect(classificarEntradaV4({ company: "Empresa Sintética", necessidade: "atraso", rota: "nao.existe" }, [])).toMatchObject({ tipo: "revisao", motivo: "rota_invalida" });
  });

  it("mesma empresa de um legado sem identidade V4: revisão (nunca funde, nunca cria sozinho)", () => {
    const legados = legadosSemCampanha();
    const c = classificarEntradaV4({ company: "  empresa sintética 5 LTDA. ", necessidade: "atraso no recebimento", rota: "growth.cobranca" }, legados);
    expect(c.tipo).toBe("revisao");
    if (c.tipo === "revisao") {
      expect(c.motivo).toBe("legado");
      expect(c.leads.map((l) => l.id)).toEqual(["legado-5"]);
    }
  });

  it("lead com marcador mas sem empresa/necessidade gravadas conta como legado (revisão)", () => {
    const meio: LeadSintetico = { ...leadV4("meio", "Loja Modelo", "growth.cobranca", "atraso no recebimento"), qualificacao: { [CHAVE_ROTA_V4]: montarMarcadorV4("growth.cobranca", "site", AGORA)! } };
    expect(classificarEntradaV4({ company: "Loja Modelo", necessidade: "atraso no recebimento", rota: "growth.cobranca" }, [meio])).toMatchObject({ tipo: "revisao", motivo: "legado" });
  });

  it("a nova entrada acrescenta marcador e identidade: nada de campaign_id, produto_slug, preço, dono ou fila", () => {
    const base = { problema: "dor sintética", oferta: "texto livre" };
    const marcador = montarMarcadorV4("performance.desconto", "manual", AGORA)!;
    const q = qualificacaoComRotaV4(base, marcador, { empresa: "loja modelo", necessidade: "leads curiosos" });
    expect(q).toEqual({ ...base, [CHAVE_ROTA_V4]: marcador, [CHAVE_ROTA_V4_EMPRESA]: "loja modelo", [CHAVE_ROTA_V4_NECESSIDADE]: "leads curiosos" });
    expect(base).toEqual({ problema: "dor sintética", oferta: "texto livre" });
    for (const proibido of ["campaign_id", "produto_slug", "monthly_value", "owner_id", "agente_slug", "stage"]) expect(q).not.toHaveProperty(proibido);
  });

  it("não sobrescreve marcador nem identidade que já existem (a primeira origem fica)", () => {
    const primeiro = montarMarcadorV4("growth.cobranca", "indicacao", new Date("2026-12-01T12:00:00Z"))!;
    const q = qualificacaoComRotaV4(
      { [CHAVE_ROTA_V4]: primeiro, [CHAVE_ROTA_V4_EMPRESA]: "loja modelo", [CHAVE_ROTA_V4_NECESSIDADE]: "atraso" },
      montarMarcadorV4("black.direcao", "site", AGORA)!,
      { empresa: "outra", necessidade: "outra coisa" },
    );
    expect(q).toMatchObject({ [CHAVE_ROTA_V4]: primeiro, [CHAVE_ROTA_V4_EMPRESA]: "loja modelo", [CHAVE_ROTA_V4_NECESSIDADE]: "atraso" });
  });
});

describe("retorno: mesma empresa + mesma necessidade", () => {
  const legados = legadosSemCampanha();

  it("mesma empresa + mesma necessidade é retorno com qualquer ângulo, oferta ou origem", () => {
    const existente = leadV4("v4-1", "Oficina Fictícia", "growth.cobranca", "Atraso no recebimento");
    for (const rota of ["growth.cobranca", "growth.improviso", "black.direcao", "sites.destino"]) {
      const c = classificarEntradaV4({ company: "OFICINA FICTICIA ME", necessidade: "atraso no recebimento", rota }, [existente]);
      expect(c).toEqual({ tipo: "retorno", lead: existente, empresa: "oficina ficticia", necessidade: "atraso no recebimento" });
    }
  });

  it("necessidades diferentes na mesma oferta são oportunidades distintas: nova", () => {
    const existente = leadV4("v4-1", "Oficina Fictícia", "growth.cobranca", "atraso no recebimento");
    expect(classificarEntradaV4({ company: "Oficina Fictícia", necessidade: "agenda vazia às terças", rota: "growth.cobranca" }, [existente])).toEqual({
      tipo: "nova",
      empresa: "oficina ficticia",
      necessidade: "agenda vazia as tercas",
    });
  });

  it("arquivados e fechados também contam como a mesma oportunidade (nada de duplicar)", () => {
    const arquivado = { ...leadV4("v4-arq", "Oficina Fictícia", "growth.cobranca", "atraso no recebimento"), archived_at: "2026-12-02T10:00:00Z", stage: "perdido" };
    const c = classificarEntradaV4({ company: "Oficina Fictícia", necessidade: "atraso no recebimento", rota: "growth.improviso" }, [arquivado]);
    expect(c).toMatchObject({ tipo: "retorno", lead: { id: "v4-arq" } });
  });

  it("dois negócios com a mesma empresa + necessidade: revisão, sem fundir", () => {
    const a = leadV4("v4-a", "Clínica Teste", "black.direcao", "agenda vazia");
    const b = leadV4("v4-b", "Clínica Teste", "black.prioridade", "agenda vazia");
    const c = classificarEntradaV4({ company: "clínica teste", necessidade: "Agenda vazia", rota: "black.direcao" }, [a, b]);
    expect(c.tipo).toBe("revisao");
    if (c.tipo === "revisao") {
      expect(c.motivo).toBe("varias_correspondencias");
      expect(c.leads.map((l) => l.id).sort()).toEqual(["v4-a", "v4-b"]);
    }
  });

  it("o mesmo lead vindo duas vezes (tela + banco) não vira duas correspondências", () => {
    const a = leadV4("v4-a", "Clínica Teste", "black.direcao", "agenda vazia");
    expect(classificarEntradaV4({ company: "Clínica Teste", necessidade: "agenda vazia", rota: "black.direcao" }, [a, { ...a }])).toMatchObject({ tipo: "retorno", lead: { id: "v4-a" } });
  });

  it("nomes que colidem na mesma chave de empresa: revisão", () => {
    const a = leadV4("v4-a", "Clínica Teste", "black.direcao", "agenda vazia");
    const b = leadV4("v4-b", "Clinica Teste Ltda", "sites.destino", "site lento");
    const c = classificarEntradaV4({ company: "Clínica Teste", necessidade: "agenda vazia", rota: "black.direcao" }, [a, b]);
    expect(c).toMatchObject({ tipo: "revisao", motivo: "nomes_colidentes" });
  });

  it("um V4 da mesma necessidade + legado da mesma empresa: revisão (o legado não é tocado nem fundido)", () => {
    const v4 = leadV4("v4-1", "Loja Modelo", "sistemas.retrabalho", "retrabalho na planilha");
    const antigo: LeadSintetico = { ...legados[1], id: "antigo", company: "Loja Modelo" };
    const antes = JSON.stringify(antigo);
    expect(classificarEntradaV4({ company: "Loja Modelo", necessidade: "retrabalho na planilha", rota: "sistemas.aplicativo" }, [antigo, v4])).toMatchObject({ tipo: "revisao", motivo: "legado" });
    expect(JSON.stringify(antigo)).toBe(antes);
  });

  it("confirmação amarrada ao lead e à identidade: muda empresa ou necessidade, deixa de valer", () => {
    const k = chaveDaConfirmacaoV4("v4-1", "oficina ficticia", "atraso no recebimento");
    expect(k).not.toBe(chaveDaConfirmacaoV4("v4-1", "oficina ficticia", "agenda vazia"));
    expect(k).not.toBe(chaveDaConfirmacaoV4("v4-1", "outra oficina", "atraso no recebimento"));
    expect(k).not.toBe(chaveDaConfirmacaoV4("v4-2", "oficina ficticia", "atraso no recebimento"));
  });

  it("reconferência da identidade antes de gravar o retorno", () => {
    const l = leadV4("v4-1", "Oficina Fictícia", "growth.cobranca", "atraso no recebimento");
    expect(mesmaIdentidadeV4(l, { empresa: "oficina ficticia", necessidade: "atraso no recebimento" })).toBe(true);
    expect(mesmaIdentidadeV4(l, { empresa: "oficina ficticia", necessidade: "agenda vazia" })).toBe(false);
    expect(mesmaIdentidadeV4({ id: "legado", company: "Oficina Fictícia", qualificacao: { problema: "x" } }, { empresa: "oficina ficticia", necessidade: "atraso no recebimento" })).toBe(false);
  });

  it("o registro do retorno preserva origem, identidade e o resto do jsonb, e grava o horário ISO", () => {
    const primeiro = montarMarcadorV4("growth.cobranca", "indicacao", new Date("2026-12-01T12:00:00Z"))!;
    const novo = montarMarcadorV4("growth.improviso", "site", AGORA)!;
    const atual = { [CHAVE_ROTA_V4]: primeiro, [CHAVE_ROTA_V4_EMPRESA]: "oficina ficticia", [CHAVE_ROTA_V4_NECESSIDADE]: "atraso no recebimento", problema: "dor", quiz: { respostas: [1, 2] } };
    const q = qualificacaoDoRetorno(atual, novo, AGORA);
    expect(q[CHAVE_ROTA_V4]).toBe(primeiro);
    expect(q[CHAVE_ROTA_V4_EMPRESA]).toBe("oficina ficticia");
    expect(q[CHAVE_ROTA_V4_NECESSIDADE]).toBe("atraso no recebimento");
    expect(q[CHAVE_ROTA_V4_ULTIMA]).toBe(novo);
    expect(q[CHAVE_ROTA_V4_ULTIMA_EM]).toBe("2026-12-14T15:00:00.000Z");
    expect(q.quiz).toEqual({ respostas: [1, 2] });
    expect(atual).not.toHaveProperty(CHAVE_ROTA_V4_ULTIMA);
    expect(lerMarcadorV4(q[CHAVE_ROTA_V4])!.origem).toBe("indicacao");
  });

  it("necessidade normalizada: acento, caixa e pontuação não separam; catálogo não vale", () => {
    expect(necessidadeNormalizada("Atraso no RECEBIMENTO!")).toBe(necessidadeNormalizada("atraso no recebimento"));
    expect(necessidadeNormalizada("Black")).toBe("");
    expect(necessidadeNormalizada(null)).toBe("");
  });

  it("normaliza a empresa sem fundir nomes diferentes", () => {
    expect(empresaNormalizada("Padaria São João Ltda.")).toBe(empresaNormalizada("padaria sao joao"));
    expect(empresaNormalizada("Padaria São João")).not.toBe(empresaNormalizada("Padaria São José"));
    expect(empresaNormalizada(null)).toBe("");
  });
});

describe("regras da casa", () => {
  const ASSINADO = { admin_signed_at: "2026-12-10T12:00:00Z", client_signed_at: "2026-12-11T12:00:00Z" };

  it("contrato só vale com admin_signed_at E client_signed_at", () => {
    expect(contratoAssinadoV4(ASSINADO)).toBe(true);
    expect(contratoAssinadoV4({ admin_signed_at: ASSINADO.admin_signed_at, client_signed_at: null })).toBe(false);
    expect(contratoAssinadoV4({ admin_signed_at: null, client_signed_at: ASSINADO.client_signed_at })).toBe(false);
    expect(contratoAssinadoV4({ admin_signed_at: "", client_signed_at: "x" })).toBe(false);
    expect(contratoAssinadoV4(null)).toBe(false);
  });

  it("contrato assinado não comprova pagamento; Saldo sozinho também não", () => {
    expect(pagamentoConfirmadoV4({ contrato: ASSINADO, fluxo: { tipo: "outro", gateway: "asaas" } })).toBe(false);
    expect(pagamentoConfirmadoV4({ contrato: ASSINADO, fluxo: { tipo: "repasse" }, saldoConfere: true })).toBe(false);
    expect(situacaoDoPagamentoV4({ fluxo: { tipo: "outro" }, saldoConfere: true })).toBe("sem_baixa");
  });

  it("repasse: baixa só pelo Asaas (Almir ou outro gateway não valem)", () => {
    expect(baixaAutorizadaV4({ tipo: "repasse" }, { por: "gateway", gateway: "Asaas" })).toBe(true);
    expect(baixaAutorizadaV4({ tipo: "repasse" }, { por: "almir" })).toBe(false);
    expect(baixaAutorizadaV4({ tipo: "repasse" }, { por: "gateway", gateway: "stripe" })).toBe(false);
    expect(situacaoDoPagamentoV4({ fluxo: { tipo: "repasse" }, baixa: { por: "almir" }, saldoConfere: true })).toBe("baixa_nao_autorizada");
  });

  it("outros fluxos: baixa pelo Almir ou pelo gateway aplicável ao fluxo", () => {
    expect(baixaAutorizadaV4({ tipo: "outro" }, { por: "almir" })).toBe(true);
    expect(baixaAutorizadaV4({ tipo: "outro", gateway: "asaas" }, { por: "gateway", gateway: "asaas" })).toBe(true);
    expect(baixaAutorizadaV4({ tipo: "outro", gateway: "asaas" }, { por: "gateway", gateway: "stripe" })).toBe(false);
    expect(baixaAutorizadaV4({ tipo: "outro" }, { por: "gateway", gateway: "asaas" })).toBe(false);
    expect(baixaAutorizadaV4({ tipo: "outro" }, null)).toBe(false);
  });

  it("baixa válida sem conferência = recebido pendente de conferência; com Saldo conferindo = confirmado", () => {
    const repasse = { fluxo: { tipo: "repasse" } as const, baixa: { por: "gateway", gateway: "asaas" } as const };
    expect(situacaoDoPagamentoV4(repasse)).toBe("recebido_pendente_conferencia");
    expect(situacaoDoPagamentoV4({ ...repasse, saldoConfere: false })).toBe("recebido_pendente_conferencia");
    expect(pagamentoConfirmadoV4(repasse)).toBe(false);
    expect(pagamentoConfirmadoV4({ ...repasse, saldoConfere: true })).toBe(true);
    expect(pagamentoConfirmadoV4({ fluxo: { tipo: "outro" }, baixa: { por: "almir" }, saldoConfere: true })).toBe(true);
  });

  it("a UI informativa diz a regra sem prometer baixa, liberação ou desconto", () => {
    expect(REGRA_DE_PAGAMENTO_V4).toMatch(/duas assinaturas/);
    expect(REGRA_DE_PAGAMENTO_V4).toMatch(/Repasse: baixa só pelo Asaas/);
    expect(REGRA_DE_PAGAMENTO_V4).toMatch(/não dá baixa nem libera/);
    expect(REGRA_DE_PAGAMENTO_V4).toMatch(/pendente de conferência/);
    expect(REGRA_DE_PAGAMENTO_V4).toMatch(/Almir decide caso a caso/);
  });

  it("fila única Rafael/Mercúrio e exceções decididas pelo Almir", () => {
    expect(FILA_UNICA_V4).toBe("rafael-mercurio");
    expect(DECIDE_EXCECOES_V4).toBe("Almir");
  });
});
