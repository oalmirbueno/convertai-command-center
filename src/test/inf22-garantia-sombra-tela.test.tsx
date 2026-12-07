import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { agruparSombra, falhasDoItem, garantiaAusente, mesAtualSP, resumoDaSombra, type LinhaDaSombra } from "@/lib/garantiaSombra";

/** INF-22 (07/12/2026): a tela da garantia em sombra. Só lê; nunca cobra nem liga a trava. */

const A = "00000000-0000-0000-0000-0000000000a1";
const B = "00000000-0000-0000-0000-0000000000b1";
const linhas: LinhaDaSombra[] = [
  { client_id: B, item: "inicio_operacao", situacao: "falhou", credito_teria_pct: 10, detalhe: { pagamento_em: "2026-11-23T13:00:00Z", prazo_ate: "2026-11-27T02:59:59Z", operacao_iniciada_em: null } },
  { client_id: B, item: "total", situacao: "falhou", credito_teria_pct: "10", detalhe: { cobrado: false } },
  { client_id: A, item: "inicio_operacao", situacao: "cumprido", credito_teria_pct: 0, detalhe: {} },
  { client_id: A, item: "relatorio_segunda", situacao: "falhou", credito_teria_pct: 10, detalhe: { falhas: [{ segunda: "2026-11-16", falha: "nao_publicado" }, { segunda: "2026-11-23", falha: "sem_conteudo_minimo" }] } },
  { client_id: A, item: "criativo_novo", situacao: "cumprido", credito_teria_pct: 0, detalhe: { falhas: [] } },
  { client_id: A, item: "aprovacao_anuncio", situacao: "falhou", credito_teria_pct: 50, detalhe: { ativos_sem_ok: 1, trava_teria_bloqueado: 2, trava_ligada: false } },
  { client_id: A, item: "total", situacao: "falhou", credito_teria_pct: 60, detalhe: { cobrado: false } },
];

describe("garantiaSombra (organiza o que o banco calculou)", () => {
  it("um cliente por linha, maior crédito primeiro, com as falhas em frases", () => {
    const c = agruparSombra(linhas);
    expect(c.map((x) => [x.client_id, x.total_pct, x.falhou])).toEqual([[A, 60, 2], [B, 10, 1]]);
    expect(c[0].itens.relatorio_segunda?.falhas).toEqual([
      "Segunda 16/11: não publicado até 18h.",
      "Segunda 23/11: publicado sem conversas, custo ou o que cortou/reforçou.",
    ]);
    expect(c[0].itens.aprovacao_anuncio?.falhas).toEqual(["1 ativação sem OK do cliente.", "A trava teria barrado 2 vezes."]);
    expect(c[1].itens.inicio_operacao?.falhas[0]).toMatch(/^Não abriu até /);
    expect(c[1].itens.relatorio_segunda).toBeNull();
  });

  it("resumo, situação desconhecida e mês em São Paulo", () => {
    const r = resumoDaSombra(agruparSombra(linhas));
    expect(r).toMatchObject({ medidos: 2, comCredito: 2, mediaPct: 35 });
    expect(r.porItem.aprovacao_anuncio).toBe(1);
    expect(agruparSombra([{ client_id: A, item: "criativo_novo", situacao: "??", credito_teria_pct: null, detalhe: null }])[0].itens.criativo_novo?.situacao).toBe("sem_dado");
    expect(falhasDoItem("inicio_operacao", { falta: "pagamento_confirmado" }, "sem_dado")).toEqual(["Sem 1º pagamento registrado."]);
    expect(mesAtualSP(new Date("2026-12-01T02:30:00Z"))).toBe("2026-11");
    expect(garantiaAusente({ code: "PGRST202" })).toBe(true);
    expect(garantiaAusente({ code: "42501" })).toBe(false);
  });
});

const mock = vi.hoisted(() => ({ rpc: vi.fn(), config: { trava_ligada: false, definicoes_aprovadas_em: "2026-12-04T20:07:00Z", definicoes_nota: "aprovado pelo Almir via Jori" } as unknown }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (...a: unknown[]) => mock.rpc(...a),
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: mock.config, error: null }) }) }) }),
  },
}));
vi.mock("@/hooks/useSupabaseData", () => ({ useClients: () => ({ data: [{ id: A, company_name: "Loja da Joana" }, { id: B, full_name: "Clínica Bia" }] }) }));

import GarantiaSombra from "@/pages/GarantiaSombra";

function abrir() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter><GarantiaSombra /></MemoryRouter></QueryClientProvider>);
}

describe("tela Garantia em sombra", () => {
  it("mostra a sombra por cliente, a trava desligada e as definições aprovadas, sem cobrar", async () => {
    mock.rpc.mockResolvedValue({ data: linhas, error: null });
    abrir();
    expect(await screen.findByText("Loja da Joana")).toBeInTheDocument();
    expect(screen.getByText("Clínica Bia")).toBeInTheDocument();
    expect(screen.getByText("60%")).toBeInTheDocument();
    expect(await screen.findByText("desligada")).toBeInTheDocument();
    expect(screen.getByText(/aprovado pelo Almir via Jori/)).toBeInTheDocument();
    expect(screen.getByText(/não é cobrado, não entra na fatura/)).toBeInTheDocument();
    expect(mock.rpc).toHaveBeenCalledWith("garantia_sombra_mes", { p_mes: `${mesAtualSP()}-01` });
    fireEvent.click(screen.getByRole("button", { name: /Loja da Joana/ }));
    expect(screen.getByText(/OK antes do anúncio: 1 ativação sem OK do cliente/)).toBeInTheDocument();
  });

  it("sem as migrations no banco, avisa que está pendente", async () => {
    mock.rpc.mockResolvedValue({ data: null, error: { code: "PGRST202", message: "not found" } });
    abrir();
    expect(await screen.findByText("A garantia ainda não está neste banco.")).toBeInTheDocument();
  });

  it("a tela só lê: nenhuma escrita, nenhum garantia_config_alterar; rota de equipe", () => {
    const fonte = readFileSync(resolve(__dirname, "../pages/GarantiaSombra.tsx"), "utf8");
    expect(fonte).not.toMatch(/\.(insert|update|upsert|delete)\(/);
    expect(fonte).not.toMatch(/garantia_config_alterar|ads_trava_verificar|garantia_registrar_evento/);
    const app = readFileSync(resolve(__dirname, "../App.tsx"), "utf8");
    expect(app).toMatch(/path="\/garantia\/sombra" element=\{<StaffRoute><GarantiaSombra \/><\/StaffRoute>\}/);
  });
});
