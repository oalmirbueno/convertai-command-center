import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { PosVendaBoard } from "@/features/pos-venda/PosVenda";
import { ago, charge, item, lead, message, NOW, profile, snapshot } from "./pos-venda-fixtures";

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "tester" } }) }));
const fixture = snapshot({ leads: [lead()], charges: [charge()], profiles: [profile()], onboarding: [item()], messages: [message({ enviada_em: "2026-12-09T14:00:00Z" })] });
const mount = (props: Partial<Parameters<typeof PosVendaBoard>[0]> = {}) => render(<MemoryRouter><PosVendaBoard snapshot={fixture} loading={false} error={false} now={NOW} onRetry={vi.fn()} {...props} /></MemoryRouter>);

describe("aba pós-venda", () => {
  it("desenha oito colunas, vazios de Fase B e só primeiro nome", () => {
    const { container } = mount();
    expect(container.querySelector("[data-pos-venda].pv-board")).toBeInTheDocument();
    expect(container.querySelectorAll("[data-pos-venda-column]")).toHaveLength(8);
    fireEvent.click(screen.getByRole("button", { name: "Expandir etapas vazias" }));
    expect(screen.getAllByText("Rastreada a partir da Fase B")).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Abrir Empresa fictícia" })).toHaveTextContent("Lia");
    expect(container.textContent).not.toContain("Lia Exemplo");
    expect(container.textContent).not.toContain("Bia Exemplo");
  });
  it("compacta somente vazios e alterna etapas individualmente e em conjunto", () => {
    const { container } = mount();
    const columns = Array.from(container.querySelectorAll("[data-pos-venda-column]"));
    expect(columns.map((column) => column.getAttribute("data-pos-venda-column"))).toEqual(["1", "2", "3", "4", "5", "6", "7", "8"]);
    const empty = columns.filter((column) => column.getAttribute("data-collapsed") === "true");
    expect(empty.length).toBeGreaterThan(0);
    const rail = within(empty[0] as HTMLElement).getByRole("button");
    expect(rail).toHaveAttribute("aria-expanded", "false");
    expect(rail.getAttribute("aria-label")).toMatch(/^Expandir .+: .+/);
    const contentId = rail.getAttribute("aria-controls")!;
    let content = document.getElementById(contentId);
    expect(content).toHaveAttribute("hidden");
    expect(content).not.toBeVisible();
    expect(within(empty[0] as HTMLElement).queryByRole("heading")).not.toBeInTheDocument();
    rail.focus();
    fireEvent.click(rail);
    empty[0] = container.querySelector(`[data-pos-venda-column="${empty[0].getAttribute("data-pos-venda-column")}"]`)!;
    content = document.getElementById(contentId);
    expect(empty[0]).toHaveAttribute("data-collapsed", "false");
    expect(content).not.toHaveAttribute("hidden");
    expect(content).toBeVisible();
    expect(within(empty[0] as HTMLElement).getByRole("heading", { level: 2 })).toBeVisible();
    expect(within(empty[0] as HTMLElement).getByRole("button", { name: /^Recolher/ })).toHaveAttribute("aria-expanded", "true");
    expect(within(empty[0] as HTMLElement).getByRole("button", { name: /^Recolher/ })).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "Expandir etapas vazias" }));
    expect(container.querySelectorAll('[data-collapsed="true"]')).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Recolher etapas vazias" }));
    expect(container.querySelectorAll('[data-collapsed="true"]')).toHaveLength(empty.length);
    expect(screen.getByRole("button", { name: "Abrir Empresa fictícia" }).closest("[data-pos-venda-column]")).toHaveAttribute("data-collapsed", "false");
  });
  it("identifica SLA vermelho herdado ao mover por atraso para risco", () => {
    mount({ snapshot: snapshot({ leads: [lead()], charges: [charge({ paga_em: ago(61) })] }) });
    const card = screen.getByRole("button", { name: "Abrir Empresa fictícia" });
    expect(card.closest("[data-pos-venda-column]")).toHaveAttribute("data-pos-venda-column", "8");
    expect(within(card).getByText("atraso")).toBeVisible();
    expect(within(card).getByTitle(/^SLA da etapa de origem: Pago, aguardando cadastro · vermelho; referência:/)).toHaveTextContent("vermelho");
    expect(within(card).queryByTitle(/sem SLA/)).not.toBeInTheDocument();
  });
  it("mantém sem SLA para cliente ativo com risco financeiro e SLA neutro", () => {
    mount({ snapshot: snapshot({ profiles: [profile({ overdue_since: "2026-12-01" })] }) });
    const card = screen.getByRole("button", { name: "Abrir Loja fictícia" });
    expect(card.closest("[data-pos-venda-column]")).toHaveAttribute("data-pos-venda-column", "8");
    expect(within(card).getByTitle(/^sem SLA nesta etapa;/)).toBeVisible();
    expect(card).not.toHaveTextContent("vermelho");
  });
  it("não compacta as etapas durante carregamento ou erro sem snapshot", () => {
    const { container, rerender } = mount({ loading: true });
    expect(container.querySelectorAll('[data-collapsed="true"]')).toHaveLength(0);
    rerender(<MemoryRouter><PosVendaBoard loading={false} error now={NOW} onRetry={vi.fn()} /></MemoryRouter>);
    expect(container.querySelectorAll('[data-collapsed="true"]')).toHaveLength(0);
    expect(screen.getAllByText("Dados indisponíveis")).toHaveLength(8);
  });
  it("abre detalhe com metadados e botões desativados; fecha sem escrita", () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Abrir Empresa fictícia" }));
    const detail = within(screen.getByRole("complementary", { name: "Detalhe do pós-venda" }));
    expect(detail.getByText("Contato completo a partir da Fase B (com registro de acesso)")).toBeVisible();
    expect(detail.getByRole("button", { name: "Grupo criado · Fase B" })).toBeDisabled();
    expect(detail.getByRole("button", { name: "Assumi · Fase B" })).toBeDisabled();
    expect(detail.getByText("Enviada · whatsapp")).toBeVisible();
    expect(detail.getByText("Cobrança paga")).toBeVisible();
    fireEvent.click(detail.getByRole("button", { name: "Fechar detalhe" }));
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
  });
  it("busca filtra cards sem alterar KPIs globais", () => {
    mount();
    fireEvent.change(screen.getByRole("searchbox", { name: "Buscar empresa ou primeiro nome" }), { target: { value: "inexistente" } });
    expect(screen.queryByRole("button", { name: "Abrir Empresa fictícia" })).not.toBeInTheDocument();
    expect(screen.getByText("Pagos em 30 dias")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Expandir etapas vazias" }));
    expect(screen.getAllByText("Nenhum card com estes filtros")).toHaveLength(6);
  });
  it("erro não é interpretado como zero e permite repetir a leitura", () => {
    const retry = vi.fn();
    mount({ snapshot: undefined, error: true, onRetry: retry });
    expect(screen.getAllByText("Dados indisponíveis")).toHaveLength(8);
    fireEvent.click(screen.getAllByRole("button", { name: "Tentar de novo" })[0]);
    expect(retry).toHaveBeenCalledOnce();
    expect(screen.queryByText("Pagos em 30 dias")).not.toBeInTheDocument();
  });
  it("carregamento oferece skeleton em cada coluna", () => {
    const { container } = mount({ snapshot: undefined, loading: true });
    for (const column of container.querySelectorAll("[data-pos-venda-column]")) expect(column.querySelector('[aria-busy="true"], [role="status"], .animate-pulse')).not.toBeNull();
  });
  it("informa recorte de permissão do gestor sem prometer saúde financeira", () => {
    mount({ limitedScope: true });
    expect(screen.getByRole("note")).toHaveTextContent("Totais podem estar incompletos");
    expect(screen.getByRole("note")).toHaveTextContent("não confirma ausência de dívida");
  });
});
