import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import {
  conhecidoDosAnuncios,
  formatarOuSemDado,
  maiorOuNulo,
  serieCompleta,
  somaCompletaOuNulo,
} from "@/lib/metricasSemDado";
import Consulta, { saldoDesconhecido } from "@/components/financeiro/ConsultaCompetencias";
import { SEM_DADO } from "@/lib/semDado";

afterEach(cleanup);

describe("Onde Estamos e detalhe do relatório: série, máximo e totais", () => {
  it("série completa preserva zero real e números em texto", () => {
    expect(serieCompleta([0, "12", 3])).toEqual([0, 12, 3]);
  });
  it("ponto ausente, vazio ou ilegível derruba a série (sem queda falsa a 0)", () => {
    for (const ruim of [null, undefined, "", "abc", NaN]) expect(serieCompleta([5, ruim, 7])).toBeNull();
  });
  it("máximo ignora ausência, mantém piso 1 e devolve null sem nenhum dado", () => {
    expect(maiorOuNulo([null, 40, undefined, 10])).toBe(40);
    expect(maiorOuNulo([0, 0])).toBe(1);
    expect(maiorOuNulo([null, undefined])).toBeNull();
  });
  it("total de coluna: completo soma, inclusive zeros; incompleto ou vazio é desconhecido", () => {
    expect(somaCompletaOuNulo([0, 0])).toBe(0);
    expect(somaCompletaOuNulo([10, "5"])).toBe(15);
    expect(somaCompletaOuNulo([10, null])).toBeNull();
    expect(somaCompletaOuNulo([])).toBeNull();
  });
  it("formatação: zero é número, ausência é 'sem dado'", () => {
    const f = (n: number) => n.toLocaleString("pt-BR");
    expect(formatarOuSemDado(0, f)).toBe("0");
    expect(formatarOuSemDado(1200, f)).toBe("1.200");
    expect(formatarOuSemDado(null, f)).toBe(SEM_DADO);
    expect(formatarOuSemDado(undefined, f)).toBe(SEM_DADO);
  });
});

describe("Campanhas ao vivo: o que é conhecido", () => {
  it("dados válidos (inclusive gasto e alcance zero) são conhecidos", () => {
    const r = conhecidoDosAnuncios([
      { campaign_id: "c1", spend: 0, reach: 0 },
      { campaign_id: "c1", spend: "10.5", reach: 100 },
      { campaign_id: "c2", spend: 3, reach: 5 },
    ]);
    expect(r.investidoConhecido).toBe(true);
    expect(r.alcanceConhecido).toBe(true);
  });
  it("um dia sem gasto torna o investido da campanha e da carteira desconhecido", () => {
    const r = conhecidoDosAnuncios([
      { campaign_id: "c1", spend: 10, reach: 1 },
      { campaign_id: "c1", spend: null, reach: 2 },
      { campaign_id: "c2", spend: 3, reach: 5 },
    ]);
    expect(r.porCampanha.get("c1")?.investidoConhecido).toBe(false);
    expect(r.porCampanha.get("c2")?.investidoConhecido).toBe(true);
    expect(r.investidoConhecido).toBe(false);
  });
  it("campanha sem nenhum alcance real deixa o alcance da carteira desconhecido; um dia real basta", () => {
    const r = conhecidoDosAnuncios([
      { campaign_id: "c1", spend: 1, reach: null },
      { campaign_id: "c1", spend: 1, reach: 80 },
      { campaign_id: "c2", spend: 1, reach: undefined },
    ]);
    expect(r.porCampanha.get("c1")?.alcanceConhecido).toBe(true);
    expect(r.alcanceConhecido).toBe(false);
  });
  it("sem linhas (erro ou ausência) nada é conhecido", () => {
    const r = conhecidoDosAnuncios([]);
    expect(r.investidoConhecido).toBe(false);
    expect(r.alcanceConhecido).toBe(false);
  });
});

describe("ConsultaCompetencias: saldo sem valor não some nem vira zero", () => {
  it("regra pura", () => {
    expect(saldoDesconhecido({ status: "pending", amount: null }, false)).toBe(true);
    expect(saldoDesconhecido({ status: "pending", amount: 0 }, false)).toBe(false);
    expect(saldoDesconhecido({ status: "paid", amount: null }, false)).toBe(false);
    expect(saldoDesconhecido({ status: "partial", amount: 100, paid_amount: null }, true)).toBe(true);
    expect(saldoDesconhecido({ status: "partial", amount: 100, paid_amount: 0 }, true)).toBe(false);
    // Em billing a parcial não deve nada (o saldo mora no sucessor): não é desconhecida.
    expect(saldoDesconhecido({ status: "partial", amount: null }, false)).toBe(false);
    expect(saldoDesconhecido({ status: "pending", amount: 50, paid_amount: null }, true)).toBe(false);
  });

  const base = { client_id: "a", client: { company_name: "Exemplo A" }, due_date: "2026-12-10", status: "pending", type: "renewal" };
  const abrir = () => fireEvent.click(screen.getByText("Saldos por competência"));

  it("cobrança em aberto sem valor aparece como 'sem dado' e o total vencido fica 'sem dado'", () => {
    const contas = [
      { ...base, id: "1", amount: 200, description: "Plano" },
      { ...base, id: "2", amount: null as unknown as number, description: "Sem valor" },
    ];
    render(<Consulta contas={contas} projetos={[]} hoje="2026-12-16" titular="a" />);
    abrir();
    expect(screen.getByText(/Sem valor · Vencido/)).toBeTruthy();
    expect(screen.getAllByText(SEM_DADO).length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByText(/R\$\s*200,00/)).toBeTruthy(); // a linha válida segue exata
  });

  it("parcela parcial sem o pago mostra 'sem dado' em vez do valor cheio", () => {
    const projetos = [{ client_id: "a", project: { name: "Site" }, installments: [
      { id: "p1", amount: 300, paid_amount: null, status: "partial", due_date: "2026-12-20", description: "Parcela" },
    ] }];
    render(<Consulta contas={[]} projetos={projetos} hoje="2026-12-16" titular="a" />);
    abrir();
    expect(screen.queryByText(/R\$\s*300,00/)).toBeNull();
    expect(screen.getAllByText(SEM_DADO).length).toBeGreaterThanOrEqual(2);
  });

  it("zero real e lista vazia continuam R$ 0,00", () => {
    const contas = [{ ...base, id: "1", amount: 100, paid_amount: 100, description: "Quitada" }];
    render(<Consulta contas={contas} projetos={[]} hoje="2026-12-16" titular="a" />);
    abrir();
    expect(screen.getAllByText(/R\$\s*0,00/).length).toBe(3);
    expect(screen.queryByText(SEM_DADO)).toBeNull();
    expect(screen.getByText("Nenhum saldo nos lançamentos filtrados.")).toBeTruthy();
  });
});
