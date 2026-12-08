import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

/** INF-26: a lista agrupada de ponta a ponta com um banco em memória (admin cria, renomeia, move, apaga; quem não é admin só vê). */

const m = vi.hoisted(() => ({
  papel: "admin",
  linhas: [] as any[],
  chamadas: [] as any[],
  escritas: [] as string[],
  t: { lab_grupos: [] as any[], lab_grupo_itens: [] as any[], lab_grupo_sementes: [] as any[] } as Record<string, any[]>,
}));

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ profile: { role: m.papel }, user: { id: "u1" } }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/mesa/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/mesa/api")>()),
  chamarFuncao: async (_f: string, c: any) => {
    m.chamadas.push(c.acao);
    if (c.acao === "projeto_criar") {
      const l = { id: `00000000-0000-4000-8000-00000000000${m.linhas.length + 1}`, nome: c.nome, client_id: c.client_id, canvas: c.canvas, versao: 1, status: "ativo", created_at: new Date().toISOString(), updated_at: new Date().toISOString() };
      m.linhas.push(l);
      return { projeto: l };
    }
    return {};
  },
}));
// Banco em memória com a RLS das tabelas de grupos: lê qualquer um da equipe; escreve só admin (42501 para os outros).
vi.mock("@/integrations/supabase/client", () => {
  const chave: Record<string, string> = { lab_grupos: "id", lab_grupo_itens: "item", lab_grupo_sementes: "produto_id" };
  return {
    supabase: {
      from: (tabela: string) => {
        const f: Record<string, unknown> = {};
        let op: { tipo: "select" | "upsert" | "delete"; linhas?: any[]; campo?: string; valores?: unknown[] } = { tipo: "select" };
        const rodar = () => {
          if (op.tipo === "select") {
            const fonte = tabela === "lab_projetos" ? m.linhas : m.t[tabela] || [];
            return { data: fonte.filter((l) => Object.entries(f).every(([k, v]) => l[k] === v)), error: null };
          }
          if (m.papel !== "admin") return { data: null, error: { code: "42501", message: "rls" } };
          m.escritas.push(`${op.tipo}:${tabela}`);
          const k = chave[tabela];
          if (op.tipo === "upsert") for (const l of op.linhas || []) { const i = m.t[tabela].findIndex((x) => x[k] === l[k]); if (i >= 0) m.t[tabela][i] = { ...m.t[tabela][i], ...l }; else m.t[tabela].push({ ...l }); }
          if (op.tipo === "delete") {
            const fora = new Set(op.valores);
            const apagados = m.t[tabela].filter((x) => fora.has(x[op.campo!]));
            m.t[tabela] = m.t[tabela].filter((x) => !fora.has(x[op.campo!]));
            if (tabela === "lab_grupos") { const ids = new Set(apagados.map((g) => g.id)); m.t.lab_grupo_itens = m.t.lab_grupo_itens.filter((i) => !ids.has(i.grupo_id)); }
          }
          return { data: null, error: null };
        };
        const q: any = {
          select: () => q, eq: (k: string, v: unknown) => ((f[k] = v), q), is: () => q, order: () => q, limit: () => q,
          upsert: (linhas: any[]) => ((op = { tipo: "upsert", linhas }), q),
          delete: () => ((op = { tipo: "delete" }), q),
          in: (campo: string, valores: unknown[]) => ((op = { ...op, campo, valores }), q),
          then: (ok: (v: unknown) => void, erro?: (e: unknown) => void) => { try { ok(rodar()); } catch (e) { erro?.(e); } },
        };
        return q;
      },
    },
  };
});

import ListaAgrupada from "@/features/grupos-de-projetos/ListaAgrupada";
import { registroDasLinhas } from "@/features/grupos-de-projetos/repositorio";

const ITENS = [
  { id: "p1", nome: "Funil do SiteBolt" },
  { id: "p2", nome: "Funil do Atrai" },
  { id: "p3", nome: "Funil livre" },
];

function Tela({ seed = false }: { seed?: boolean }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <QueryClientProvider client={qc}>
      <ListaAgrupada vista="teste" oferecerSeed={seed} itens={ITENS} classeDaGrade="grid" renderItem={(i, ctx) => (
        <div data-cartao={i.id}>
          {i.nome}
          {ctx.itensDeMover.map((x) => <button key={x.rotulo} onClick={x.aoEscolher}>{x.rotulo}</button>)}
        </div>
      )} />
    </QueryClientProvider>
  );
}

const q = (s: string) => document.querySelector(s) as HTMLElement;
const registro = () => registroDasLinhas(m.t.lab_grupos, m.t.lab_grupo_itens, m.t.lab_grupo_sementes);

beforeEach(() => { m.papel = "admin"; m.linhas = []; m.chamadas = []; m.escritas = []; m.t = { lab_grupos: [], lab_grupo_itens: [], lab_grupo_sementes: [] }; window.localStorage.clear(); });

