import { beforeEach, describe, expect, it, vi } from "vitest";

const chamar = vi.fn();
vi.mock("@/lib/mesa/api", async (original) => ({
  ...(await original<typeof import("@/lib/mesa/api")>()),
  chamarFuncao: (...a: unknown[]) => chamar(...a),
}));

import { separarEmCamadas } from "@/components/ferramentas/ferramentasApi";

describe("Separar em camadas (Nano Banana 3)", () => {
  beforeEach(() => chamar.mockReset());

  it("pede camadas_separar na mesa-foto e devolve fundo e camadas do acervo", async () => {
    chamar.mockResolvedValue({
      camadas: [
        { ordem: 0, papel: "fundo", imagem: { id: "a", nome: "Foto (fundo)" }, url: "https://x/a.jpg" },
        { ordem: 1, papel: "camada", imagem: { id: "b", nome: "Foto (camada 1)" }, url: "https://x/b.png" },
      ],
      grupo: "g1",
      custo_usd: 0.143,
      saldo_usd: 9.5,
      avisos: [],
    });
    const r = await separarEmCamadas({ clientId: "cli", imagemId: "img" });
    expect(chamar).toHaveBeenCalledWith("mesa-foto", { acao: "camadas_separar", client_id: "cli", imagem_id: "img", resolucao: "2K" });
    expect(r.camadas.map((c) => [c.papel, c.imagemId])).toEqual([["fundo", "a"], ["camada", "b"]]);
    expect(r.custoUsd).toBeCloseTo(0.143);
  });

  it("na lâmina do Estúdio manda trabalho, ordem e versão", async () => {
    chamar.mockResolvedValue({ camadas: [] });
    await separarEmCamadas({ trabalhoId: "t1", ordem: 2, versao: 3 });
    expect(chamar).toHaveBeenCalledWith("mesa-foto", { acao: "camadas_separar", trabalho_id: "t1", ordem: 2, versao: 3, resolucao: "2K" });
  });

  it("resposta sem camadas vira lista vazia, sem quebrar", async () => {
    chamar.mockResolvedValue({});
    const r = await separarEmCamadas({ clientId: "cli", imagemId: "img" }, "1K");
    expect(r.camadas).toEqual([]);
    expect(r.saldoUsd).toBeNull();
  });
});
