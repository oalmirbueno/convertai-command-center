import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";

/** Banco simulado: cada tabela devolve { data, error } ao fim de qualquer cadeia PostgREST. */
const banco = vi.hoisted(() => ({
  respostas: {} as Record<string, { data?: unknown; error?: unknown; count?: number }>,
  rpc: vi.fn(),
  chamadas: [] as Array<{ tabela: string; metodo: string; args: unknown[] }>,
}));
vi.mock("@/integrations/supabase/client", () => {
  const cadeia = (tabela: string): any => {
    const fim = () => Promise.resolve(banco.respostas[tabela] ?? { data: [], error: null });
    const proxy: any = new Proxy(() => undefined, {
      get(_alvo, prop) {
        if (prop === "then") return (ok: any, erro: any) => fim().then(ok, erro);
        return (...args: unknown[]) => { banco.chamadas.push({ tabela, metodo: String(prop), args }); return proxy; };
      },
    });
    return proxy;
  };
  return { supabase: { from: (t: string) => cadeia(t), rpc: banco.rpc } };
});
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

import { JanelaDoMotivo, TarefasArquivadas, IndicadoresDeConclusao } from "@/components/execucao/ArquivoDeTarefas";

const comCliente = (filho: ReactNode) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{filho}</QueryClientProvider>,
);
afterEach(() => { cleanup(); banco.respostas = {}; banco.chamadas = []; banco.rpc.mockReset(); });

const ARQUIVADA = {
  id: "t1", title: "Post duplicado", status: "todo", due_date: "2026-12-20", completed_at: null, archived_at: "2026-12-16T13:00:00Z",
  project: { name: "Social", client: { id: "c1", company_name: "Cliente X", full_name: null } },
};

describe("Arquivadas: motivo, autor, data, histórico e restauração", () => {
  it("mostra motivo e autor do histórico e restaura com pedido de motivo", async () => {
    banco.respostas.tasks = { data: [ARQUIVADA], error: null };
    banco.respostas.task_history = { data: [
      { id: "h2", task_id: "t1", action: "archive", reason: "duplicada da pauta", actor: "u1", created_at: "2026-12-16T13:00:00Z" },
      { id: "h1", task_id: "t1", action: "complete", reason: null, actor: "u2", created_at: "2026-12-15T10:00:00Z" },
    ], error: null };
    banco.respostas.profiles = { data: [{ id: "u1", full_name: "Almir" }], error: null };
    const aoRestaurar = vi.fn();
    comCliente(<TarefasArquivadas aoRestaurar={aoRestaurar} />);
    expect(await screen.findByText("Post duplicado")).toBeInTheDocument();
    expect(await screen.findByText("duplicada da pauta")).toBeInTheDocument();
    expect(await screen.findByText("Almir")).toBeInTheDocument();
    // Lê só arquivadas, sem as excluídas.
    expect(banco.chamadas).toContainEqual({ tabela: "tasks", metodo: "not", args: ["archived_at", "is", null] });
    fireEvent.click(screen.getByRole("button", { name: /Histórico/ }));
    expect(screen.getByRole("list", { name: "Histórico de Post duplicado" }).textContent).toMatch(/Arquivada.*Concluída/s);
    fireEvent.click(screen.getByRole("button", { name: /Restaurar/ }));
    expect(aoRestaurar).toHaveBeenCalledWith({ tipo: "restaurar", taskId: "t1", titulo: "Post duplicado" });
  });

  it("histórico negado/indisponível vira 'sem dado', não 'sem motivo'", async () => {
    banco.respostas.tasks = { data: [ARQUIVADA], error: null };
    banco.respostas.task_history = { data: null, error: { message: "permission denied for table task_history" } };
    comCliente(<TarefasArquivadas aoRestaurar={vi.fn()} />);
    expect(await screen.findByText(/Histórico indisponível agora/)).toBeInTheDocument();
    expect(screen.getAllByText("sem dado").length).toBeGreaterThan(0);
  });

  it("filtra por busca de motivo e por cliente", async () => {
    banco.respostas.tasks = { data: [ARQUIVADA, { ...ARQUIVADA, id: "t2", title: "Outra", project: { name: "Ads", client: { id: "c2", company_name: "Cliente Y" } } }], error: null };
    banco.respostas.task_history = { data: [{ id: "h", task_id: "t1", action: "archive", reason: "duplicada da pauta", actor: null, created_at: "2026-12-16T13:00:00Z" }], error: null };
    const { rerender } = comCliente(<TarefasArquivadas aoRestaurar={vi.fn()} busca="duplicada" />);
    await screen.findByText("Post duplicado");
    await waitFor(() => expect(screen.queryByText("Outra")).not.toBeInTheDocument());
    rerender(<QueryClientProvider client={new QueryClient()}><TarefasArquivadas aoRestaurar={vi.fn()} filtroCliente="Cliente Y" /></QueryClientProvider>);
    expect(await screen.findByText("Outra")).toBeInTheDocument();
    expect(screen.queryByText("Post duplicado")).not.toBeInTheDocument();
  });
});

describe("Janela do motivo", () => {
  it("só confirma com motivo e chama a RPC de arquivar", async () => {
    banco.rpc.mockResolvedValue({ data: { id: "t1" }, error: null });
    const aoFechar = vi.fn();
    comCliente(<JanelaDoMotivo pedido={{ tipo: "arquivar", taskId: "t1", titulo: "Post duplicado" }} aoFechar={aoFechar} />);
    const confirmar = screen.getByRole("button", { name: "Arquivar" });
    expect(confirmar).toBeDisabled();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "ab" } });
    expect(confirmar).toBeDisabled();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "  duplicada da pauta " } });
    fireEvent.click(confirmar);
    await waitFor(() => expect(banco.rpc).toHaveBeenCalledWith("archive_task", { _task_id: "t1", _reason: "duplicada da pauta" }));
    await waitFor(() => expect(aoFechar).toHaveBeenCalled());
  });

  it("restaurar usa restore_task e mantém a janela aberta se o banco recusar", async () => {
    banco.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "somente admin pode restaurar" } });
    const aoFechar = vi.fn();
    comCliente(<JanelaDoMotivo pedido={{ tipo: "restaurar", taskId: "t1" }} aoFechar={aoFechar} />);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "arquivada por engano" } });
    fireEvent.click(screen.getByRole("button", { name: "Restaurar" }));
    await waitFor(() => expect(banco.rpc).toHaveBeenCalledWith("restore_task", { _task_id: "t1", _reason: "arquivada por engano" }));
    expect(aoFechar).not.toHaveBeenCalled();
  });
});

describe("Indicadores pela data real", () => {
  it("lê por completed_at e mostra 'sem dado' quando a leitura falha", async () => {
    banco.respostas.tasks = { data: null, error: { message: "falhou" } };
    comCliente(<IndicadoresDeConclusao />);
    await waitFor(() => expect(screen.getAllByText("sem dado").length).toBeGreaterThanOrEqual(3));
    expect(banco.chamadas.some((c) => c.metodo === "gte" && c.args[0] === "completed_at")).toBe(true);
    expect(banco.chamadas.some((c) => c.args[0] === "updated_at")).toBe(false);
  });
});