describe("lista agrupada", () => {
  it("sem grupos mostra a lista inteira, com 'Novo grupo' e 'Criar grupos sugeridos' para o admin", async () => {
    render(<Tela />);
    expect(await screen.findByText("Funil do SiteBolt")).toBeInTheDocument();
    expect(q("[data-novo-grupo]")).toBeTruthy();
    expect(q("[data-criar-grupos-sugeridos]")).toBeTruthy();
    expect(q("[data-secao-de-grupo]")).toBeNull();
  });

  it("criar grupos sugeridos grava na tabela lab_grupos (sem projeto de sistema), cria 5 grupos e mostra a contagem", async () => {
    render(<Tela />);
    fireEvent.click(await screen.findByText("Criar grupos sugeridos"));
    await waitFor(() => expect(q('[data-secao-de-grupo="sem-grupo"]')).toBeTruthy());
    expect(m.linhas).toHaveLength(0);
    expect(m.chamadas).toEqual([]);
    expect(m.t.lab_grupos).toHaveLength(5);
    expect(registro().grupos.map((g) => g.nome)).toEqual(["Caixa", "Produtos próprios", "Aceleriq de Bolso", "GATUM", "Modelos"]);
    expect(q('[data-contagem-do-grupo="todos"]').textContent).toBe("3");
    expect(q('[data-contagem-do-grupo="sem-grupo"]').textContent).toBe("3");
    expect(q("[data-criar-grupos-sugeridos]")).toBeNull();
  });

  it("criar, mover por menu, filtrar, recolher, renomear e apagar (projetos voltam para Sem grupo)", async () => {
    render(<Tela />);
    fireEvent.click(await screen.findByText("Novo grupo"));
    fireEvent.change(q("[data-campo-do-nome-do-grupo]"), { target: { value: "Caixa" } });
    fireEvent.click(q("[data-salvar-nome-do-grupo]"));
    await waitFor(() => expect(registro().grupos).toHaveLength(1));
    const gid = registro().grupos[0].id;
    // nome repetido dá erro na janela e não grava
    fireEvent.click(q("[data-novo-grupo]"));
    fireEvent.change(q("[data-campo-do-nome-do-grupo]"), { target: { value: "caixa" } });
    fireEvent.click(q("[data-salvar-nome-do-grupo]"));
    expect(await screen.findByText(/já existe um grupo/i)).toBeInTheDocument();
    fireEvent.click(screen.getByText("Cancelar"));
    // mover pelo menu
    fireEvent.click(within(q('[data-cartao="p1"]')).getByText("Mover para Caixa"));
    await waitFor(() => expect(registro().atribuicoes.p1).toBe(gid));
    expect(q(`[data-total-da-secao="${gid}"]`).textContent).toBe("1");
    expect(q('[data-total-da-secao="sem-grupo"]').textContent).toBe("2");
    // filtrar
    fireEvent.click(q(`[data-filtro-de-grupo="${gid}"]`));
    expect(q('[data-secao-de-grupo="sem-grupo"]')).toBeNull();
    fireEvent.click(q('[data-filtro-de-grupo="todos"]'));
    // recolher e expandir
    fireEvent.click(q(`[data-alternar-grupo="${gid}"]`));
    expect(q(`[data-secao-de-grupo="${gid}"]`).hasAttribute("data-recolhida")).toBe(true);
    expect(within(q(`[data-secao-de-grupo="${gid}"]`)).queryByText("Funil do SiteBolt")).toBeNull();
    fireEvent.click(q(`[data-alternar-grupo="${gid}"]`));
    expect(within(q(`[data-secao-de-grupo="${gid}"]`)).getByText("Funil do SiteBolt")).toBeInTheDocument();
    // renomear
    fireEvent.keyDown(screen.getByLabelText("Ações do grupo Caixa"), { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: /Renomear/ }));
    fireEvent.change(q("[data-campo-do-nome-do-grupo]"), { target: { value: "Caixa rápido" } });
    fireEvent.click(q("[data-salvar-nome-do-grupo]"));
    await waitFor(() => expect(registro().grupos[0].nome).toBe("Caixa rápido"));
    // apagar
    fireEvent.keyDown(screen.getByLabelText("Ações do grupo Caixa rápido"), { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: /Apagar grupo/ }));
    expect(await screen.findByText(/1 projeto\(s\) deste grupo vão para/)).toBeInTheDocument();
    fireEvent.click(q("[data-confirmar-apagar-grupo]"));
    await waitFor(() => expect(registro().grupos).toHaveLength(0));
    expect(registro().atribuicoes).toEqual({});
    await waitFor(() => expect(q("[data-secao-de-grupo]")).toBeNull());
    expect(screen.getByText("Funil do SiteBolt")).toBeInTheDocument();
  });

  it("arrastar o cartão para outro grupo move", async () => {
    render(<Tela />);
    fireEvent.click(await screen.findByText("Criar grupos sugeridos"));
    await waitFor(() => expect(q('[data-secao-de-grupo="sem-grupo"]')).toBeTruthy());
    const caixa = registro().grupos[0];
    const dados: Record<string, string> = {};
    const dt = { setData: (k: string, v: string) => { dados[k] = v; }, getData: (k: string) => dados[k] || "", effectAllowed: "", dropEffect: "" };
    fireEvent.dragStart(q('[data-item-arrastavel="p2"]'), { dataTransfer: dt });
    const alvo = q(`[data-secao-de-grupo="${caixa.id}"]`);
    fireEvent.dragOver(alvo, { dataTransfer: dt });
    fireEvent.drop(alvo, { dataTransfer: dt });
    await waitFor(() => expect(registro().atribuicoes.p2).toBe(caixa.id));
    // e de volta para Sem grupo
    fireEvent.dragStart(q('[data-item-arrastavel="p2"]'), { dataTransfer: dt });
    const sem = q('[data-secao-de-grupo="sem-grupo"]');
    fireEvent.dragOver(sem, { dataTransfer: dt });
    fireEvent.drop(sem, { dataTransfer: dt });
    await waitFor(() => expect(registro().atribuicoes.p2).toBeUndefined());
  });

  it("quem não é admin vê os grupos e a contagem, mas não tem como alterar nem arrastar", async () => {
    // registro já existente, criado por um admin
    m.t.lab_grupos.push({ id: "cx", nome: "Caixa", cor: null, ordem: 0, escopo: "lab" });
    m.t.lab_grupo_itens.push({ item: "p1", grupo_id: "cx" });
    m.papel = "design";
    render(<Tela />);
    expect(await screen.findByText("Funil do SiteBolt")).toBeInTheDocument();
    await waitFor(() => expect(q('[data-total-da-secao="cx"]')?.textContent).toBe("1"));
    expect(q("[data-novo-grupo]")).toBeNull();
    expect(q("[data-criar-grupos-sugeridos]")).toBeNull();
    expect(q("[data-so-admin-altera]")).toBeTruthy();
    expect(screen.queryByLabelText("Ações do grupo Caixa")).toBeNull();
    expect(screen.queryByText("Mover para Caixa")).toBeNull();
    expect(q('[data-item-arrastavel="p2"]').getAttribute("draggable")).toBe("false");
    // soltar não grava
    const dt = { setData: () => {}, getData: () => "p2", effectAllowed: "", dropEffect: "" };
    fireEvent.drop(q('[data-secao-de-grupo="cx"]'), { dataTransfer: dt });
    await new Promise((r2) => setTimeout(r2, 50));
    expect(m.chamadas).toEqual([]);
    expect(m.escritas).toEqual([]);
    // filtrar e recolher continuam valendo para todos
    fireEvent.click(q('[data-filtro-de-grupo="cx"]'));
    expect(q('[data-secao-de-grupo="sem-grupo"]')).toBeNull();
  });

  it("montar funil do seed: oferece por grupo, cria UM rascunho por clique, no grupo certo, sem criar em massa", async () => {
    render(<Tela seed />);
    fireEvent.click(await screen.findByText("Criar grupos sugeridos"));
    await waitFor(() => expect(m.t.lab_grupos).toHaveLength(5));
    const caixa = registro().grupos.find((g) => g.nome === "Caixa")!;
    const modelos = registro().grupos.find((g) => g.nome === "Modelos")!;
    // Modelos não tem produto do seed previsto
    fireEvent.click(q(`[data-montar-do-seed-do-grupo="${modelos.id}"]`));
    expect(await screen.findByText(/Nenhum produto do seed está previsto/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Fechar" }));
    await waitFor(() => expect(q("[data-janela-do-seed]")).toBeNull());
    // Caixa: 10 sugeridos, nada criado ainda
    fireEvent.click(q(`[data-montar-do-seed-do-grupo="${caixa.id}"]`));
    await screen.findByText(/Montar funil a partir do seed · Caixa/);
    expect(document.querySelectorAll("[data-seed-sugeridos] [data-produto-do-seed]")).toHaveLength(10);
    expect(m.linhas).toHaveLength(0);
    fireEvent.click(q('[data-montar-do-seed="sitebolt"]'));
    await waitFor(() => expect(m.linhas).toHaveLength(1));
    const rascunho = m.linhas[0];
    expect(rascunho.nome).toMatch(/^Rascunho · SiteBolt/);
    expect(rascunho.client_id).toBeNull();
    expect(rascunho.canvas.nos[0].dados.formato).toBe("lab-canvas-v1");
    await waitFor(() => expect(registro().sementes.sitebolt).toBe(rascunho.id));
    expect(registro().atribuicoes[rascunho.id]).toBe(caixa.id);
    // só um: os outros 9 seguem sem rascunho
    expect(m.linhas).toHaveLength(1);
    expect(m.t.lab_grupo_sementes).toEqual([{ produto_id: "sitebolt", projeto_id: rascunho.id }]);
  });
});
