import type { ReactElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PedidoDoDono } from "@/lib/esteiraLinha/precisaDeVoce";

/**
 * 16/12/2026: arquivar itens do "Precisa de você" (tela Hoje e caixa da
 * Esteira) sem resolver nem aprovar. Só admin; motivo obrigatório; restaurar
 * devolve; sem a migration, a lista fica igual e as ações não aparecem.
 */

const U1 = "11111111-1111-4111-8111-111111111111";
const U2 = "22222222-2222-4222-8222-222222222222";
const U3 = "33333333-3333-4333-8333-333333333333";

const sessao = vi.hoisted(() => ({
  papel: "admin" as string | null,
  arquivados: { hoje: [] as unknown[], esteira: [] as unknown[] } as Record<string, unknown[]>,
  semMigration: false,
  resumo: null as unknown,
}));

const rpc = vi.hoisted(() => vi.fn(async (fn: string, args?: Record<string, unknown>) => {
  if (fn === "resumo_do_dia") return { data: sessao.resumo, error: null };
  if (fn === "mensagens_automaticas_decisoes") return { data: [], error: null };
  if (fn.startsWith("precisa_") && sessao.semMigration) return { data: null, error: { code: "PGRST202", message: `Could not find the function public.${fn}` } };
  if (fn === "precisa_arquivados") return { data: sessao.arquivados[String(args?._lista)] ?? [], error: null };
  if (fn === "precisa_arquivar" || fn === "precisa_restaurar") return { data: { chave: args?._chave }, error: null };
  return { data: null, error: null };
}));

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => (rpc as any)(...a) } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: sessao.papel ? { id: "u1" } : null, profile: sessao.papel ? { role: sessao.papel } : null }) }));
vi.mock("@/components/admin/LogoDoCliente", async (orig) => ({ ...(await orig<any>()), useIdentidadesDosClientes: () => ({ data: new Map() }) }));

import Hoje from "@/pages/Hoje";
import CaixaPrecisaDeVoce from "@/components/esteira-linha/CaixaPrecisaDeVoce";

const arquivado = (chave: string) => ({ chave, archived_at: "2026-12-16T12:00:00Z", reason: "tratado por telefone", actor: "u1" });

function montar(el: ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter>{el}</MemoryRouter></QueryClientProvider>);
}

/** Espera o elemento existir (a janela abre num portal). */
const achar = (seletor: string) => waitFor(() => {
  const el = document.querySelector(seletor);
  if (!el) throw new Error(`não achou ${seletor}`);
  return el as HTMLButtonElement;
});

const chamadas = (fn: string) => rpc.mock.calls.filter((c) => c[0] === fn);

beforeEach(() => {
  sessao.papel = "admin";
  sessao.arquivados = { hoje: [], esteira: [] };
  sessao.semMigration = false;
  sessao.resumo = {
    gerado_em: "2026-12-16T09:00:00Z",
    precisa_de_voce: [
      { id: U1, tipo: "aprovacao", titulo: "Subir verba", cliente: "Stop" },
      { id: U2, tipo: "aprovacao", titulo: "Pausar campanha", cliente: "Terra Flor" },
      { tipo: "aprovacao", titulo: "Pedido sem id", cliente: "Stop" },
      { id: U3, tipo: "vinculo", titulo: "Agente esperando", cliente: "Stop", link_id: U3 },
    ],
  };
  window.localStorage.setItem("aceleriq:esteira:avisos", JSON.stringify({ v: 1, precisaDeVoce: true }));
});
afterEach(() => { cleanup(); rpc.mockClear(); window.localStorage.clear(); });

