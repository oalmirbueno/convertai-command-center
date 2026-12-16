import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const rpc = vi.fn();
let role: string | undefined = "admin";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: (...args: unknown[]) => rpc(...args), from: vi.fn(() => { throw new Error("sem escrita/leitura direta"); }) },
}));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ profile: role ? { role } : null }),
}));

import { RealizadoDaPublicacao, consultarRealizado } from "@/components/editorial/RealizadoDaPublicacao";

function montar(status = "published", publicationId = "pub-1") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <RealizadoDaPublicacao publicationId={publicationId} status={status} />
    </QueryClientProvider>,
  );
}

describe("Realizado da publicação", () => {
  beforeEach(() => {
    rpc.mockReset();
    role = "admin";
  });

  it.each([
    ["automatico", "Automático"],
    ["manual", "Manual (confirmação no painel)"],
    ["nao_confirmado", "Não confirmado"],
  ])("mostra %s pela RPC só leitura", async (realizado, rotulo) => {
    rpc.mockResolvedValue({ data: { realizado }, error: null });
    montar();
    await waitFor(() => expect(screen.getByTestId("realizado-da-publicacao").textContent).toContain(rotulo));
    expect(rpc).toHaveBeenCalledWith("editorial_publication_realized", { _publication_id: "pub-1" });
  });

  it("erro, valor estranho ou exceção viram Não confirmado", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { code: "42501" } });
    expect(await consultarRealizado("x")).toBe("nao_confirmado");
    rpc.mockResolvedValueOnce({ data: { realizado: "automatic" }, error: null });
    expect(await consultarRealizado("x")).toBe("nao_confirmado");
    rpc.mockRejectedValueOnce(new Error("rede"));
    expect(await consultarRealizado("x")).toBe("nao_confirmado");
  });

  it("não aparece nem consulta para não admin ou publicação não publicada", () => {
    role = "manager";
    const a = montar();
    expect(a.container.textContent).toBe("");
    a.unmount();
    role = "admin";
    const b = montar("scheduled");
    expect(b.container.textContent).toBe("");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("fica junto ao permalink no EditorialDetailSheet e não lê o plano delivery_mode", () => {
    const sheet = readFileSync(resolve(__dirname, "../components/editorial/EditorialDetailSheet.tsx"), "utf8");
    const iLink = sheet.indexOf("Ver publicação");
    const iReal = sheet.indexOf("<RealizadoDaPublicacao");
    expect(iLink).toBeGreaterThan(0);
    expect(iReal).toBeGreaterThan(iLink);
    expect(iReal - iLink).toBeLessThan(400);
    const comp = readFileSync(resolve(__dirname, "../components/editorial/RealizadoDaPublicacao.tsx"), "utf8");
    expect(comp).not.toMatch(/\.delivery_mode|["']delivery_mode["']/);
    expect(comp).not.toMatch(/\.(insert|update|upsert|delete)\(/);
  });
});

// Prova integrada opcional: PROVA_JSON aponta para o stdout salvo de
// docs/preview/2026-12-16-ensaio-realizado.mjs. Usa as linhas SQL reais e a
// resposta bruta da função no PGlite como retorno do mock rpc.
type LinhaProva = { id: string; delivery_mode: string; external_post_id: string | null };
type Prova = {
  id: string;
  antes: LinhaProva;
  depois: LinhaProva;
  resposta: { publication_id: string; realizado: string; motivo: string };
};

const PROVA_JSON = process.env.PROVA_JSON;

function lerProvas(caminho: string): Record<string, Prova> {
  const bruto = readFileSync(resolve(caminho), "utf8");
  const json = bruto.slice(bruto.indexOf("{"), bruto.lastIndexOf("}") + 1);
  const provas = JSON.parse(json).provas as Record<string, Prova> | undefined;
  if (!provas) throw new Error(`sem chave provas em ${caminho}`);
  return provas;
}

const ROTULO_ESPERADO: Record<string, string> = {
  automatico: "Automático",
  manual: "Manual (confirmação no painel)",
  nao_confirmado: "Não confirmado",
};

describe.skipIf(!PROVA_JSON)("Realizado da publicação — prova integrada (PROVA_JSON)", () => {
  const provas = PROVA_JSON ? lerProvas(PROVA_JSON) : {};

  beforeEach(() => {
    rpc.mockReset();
    role = "admin";
  });

  it.each(["101", "102", "103"])("caso %s usa o resultado SQL real", async (n) => {
    const prova = provas[n];
    expect(prova, `caso ${n} ausente em provas`).toBeTruthy();
    expect(prova.antes).toEqual(prova.depois);
    expect(prova.antes.delivery_mode).toBe(prova.depois.delivery_mode);
    expect(prova.resposta.publication_id).toBe(prova.id);

    rpc.mockImplementation(async (fn: string, args: { _publication_id: string }) =>
      fn === "editorial_publication_realized" && args._publication_id === prova.id
        ? { data: prova.resposta, error: null }
        : { data: null, error: { code: "P0002", message: "id inesperado" } },
    );

    try {
      montar("published", prova.id);
      const rotulo = ROTULO_ESPERADO[prova.resposta.realizado];
      expect(rotulo, `realizado fora do contrato: ${prova.resposta.realizado}`).toBeTruthy();
      const el = screen.getByTestId("realizado-da-publicacao");
      await waitFor(() => expect(el.textContent).toContain(rotulo));
      expect(rpc).toHaveBeenCalledTimes(1);
      expect(rpc).toHaveBeenCalledWith("editorial_publication_realized", { _publication_id: prova.id });
      console.log(
        JSON.stringify({
          caso: n,
          id: prova.id,
          plano_antes: prova.antes.delivery_mode,
          plano_depois: prova.depois.delivery_mode,
          external_post_id: prova.antes.external_post_id,
          resposta: prova.resposta,
          dom: el.textContent,
        }),
      );
    } finally {
      cleanup();
    }
  });
});
