import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Lead } from "@/lib/comercial";
import {
  CHAVE_ROTA_V4,
  CHAVE_ROTA_V4_EMPRESA,
  CHAVE_ROTA_V4_NECESSIDADE,
  empresaNormalizada,
  lerMarcadorV4,
  montarMarcadorV4,
  necessidadeNormalizada,
  qualificacaoComRotaV4,
} from "@/lib/comercial/rotasV4";

/**
 * 14/12/2026: Novo lead no Comercial da agência com rota V4. Marcador interno na qualificação,
 * retorno sem duplicar, ambiguidade sem fundir, e campaign_id/produto_slug/preço/fila intocados.
 * Tudo sintético.
 */

const estado = vi.hoisted(() => ({ salvar: vi.fn(), retorno: vi.fn(), anotar: vi.fn(), candidatos: vi.fn(), sucesso: vi.fn(), erro: vi.fn() }));

vi.mock("sonner", () => ({ toast: { success: estado.sucesso, error: estado.erro, info: vi.fn(), warning: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => {
  const q: Record<string, unknown> = {};
  const vazio = () => q;
  Object.assign(q, {
    select: vazio, eq: vazio, is: vazio, not: vazio, in: vazio, order: vazio, limit: vazio, gte: vazio, lt: vazio,
    maybeSingle: () => Promise.resolve({ data: null, error: null }),
    then: (ok: (r: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(ok),
  });
  return { supabase: { from: () => q, auth: { getUser: () => Promise.resolve({ data: { user: { id: "u1" } } }) } } };
});
vi.mock("@/lib/comercial", async (original) => ({
  ...(await original<typeof import("@/lib/comercial")>()),
  salvarLead: estado.salvar,
  registrarRetornoV4: estado.retorno,
  buscarCandidatosV4: estado.candidatos,
  anotarNoLead: estado.anotar,
}));
vi.mock("@/components/comercial/AtividadesDoLead", () => ({ default: () => null }));
vi.mock("@/hooks/useFinanceV2", async (original) => ({ ...(await original<typeof import("@/hooks/useFinanceV2")>()), useFinancePlans: () => ({ data: [] }) }));

import { EditorDeLead } from "@/pages/AdminComercial";

afterEach(cleanup);
beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  estado.salvar.mockResolvedValue("novo-id");
  estado.retorno.mockResolvedValue(true);
  estado.anotar.mockResolvedValue(true);
  estado.candidatos.mockResolvedValue([]);
});

/** Lead V4 sintético com identidade gravada (empresa + necessidade normalizadas). */
const comIdentidade = (rota: string, company: string, necessidade: string) =>
  qualificacaoComRotaV4({}, montarMarcadorV4(rota, "indicacao", new Date("2026-12-01T12:00:00Z"))!, {
    empresa: empresaNormalizada(company),
    necessidade: necessidadeNormalizada(necessidade),
  });

const lead = (p: Partial<Lead>): Lead => ({
  id: "x", name: "Contato Sintético", company: null, email: null, whatsapp: null, origin: "manual", campaign_id: null,
  quiz_submission_id: null, stage: "novo", monthly_value: 0, one_off_value: 0, owner_id: null, next_action: null,
  next_action_at: null, notes: null, lost_reason: null, won_client_id: null, closed_at: null, created_at: "2026-12-01T12:00:00Z",
  expected_close_date: null, organization_id: null, contact_id: null, classe: null, qualificacao: {}, ...p,
}) as Lead;

function abrir(leads: Lead[]) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <EditorDeLead lead={null} leads={leads} campanhas={[]} equipe={[]} empresas={[]} atividades={[]} eventos={[]} onFechar={() => {}} onSalvo={() => Promise.resolve()} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function preencher(nome: string, empresa: string, rota: string, necessidade = "") {
  const [campoNome, campoEmpresa] = Array.from(document.querySelectorAll("input")) as HTMLInputElement[];
  fireEvent.change(campoNome, { target: { value: nome } });
  fireEvent.change(campoEmpresa, { target: { value: empresa } });
  fireEvent.change(document.querySelector("[data-seletor-rota-v4]") as HTMLSelectElement, { target: { value: rota } });
  if (necessidade) fireEvent.change(document.querySelector("[data-necessidade-v4]") as HTMLInputElement, { target: { value: necessidade } });
}

const criar = () => fireEvent.click(screen.getByRole("button", { name: "Criar lead" }));

describe("Novo lead da agência com rota V4", () => {
  it("oferece as 12 rotas e grava marcador + identidade, sem campanha, produto, preço ou fila", async () => {
    abrir([]);
    const opcoes = Array.from((document.querySelector("[data-seletor-rota-v4]") as HTMLSelectElement).options).map((o) => o.value).filter(Boolean);
    expect(opcoes).toHaveLength(12);
    preencher("Contato Sintético", "Empresa Nova Sintética", "black.prioridade", "Falta de direção no time");
    expect(document.querySelector("[data-regra-pagamento-v4]")!.textContent).toMatch(/Asaas/);
    criar();
    await waitFor(() => expect(estado.salvar).toHaveBeenCalledTimes(1));
    const corpo = estado.salvar.mock.calls[0][0];
    const marcador = lerMarcadorV4(corpo.qualificacao[CHAVE_ROTA_V4])!;
    expect(marcador).toMatchObject({ rota: "black.prioridade", oferta: "black", jornada: "recorrencia", origem: "manual" });
    expect(marcador.vigencia).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(corpo.qualificacao[CHAVE_ROTA_V4_EMPRESA]).toBe("empresa nova sintetica");
    expect(corpo.qualificacao[CHAVE_ROTA_V4_NECESSIDADE]).toBe("falta de direcao no time");
    expect(estado.candidatos).toHaveBeenCalledWith("empresa nova sintetica");
    expect(corpo.campaign_id).toBeNull();
    expect(corpo).not.toHaveProperty("produto_slug");
    expect(corpo).not.toHaveProperty("agente_slug");
    expect(corpo.monthly_value).toBe(0);
    expect(corpo.one_off_value).toBe(0);
    expect(corpo.owner_id).toBeNull();
    expect(corpo.stage).toBe("novo");
    expect(corpo).not.toHaveProperty("rota_v4");
    expect(estado.retorno).not.toHaveBeenCalled();
  });

  it("sem rota, o Novo lead grava como antes (sem marcador)", async () => {
    abrir([]);
    const [campoNome] = Array.from(document.querySelectorAll("input")) as HTMLInputElement[];
    fireEvent.change(campoNome, { target: { value: "Contato Sintético" } });
    fireEvent.click(screen.getByRole("button", { name: "Criar lead" }));
    await waitFor(() => expect(estado.salvar).toHaveBeenCalledTimes(1));
    expect(estado.salvar.mock.calls[0][0].qualificacao).not.toHaveProperty(CHAVE_ROTA_V4);
  });

  it("sem necessidade explícita (ou só o nome da oferta): revisão, nada é criado", async () => {
    abrir([]);
    preencher("Contato Sintético", "Empresa Nova Sintética", "growth.cobranca");
    expect(document.querySelector('[data-revisao-v4="sem_necessidade"]')).not.toBeNull();
    criar();
    await waitFor(() => expect(estado.erro).toHaveBeenCalled());
    fireEvent.change(document.querySelector("[data-necessidade-v4]") as HTMLInputElement, { target: { value: "Growth" } });
    criar();
    await waitFor(() => expect(estado.erro).toHaveBeenCalledTimes(2));
    expect(estado.salvar).not.toHaveBeenCalled();
  });

  it("sem empresa: revisão, nunca lead novo", async () => {
    abrir([]);
    preencher("Contato Sintético", "", "growth.cobranca", "atraso no recebimento");
    expect(document.querySelector('[data-revisao-v4="sem_empresa"]')).not.toBeNull();
    criar();
    await waitFor(() => expect(estado.erro).toHaveBeenCalled());
    expect(estado.salvar).not.toHaveBeenCalled();
  });

  it("retorno só com confirmação explícita do lead identificado; outra oferta, mesma necessidade", async () => {
    const existente = lead({ id: "v4-1", name: "Pessoa Sintética", company: "Oficina Fictícia", stage: "ganho", qualificacao: comIdentidade("growth.cobranca", "Oficina Fictícia", "atraso no recebimento") as never });
    abrir([existente]);
    preencher("Contato Sintético", "Oficina Ficticia Ltda", "black.direcao", "Atraso no recebimento");
    const aviso = document.querySelector("[data-retorno-v4]")!;
    expect(aviso.getAttribute("data-retorno-v4")).toBe("v4-1");
    expect(aviso.textContent).toContain("v4-1");
    expect(aviso.textContent).toContain("Pessoa Sintética");
    criar();
    await waitFor(() => expect(estado.erro).toHaveBeenCalled());
    expect(estado.retorno).not.toHaveBeenCalled();
    expect(estado.salvar).not.toHaveBeenCalled();
    fireEvent.click(document.querySelector("[data-confirmar-retorno-v4]") as HTMLInputElement);
    criar();
    await waitFor(() => expect(estado.retorno).toHaveBeenCalledTimes(1));
    const [id, marcador, identidade] = estado.retorno.mock.calls[0];
    expect(id).toBe("v4-1");
    expect(lerMarcadorV4(marcador)!.rota).toBe("black.direcao");
    expect(identidade).toEqual({ empresa: "oficina ficticia", necessidade: "atraso no recebimento" });
    expect(estado.salvar).not.toHaveBeenCalled();
    expect(estado.anotar).toHaveBeenCalledWith("v4-1", expect.stringContaining("Origem e oportunidade preservadas"));
  });

  it("mudar a necessidade ou a empresa desfaz a confirmação", async () => {
    const existente = lead({ id: "v4-1", company: "Oficina Fictícia", qualificacao: comIdentidade("growth.cobranca", "Oficina Fictícia", "atraso no recebimento") as never });
    abrir([existente]);
    preencher("Contato Sintético", "Oficina Fictícia", "growth.improviso", "atraso no recebimento");
    const caixa = () => document.querySelector("[data-confirmar-retorno-v4]") as HTMLInputElement;
    fireEvent.click(caixa());
    expect(caixa().checked).toBe(true);
    fireEvent.change(document.querySelector("[data-necessidade-v4]") as HTMLInputElement, { target: { value: "atraso no recebimento!" } });
    expect(caixa().checked).toBe(false);
    fireEvent.click(caixa());
    const campoEmpresa = (Array.from(document.querySelectorAll("input")) as HTMLInputElement[])[1];
    fireEvent.change(campoEmpresa, { target: { value: "Oficina Fictícia Ltda" } });
    expect(caixa().checked).toBe(false);
    criar();
    await waitFor(() => expect(estado.erro).toHaveBeenCalled());
    expect(estado.retorno).not.toHaveBeenCalled();
  });

  it("retorno recusado na gravação (disputa ou identidade mudou): avisa, não cria e desfaz a confirmação", async () => {
    estado.retorno.mockResolvedValue(false);
    const existente = lead({ id: "v4-1", company: "Oficina Fictícia", qualificacao: comIdentidade("growth.cobranca", "Oficina Fictícia", "atraso no recebimento") as never });
    abrir([existente]);
    preencher("Contato Sintético", "Oficina Fictícia", "growth.improviso", "atraso no recebimento");
    fireEvent.click(document.querySelector("[data-confirmar-retorno-v4]") as HTMLInputElement);
    criar();
    await waitFor(() => expect(estado.erro).toHaveBeenCalled());
    expect(estado.salvar).not.toHaveBeenCalled();
    expect(estado.anotar).not.toHaveBeenCalled();
    await waitFor(() => expect((document.querySelector("[data-confirmar-retorno-v4]") as HTMLInputElement).checked).toBe(false));
  });

  it("arquivado só no banco (fora da lista da tela) também é retorno, nunca lead novo", async () => {
    estado.candidatos.mockResolvedValue([
      { id: "arq-1", name: "Pessoa Arquivada", company: "Loja Modelo", stage: "perdido", archived_at: "2026-12-02T10:00:00Z", qualificacao: comIdentidade("sites.destino", "Loja Modelo", "site lento") },
    ]);
    abrir([]);
    preencher("Contato Sintético", "Loja Modelo", "sites.comparacao", "site lento");
    await waitFor(() => expect(document.querySelector("[data-retorno-v4]")?.getAttribute("data-retorno-v4")).toBe("arq-1"));
    expect(document.querySelector("[data-retorno-v4]")!.textContent).toContain("arquivado");
    criar();
    await waitFor(() => expect(estado.erro).toHaveBeenCalled());
    expect(estado.salvar).not.toHaveBeenCalled();
  });

  it("dois negócios com a mesma empresa + necessidade: revisão, sem criar nem fundir", async () => {
    const q = comIdentidade("sites.destino", "Clínica Teste", "site lento") as never;
    abrir([lead({ id: "a", company: "Clínica Teste", qualificacao: q }), lead({ id: "b", company: "Clínica Teste", qualificacao: q })]);
    preencher("Contato Sintético", "Clínica Teste", "sites.destino", "site lento");
    expect(document.querySelector('[data-revisao-v4="varias_correspondencias"]')).not.toBeNull();
    criar();
    await waitFor(() => expect(estado.erro).toHaveBeenCalled());
    expect(estado.salvar).not.toHaveBeenCalled();
    expect(estado.retorno).not.toHaveBeenCalled();
  });

  it("legado da mesma empresa: revisão, sem criar nem fundir, e o legado não é tocado", async () => {
    const antigo = lead({ id: "legado-1", company: "Loja Modelo", campaign_id: null, produto_slug: "trafego-pago", qualificacao: { problema: "dor antiga" } });
    const antes = JSON.stringify(antigo);
    abrir([antigo]);
    preencher("Contato Sintético", "Loja Modelo", "sistemas.retrabalho", "retrabalho na planilha");
    expect(document.querySelector('[data-revisao-v4="legado"]')).not.toBeNull();
    criar();
    await waitFor(() => expect(estado.erro).toHaveBeenCalled());
    expect(estado.salvar).not.toHaveBeenCalled();
    expect(estado.retorno).not.toHaveBeenCalled();
    expect(JSON.stringify(antigo)).toBe(antes);
  });

  it("clique duplo no botão não cria dois leads", async () => {
    let soltar: (v: string) => void = () => {};
    estado.salvar.mockImplementation(() => new Promise<string>((ok) => { soltar = ok; }));
    abrir([]);
    preencher("Contato Sintético", "Empresa Nova Sintética", "growth.cobranca", "atraso no recebimento");
    // O mesmo elemento (o rótulo muda para "Salvando…" durante a gravação).
    const botao = screen.getByRole("button", { name: "Criar lead" });
    fireEvent.click(botao);
    fireEvent.click(botao);
    await waitFor(() => expect(estado.salvar).toHaveBeenCalledTimes(1));
    fireEvent.click(botao);
    soltar("novo-id");
    await waitFor(() => expect(estado.sucesso).toHaveBeenCalled());
    expect(estado.salvar).toHaveBeenCalledTimes(1);
  });

  it("falha ao conferir no banco: nada é gravado", async () => {
    estado.candidatos.mockResolvedValue(null);
    abrir([]);
    preencher("Contato Sintético", "Empresa Nova Sintética", "growth.cobranca", "atraso no recebimento");
    criar();
    await waitFor(() => expect(estado.erro).toHaveBeenCalled());
    expect(estado.salvar).not.toHaveBeenCalled();
  });
});
