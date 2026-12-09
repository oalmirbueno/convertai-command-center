import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import LogosDaMarca from "@/components/mesa/ContextoLogos";
import ImagemComZoom from "@/components/mesa/ImagemComZoom";
import { estiloDoFundoDaLogo, type FundoDaLogo } from "@/components/mesa/logoAnalise";
import type { KitDoContexto } from "@/components/mesa/contextoDoCliente";

// Dados falsos: nenhuma imagem real, nenhum acesso ao Storage.
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: vi.fn(), rpc: vi.fn(), functions: { invoke: vi.fn() }, storage: { from: vi.fn() } },
}));
vi.mock("@/components/mesa/MesaContexto", () => ({
  useMesa: () => ({ clientId: "cliente-teste", userId: "u1", clientName: "Cliente Teste" }),
  useMarcaDaMesa: () => ({ marca: null, marcas: [] }),
  useUrlDaMesa: (caminho?: string | null) => ({ data: caminho ? `/falsa/${caminho}` : undefined, isError: false }),
}));
vi.mock("@/components/mesa/ContextoMiniatura", () => ({ MiniaturaDoStorage: ({ alt }: { alt: string }) => <span>{alt}</span> }));
vi.mock("@/components/mesa/NavegadorDePastas", () => ({ default: () => null }));
vi.mock("@/components/mesa/ConferenciaDaLogo", () => ({ useConferenciaDaLogo: () => ({ conferir: vi.fn(), dialogo: null }) }));
vi.mock("@/components/mesa/Custo", () => ({ useAvisarErro: () => vi.fn() }));
vi.mock("@/components/clients/FotoDoCliente", () => ({ default: () => null }));

const kit = (campos: Partial<KitDoContexto>): KitDoContexto => ({
  client_id: "cliente-teste", paleta: null, logo_file_id: null, logo_path: null, logo_alt_path: null, logo_alt_file_id: null,
  estilo: null, regras: null, contexto: null, contexto_atualizado_em: null, ...campos,
});

function montar(k: KitDoContexto) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  // Tons já gravados (principal escura → fundo claro; alternativa clara → fundo escuro) e sem foto do Instagram.
  qc.setQueryData(["mesa", "kit-tons", "cliente-teste"], { logo: "escura", alt: "clara" });
  qc.setQueryData(["mesa", "foto-instagram", "cliente-teste", ""], null);
  return render(<QueryClientProvider client={qc}><LogosDaMarca kit={k} /></QueryClientProvider>);
}

const esperado = (f: FundoDaLogo) => {
  const el = document.createElement("div");
  Object.assign(el.style, estiloDoFundoDaLogo(f));
  return { cor: el.style.backgroundColor, tamanho: el.style.backgroundSize };
};
const doQuadro = () => {
  const q = document.querySelector<HTMLElement>("[data-ampliar-quadro]")!;
  return { cor: q.style.backgroundColor, tamanho: q.style.backgroundSize };
};
const trocarFundo = (rotulo: "principal" | "alternativa", vezes: number) => {
  for (let i = 0; i < vezes; i++) fireEvent.click(screen.getByRole("button", { name: new RegExp(`^Conferir a ${rotulo} em fundo`) }));
};
const fechar = async () => {
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
};

afterEach(cleanup);

describe("Logo ampliada com o fundo da miniatura", () => {
  it("mantém a escolha manual de cada item ao abrir e navegar, mesmo com o mesmo arquivo nas duas", async () => {
    montar(kit({ logo_path: "c/marca/logo.png", logo_alt_path: "c/marca/logo.png" }));
    trocarFundo("principal", 2); // claro → escuro → xadrez
    trocarFundo("alternativa", 2); // escuro → xadrez → claro

    fireEvent.click(screen.getByRole("button", { name: "Ver logo principal maior" }));
    expect(screen.getByText("1 de 2")).toBeInTheDocument();
    expect(doQuadro()).toEqual(esperado("xadrez"));
    // Só o quadro da imagem recebe o fundo; a barra de zoom e a janela não.
    expect(screen.getByRole("toolbar").style.backgroundColor).toBe("");
    expect(screen.getByRole("dialog").style.backgroundColor).toBe("");

    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(screen.getByText("2 de 2")).toBeInTheDocument();
    expect(doQuadro()).toEqual(esperado("claro"));
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    expect(doQuadro()).toEqual(esperado("xadrez"));
    await fechar();

    fireEvent.click(screen.getByRole("button", { name: "Ver logo alternativa maior" }));
    expect(screen.getByText("2 de 2")).toBeInTheDocument();
    expect(doQuadro()).toEqual(esperado("claro"));
  });

  it("abre só a alternativa no índice dela, com o fundo automático e depois o manual", async () => {
    montar(kit({ logo_alt_path: "c/marca/alt.png" }));
    fireEvent.click(screen.getByRole("button", { name: "Ver logo alternativa maior" }));
    expect(screen.getAllByText("Logo alternativa").length).toBeGreaterThan(0);
    expect(doQuadro()).toEqual(esperado("escuro"));
    await fechar();

    trocarFundo("alternativa", 1); // escuro → xadrez
    fireEvent.click(screen.getByRole("button", { name: "Ver logo alternativa maior" }));
    expect(doQuadro()).toEqual(esperado("xadrez"));
  });

  it("sem fundo pedido, o quadro do zoom continua só com a classe padrão", () => {
    render(<ImagemComZoom src="/a.jpg" alt="Foto" largura={400} altura={500} onProporcao={vi.fn()} />);
    const q = document.querySelector<HTMLElement>("[data-ampliar-quadro]")!;
    expect(q.className).toContain("bg-secondary/40");
    expect(q.style.backgroundColor).toBe("");
    expect(q.style.backgroundImage).toBe("");
  });
});