describe("tela Hoje: arquivo do Precisa de você", () => {
  it("admin: some só a ocorrência arquivada; pedido sem chave e vínculo ficam e não têm botão", async () => {
    sessao.arquivados.hoje = [arquivado(`aprovacao:${U1}`)];
    montar(<Hoje />);
    await waitFor(() => expect(document.querySelector("[data-arquivados-do-precisa]")).not.toBeNull());
    expect(document.querySelectorAll("[data-pedido-do-dia]")).toHaveLength(3);
    expect(document.querySelector("[data-numeros-do-dia]")!.textContent).toMatch(/^Precisa de você3/);
    // Só o pedido com id UUID de aprovação tem Arquivar (o sem id e o vínculo, não).
    expect(document.querySelectorAll("[data-arquivar-pedido]")).toHaveLength(1);
    expect(chamadas("precisa_arquivados")[0][1]).toEqual({ _lista: "hoje" });
  });

  it("arquivar pede motivo e grava pela RPC; nada é resolvido nem aprovado", async () => {
    montar(<Hoje />);
    await waitFor(() => expect(document.querySelectorAll("[data-arquivar-pedido]")).toHaveLength(2));
    fireEvent.click(document.querySelectorAll("[data-arquivar-pedido]")[0]);
    const confirmar = await achar("[data-confirmar-arquivo='arquivar']");
    expect(confirmar.disabled).toBe(true);
    fireEvent.change(document.querySelector("[data-motivo-do-arquivo]")!, { target: { value: "  ok " } });
    expect(confirmar.disabled).toBe(true);
    fireEvent.change(document.querySelector("[data-motivo-do-arquivo]")!, { target: { value: "já tratado com o cliente" } });
    expect(confirmar.disabled).toBe(false);
    fireEvent.click(confirmar);
    await waitFor(() => expect(chamadas("precisa_arquivar")).toHaveLength(1));
    expect(chamadas("precisa_arquivar")[0][1]).toEqual({ _lista: "hoje", _chave: `aprovacao:${U1}`, _reason: "já tratado com o cliente" });
    const outras = rpc.mock.calls.map((c) => c[0]).filter((fn) => !["resumo_do_dia", "mensagens_automaticas_decisoes", "precisa_arquivados", "precisa_arquivar"].includes(fn));
    expect(outras).toEqual([]);
  });

  it("restaurar: lista de arquivados com data e motivo, e motivo obrigatório", async () => {
    sessao.arquivados.hoje = [arquivado(`aprovacao:${U2}`)];
    montar(<Hoje />);
    const abrir = await screen.findByRole("button", { name: /Arquivados \(1\)/ });
    fireEvent.click(abrir);
    const item = document.querySelector(`[data-arquivado="aprovacao:${U2}"]`)!;
    expect(item.textContent).toMatch(/Arquivado em 16\/12\/2026/);
    expect(item.textContent).toMatch(/tratado por telefone/);
    fireEvent.click(item.querySelector("[data-restaurar-pedido]")!);
    const confirmar = await achar("[data-confirmar-arquivo='restaurar']");
    expect(confirmar.disabled).toBe(true);
    fireEvent.change(document.querySelector("[data-motivo-do-arquivo]")!, { target: { value: "voltou a pedir decisão" } });
    fireEvent.click(confirmar);
    await waitFor(() => expect(chamadas("precisa_restaurar")).toHaveLength(1));
    expect(chamadas("precisa_restaurar")[0][1]).toEqual({ _lista: "hoje", _chave: `aprovacao:${U2}`, _reason: "voltou a pedir decisão" });
  });

  it("sem a migration: leitura igual à de hoje e nenhuma ação", async () => {
    sessao.semMigration = true;
    montar(<Hoje />);
    await waitFor(() => expect(chamadas("precisa_arquivados")).toHaveLength(1));
    await waitFor(() => expect(document.querySelectorAll("[data-pedido-do-dia]")).toHaveLength(4));
    expect(document.querySelector("[data-arquivar-pedido]")).toBeNull();
    expect(document.querySelector("[data-arquivados-do-precisa]")).toBeNull();
  });

  it("quem não é admin: não lê o arquivo, vê tudo e não tem ação", async () => {
    sessao.papel = "manager";
    sessao.arquivados.hoje = [arquivado(`aprovacao:${U1}`)];
    montar(<Hoje />);
    await waitFor(() => expect(document.querySelectorAll("[data-pedido-do-dia]")).toHaveLength(4));
    expect(chamadas("precisa_arquivados")).toHaveLength(0);
    expect(document.querySelector("[data-arquivar-pedido]")).toBeNull();
  });
});

const pedido = (chave: string, quando: string | null, extra: Partial<PedidoDoDono> = {}): PedidoDoDono => ({
  chave, tipo: "rejeicao_repetida", clientId: "c1", cliente: "Stop", oQue: `Item ${chave}`, porQue: "", link: "/aprovacoes", onde: "Aprovações", quando, ...extra,
});

