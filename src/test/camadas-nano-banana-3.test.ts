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
    expect(chamar).toHaveBeenCalledWith("mesa-foto", { acao: "camadas_separar", client_id: "cli", imagem_id: "img", resolucao: "1K" });
    expect(r.camadas.map((c) => [c.papel, c.imagemId])).toEqual([["fundo", "a"], ["camada", "b"]]);
    expect(r.custoUsd).toBeCloseTo(0.143);
  });

  it("na lâmina do Estúdio manda trabalho, ordem e versão", async () => {
    chamar.mockResolvedValue({ camadas: [] });
    await separarEmCamadas({ trabalhoId: "t1", ordem: 2, versao: 3 });
    expect(chamar).toHaveBeenCalledWith("mesa-foto", { acao: "camadas_separar", trabalho_id: "t1", ordem: 2, versao: 3, resolucao: "1K" });
  });

  it("resposta sem camadas vira lista vazia, sem quebrar", async () => {
    chamar.mockResolvedValue({});
    const r = await separarEmCamadas({ clientId: "cli", imagemId: "img" }, "1K");
    expect(r.camadas).toEqual([]);
    expect(r.saldoUsd).toBeNull();
  });
});

import { acertaCamada, caixaDoAlfa } from "@/components/ferramentas/EditorDeCamadas";

describe("Editor de camadas: seleção pelo pixel visível", () => {
  // 4x4 com só o quadrado do meio (1..2) visível.
  const dados = new Uint8ClampedArray(4 * 4 * 4);
  for (const [x, y] of [[1, 1], [2, 1], [1, 2], [2, 2]]) dados[(y * 4 + x) * 4 + 3] = 255;
  const alfa = { largura: 4, altura: 4, dados };

  it("a caixa cobre só o que aparece", () => {
    expect(caixaDoAlfa(alfa)).toEqual([0.25, 0.25, 0.75, 0.75]);
    expect(caixaDoAlfa(null)).toEqual([0, 0, 1, 1]);
  });

  it("clique no transparente não seleciona; no elemento seleciona, mesmo movido e ampliado", () => {
    const c = { x: 0, y: 0, s: 1, alfa, caixa: caixaDoAlfa(alfa) };
    expect(acertaCamada(c, 0.1, 0.1)).toBe(false);
    expect(acertaCamada(c, 0.5, 0.5)).toBe(true);
    const movida = { ...c, x: 0.5, y: 0.5, s: 0.5 };
    expect(acertaCamada(movida, 0.5, 0.5)).toBe(false);
    expect(acertaCamada(movida, 0.75, 0.75)).toBe(true);
  });
});

describe("encaixe das camadas no quadro (09/12)", () => {
  it("mesma proporção ocupa o quadro todo; 1:1 sobre 4:5 fica centrada sem esticar", async () => {
    const { encaixe } = await import("@/components/ferramentas/EditorDeCamadas");
    expect(encaixe(0.8, 0.8)).toEqual({ x: 0, y: 0, base: [1, 1] });
    const e = encaixe(1, 0.8);
    expect(e.x).toBe(0);
    expect(e.base[0]).toBe(1);
    expect(e.base[1]).toBeCloseTo(0.8);
    expect(e.y).toBeCloseTo(0.1);
  });
});

describe("editor de camadas: nomes e ímã (10/12)", () => {
  it("nome legível da camada e do arquivo", async () => {
    const { rotuloDaCamada, nomeDoArquivo } = await import("@/components/ferramentas/EditorDeCamadas");
    expect(rotuloDaCamada({ papel: "camada", ordem: 2, nome: "Lâmina 1 v1 (Xícara)" })).toBe("Xícara");
    expect(rotuloDaCamada({ papel: "camada", ordem: 3, nome: "Lâmina 1 v1 (camada 3)" })).toBe("Elemento 3");
    expect(rotuloDaCamada({ papel: "fundo", ordem: 0, nome: "x (fundo)" })).toBe("Fundo");
    expect(nomeDoArquivo({ papel: "camada", ordem: 1, nome: "Arte (Título principal)" })).toBe("titulo-principal.png");
  });
  it("ímã puxa a borda ou o centro mais perto e ignora o que está longe", async () => {
    const { ima } = await import("@/components/ferramentas/EditorDeCamadas");
    expect(ima([0.3, 0.495, 0.69], [0, 0.5, 1], 0.01)).toEqual({ ajuste: expect.closeTo(0.005, 6), alvo: 0.5 });
    expect(ima([0.3, 0.4], [0, 0.5, 1], 0.01)).toBeNull();
  });
});