describe("caixa da Esteira: arquivo do Precisa de você", () => {
  const REJ = `rejeicao:trabalho:${U1}`;
  const ANTES = "2026-12-15T10:00:00.000Z";
  const DEPOIS = "2026-12-16T10:00:00.000Z";

  it("esconde a ocorrência arquivada; nova rejeição da mesma peça volta a aparecer", async () => {
    sessao.arquivados.esteira = [arquivado(`${REJ}@${Date.parse(ANTES)}`)];
    const pedidos = [pedido(REJ, ANTES), pedido(`aprovacao:${U2}`, null, { tipo: "dinheiro" }), pedido(`vinculo:${U3}`, null, { tipo: "decisao_de_agente" })];
    const { unmount } = montar(<CaixaPrecisaDeVoce pedidos={pedidos} carregando={false} incompleta={false} />);
    await waitFor(() => expect(document.querySelector("[data-arquivados-do-precisa]")).not.toBeNull());
    expect(document.querySelectorAll("[data-pedido-do-dono]")).toHaveLength(2);
    expect(document.querySelector("[data-precisa-de-voce]")!.getAttribute("data-precisa-de-voce")).toBe("2");
    // Vínculo sem data não tem identidade estável: fica e não tem botão.
    expect(document.querySelectorAll("[data-arquivar-pedido]")).toHaveLength(1);
    expect(chamadas("precisa_arquivados")[0][1]).toEqual({ _lista: "esteira" });
    unmount();

    montar(<CaixaPrecisaDeVoce pedidos={[pedido(REJ, DEPOIS)]} carregando={false} incompleta={false} />);
    await waitFor(() => expect(document.querySelectorAll("[data-arquivar-pedido]")).toHaveLength(1));
    expect(document.querySelectorAll("[data-pedido-do-dono]")).toHaveLength(1);
  });

  it("tudo arquivado: a caixa mostra só o acesso aos arquivados para restaurar", async () => {
    sessao.arquivados.esteira = [arquivado(`aprovacao:${U2}`)];
    montar(<CaixaPrecisaDeVoce pedidos={[pedido(`aprovacao:${U2}`, null, { tipo: "dinheiro" })]} carregando={false} incompleta={false} />);
    await waitFor(() => expect(document.querySelector("[data-precisa-de-voce='arquivada']")).not.toBeNull());
    fireEvent.click(screen.getByRole("button", { name: /Arquivados \(1\)/ }));
    fireEvent.click(document.querySelector("[data-restaurar-pedido]")!);
    const confirmar = await achar("[data-confirmar-arquivo='restaurar']");
    fireEvent.change(document.querySelector("[data-motivo-do-arquivo]")!, { target: { value: "precisa decidir" } });
    fireEvent.click(confirmar);
    await waitFor(() => expect(chamadas("precisa_restaurar")[0]?.[1]).toEqual({ _lista: "esteira", _chave: `aprovacao:${U2}`, _reason: "precisa decidir" }));
  });

  it("sem a migration ou sem ser admin: lista igual e nenhuma ação", async () => {
    sessao.semMigration = true;
    const pedidos = [pedido(`aprovacao:${U2}`, null, { tipo: "dinheiro" })];
    const { unmount } = montar(<CaixaPrecisaDeVoce pedidos={pedidos} carregando={false} incompleta={false} />);
    await waitFor(() => expect(chamadas("precisa_arquivados")).toHaveLength(1));
    expect(document.querySelectorAll("[data-pedido-do-dono]")).toHaveLength(1);
    expect(document.querySelector("[data-arquivar-pedido]")).toBeNull();
    unmount();

    sessao.semMigration = false;
    sessao.papel = "manager";
    sessao.arquivados.esteira = [arquivado(`aprovacao:${U2}`)];
    rpc.mockClear();
    montar(<CaixaPrecisaDeVoce pedidos={pedidos} carregando={false} incompleta={false} />);
    expect(document.querySelectorAll("[data-pedido-do-dono]")).toHaveLength(1);
    expect(document.querySelector("[data-arquivar-pedido]")).toBeNull();
    expect(chamadas("precisa_arquivados")).toHaveLength(0);
  });
});
