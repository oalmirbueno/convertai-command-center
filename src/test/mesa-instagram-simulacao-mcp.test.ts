import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import * as daTela from "@/components/mesa/instagram/calendario-da-grade";
import {
  dataEfetiva,
  itemEnxutoDaSimulacao,
  ordemPorData,
  PROXIMOS_NA_SIMULACAO,
  proximosDaSimulacao,
  travaDoItem,
  type ItemDoCalendario,
} from "../../supabase/functions/mesa-instagram/modulos/ordem-da-simulacao";
import {
  cabeNoOrcamentoDaCor,
  corDeFundoDosPixels,
  EXPLICACAO_SEM_COR_DE_FUNDO,
  ORCAMENTO_DE_PIXELS_DA_COR,
} from "../../supabase/functions/mesa-instagram/modulos/cor-de-fundo-da-capa";
import { ACOES_DA_PONTE, acaoPermitida } from "../../supabase/functions/mcp-server/modulos/mcp-mesas-ponte";

/**
 * MCP 2.51 (02/12/2026): a leitura aceleriq_simulacao_grade. Os próximos 12 da
 * simulação saem da mesma regra da tela; a cor de fundo só vem quando medida
 * nos pixels da capa; a ação da função é só leitura.
 */

const raiz = resolve(__dirname, "../..");
const ler = (rel: string) => readFileSync(resolve(raiz, rel), "utf8");
const TRAVESSAO = new RegExp("[" + String.fromCharCode(8212, 8211) + "]");

type Item = ItemDoCalendario & { data_confirmada: boolean; imagem: { bucket: string; caminho: string }; laminas: string[]; legenda: string };

const item = (id: string, data: string | null, extra: Partial<Item> = {}): Item => ({
  id,
  titulo: `Post ${id}`,
  formato: "carrossel",
  origem: "arte",
  data,
  data_confirmada: !!data,
  estado: "aprovado",
  peca: { id: `trabalho-${id}`, entrega_status: "aprovado" },
  publicacao: null,
  imagem: { bucket: "mesa", caminho: `cliente/artes/${id}.png` },
  laminas: [`cliente/artes/${id}.png`],
  legenda: "Legenda que não sai pelo MCP",
  ...extra,
});

/** 15 posts na ordem em que a grade planejada devolve (mais recém-mexido primeiro), com e sem data. */
const grade: Item[] = [
  item("a", "2026-12-10T14:30:00.000Z"),
  item("b", null),
  item("c", "2026-12-04T14:30:00.000Z"),
  item("d", "2026-12-20T14:30:00.000Z"),
  item("e", null),
  item("f", "2026-12-03T14:30:00.000Z", { publicacao: { status: "scheduled" } }),
  item("g", "2026-12-12T14:30:00.000Z"),
  item("h", "2026-12-05T14:30:00.000Z"),
  item("i", "2026-12-06T14:30:00.000Z"),
  item("j", "2026-12-07T14:30:00.000Z"),
  item("k", "2026-12-08T14:30:00.000Z"),
  item("l", "2026-12-09T14:30:00.000Z"),
  item("m", "2026-12-11T14:30:00.000Z"),
  item("n", "2026-12-13T14:30:00.000Z"),
  item("o", "2026-12-04T14:30:00.000Z"),
];

describe("simulação da grade: a mesma ordem da tela", () => {
  it("a tela e a função leem a mesma regra (um arquivo só)", () => {
    expect(daTela.ordemPorData).toBe(ordemPorData);
    expect(daTela.dataEfetiva).toBe(dataEfetiva);
    expect(daTela.travaDoItem).toBe(travaDoItem);
    const tela = ler("src/components/mesa/instagram/calendario-da-grade.ts");
    expect(tela).toContain("supabase/functions/mesa-instagram/modulos/ordem-da-simulacao.ts");
    expect(tela).not.toContain("export function ordemPorData");
  });

  it("os próximos 12: por data crescente, empate na ordem da grade, sem data no fim", () => {
    const proximos = proximosDaSimulacao(grade);
    expect(PROXIMOS_NA_SIMULACAO).toBe(12);
    expect(proximos.map((i) => i.id)).toEqual(["f", "c", "o", "h", "i", "j", "k", "l", "a", "m", "g", "n"]);
    // É exatamente o começo do que a tela mostra em Simulação (naSimulacao sem rascunho).
    expect(proximos.map((i) => i.id)).toEqual(ordemPorData(grade, {}).slice(0, 12).map((i) => i.id));
    // Os sem data (b, e) e o mais distante (d) ficam para depois dos 12.
    expect(ordemPorData(grade, {}).slice(12).map((i) => i.id)).toEqual(["d", "b", "e"]);
  });

  it("nunca passa de 12 e aceita pedir menos", () => {
    expect(proximosDaSimulacao(grade, 50)).toHaveLength(12);
    expect(proximosDaSimulacao(grade, 3).map((i) => i.id)).toEqual(["f", "c", "o"]);
    expect(proximosDaSimulacao(grade, 0)).toEqual([]);
    expect(proximosDaSimulacao([], 12)).toEqual([]);
  });

  it("com o rascunho e os tirados da simulação, é a conta de usePlanejamento", () => {
    const rascunho = { b: "2026-12-01T14:30:00.000Z", f: "2026-12-30T14:30:00.000Z" };
    const proximos = proximosDaSimulacao(grade, 12, rascunho, ["c"]);
    // b ganha a data do rascunho e vai para a frente; f está agendado (travado) e ignora o rascunho; c saiu.
    expect(proximos.slice(0, 3).map((i) => [i.id, i.data])).toEqual([
      ["b", "2026-12-01T14:30:00.000Z"],
      ["f", "2026-12-03T14:30:00.000Z"],
      ["o", "2026-12-04T14:30:00.000Z"],
    ]);
    expect(proximos.some((i) => i.id === "c")).toBe(false);
  });

  it("o item que sai é enxuto: sem caminho, legenda, lâminas, peça ou publicação", () => {
    const enxuto = itemEnxutoDaSimulacao(grade[0], 1);
    expect(Object.keys(enxuto)).toEqual(["posicao", "id", "titulo", "data", "data_confirmada", "formato"]);
    expect(enxuto).toEqual({ posicao: 1, id: "a", titulo: "Post a", data: "2026-12-10T14:30:00.000Z", data_confirmada: true, formato: "carrossel" });
    expect(itemEnxutoDaSimulacao(grade[1], 2)).toMatchObject({ data: null, data_confirmada: false });
    const texto = JSON.stringify(proximosDaSimulacao(grade).map((i, k) => itemEnxutoDaSimulacao(i, k + 1)));
    for (const proibido of ["caminho", "bucket", "legenda", "Legenda", "laminas", ".png", "trabalho-", "peca"]) expect(texto).not.toContain(proibido);
  });
});

/** Uma imagem RGBA de teste, pixel a pixel. */
function tela(largura: number, altura: number, pintar: (x: number, y: number) => [number, number, number, number]) {
  const data = new Uint8ClampedArray(largura * altura * 4);
  for (let y = 0; y < altura; y++) {
    for (let x = 0; x < largura; x++) {
      const [r, g, b, a] = pintar(x, y);
      const i = (y * largura + x) * 4;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = a;
    }
  }
  return { data, largura, altura };
}

const canais = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

describe("cor de fundo da capa: medida ou null com o motivo", () => {
  it("fundo liso com texto no meio: a cor da borda, em hex", () => {
    const capa = tela(64, 80, (x, y) => (x > 16 && x < 48 && y > 30 && y < 50 ? [255, 255, 255, 255] : [26, 43, 60, 255]));
    expect(corDeFundoDosPixels(capa)).toEqual({ cor_de_fundo: "#1A2B3C", cor_de_fundo_fonte: "pixels_da_capa", cor_de_fundo_motivo: null });
  });

  it("cópia JPEG (ruído leve) e um elemento encostando na borda ainda são fundo liso", () => {
    const capa = tela(96, 120, (x, y) => {
      if (y === 0 && x < 10) return [250, 250, 250, 255];
      const ruido = ((x * 7 + y * 13) % 5) - 2;
      return [200 + ruido, 30 + ruido, 40 + ruido, 255];
    });
    const lida = corDeFundoDosPixels(capa);
    expect(lida.cor_de_fundo_fonte).toBe("pixels_da_capa");
    const [r, g, b] = canais(lida.cor_de_fundo as string);
    expect(Math.abs(r - 200)).toBeLessThanOrEqual(3);
    expect(Math.abs(g - 30)).toBeLessThanOrEqual(3);
    expect(Math.abs(b - 40)).toBeLessThanOrEqual(3);
  });

  it("foto ou degradê: não há cor a afirmar", () => {
    const degrade = tela(64, 80, (x, y) => [Math.round((x / 63) * 255), Math.round((y / 79) * 255), 128, 255]);
    expect(corDeFundoDosPixels(degrade)).toEqual({ cor_de_fundo: null, cor_de_fundo_fonte: null, cor_de_fundo_motivo: "fundo_nao_solido" });
    const metades = tela(64, 80, (x) => (x < 32 ? [20, 20, 20, 255] : [240, 240, 240, 255]));
    expect(corDeFundoDosPixels(metades).cor_de_fundo).toBeNull();
    expect(corDeFundoDosPixels(metades).cor_de_fundo_motivo).toBe("fundo_nao_solido");
  });

  it("borda transparente, imagem pequena demais ou pixels faltando: null com o motivo certo", () => {
    const transparente = tela(64, 80, (x, y) => (x > 8 && x < 56 && y > 8 && y < 72 ? [10, 200, 90, 255] : [0, 0, 0, 0]));
    expect(corDeFundoDosPixels(transparente).cor_de_fundo_motivo).toBe("capa_transparente");
    expect(corDeFundoDosPixels(tela(4, 4, () => [0, 0, 0, 255])).cor_de_fundo_motivo).toBe("capa_nao_lida");
    expect(corDeFundoDosPixels({ data: new Uint8ClampedArray(10), largura: 64, altura: 80 }).cor_de_fundo_motivo).toBe("capa_nao_lida");
    expect(corDeFundoDosPixels(null).cor_de_fundo_motivo).toBe("capa_nao_lida");
  });

  it("todo motivo tem frase, e o orçamento cobre 12 cópias leves sem abrir 12 originais", () => {
    for (const m of ["fundo_nao_solido", "capa_transparente", "capa_nao_lida", "limite_de_leitura", "nao_medida"] as const) {
      expect(EXPLICACAO_SEM_COR_DE_FUNDO[m].length).toBeGreaterThan(20);
      expect(EXPLICACAO_SEM_COR_DE_FUNDO[m]).not.toMatch(TRAVESSAO);
    }
    // 12 cópias leves de 640 px (4:5 e quadrada) cabem.
    expect(12 * 512 * 640).toBeLessThanOrEqual(ORCAMENTO_DE_PIXELS_DA_COR);
    expect(12 * 640 * 640).toBeLessThanOrEqual(ORCAMENTO_DE_PIXELS_DA_COR);
    // 12 originais 1080 x 1350 não cabem: a função para antes do limite de CPU.
    expect(12 * 1080 * 1350).toBeGreaterThan(ORCAMENTO_DE_PIXELS_DA_COR);
    expect(cabeNoOrcamentoDaCor({ largura: 1080, altura: 1350 }, ORCAMENTO_DE_PIXELS_DA_COR)).toBe(true);
    expect(cabeNoOrcamentoDaCor({ largura: 1080, altura: 1350 }, 1_000_000)).toBe(false);
    expect(cabeNoOrcamentoDaCor(null, ORCAMENTO_DE_PIXELS_DA_COR)).toBe(false);
    expect(cabeNoOrcamentoDaCor({ largura: 0, altura: 10 }, ORCAMENTO_DE_PIXELS_DA_COR)).toBe(false);
  });
});

describe("a ação simulacao_grade da função é só leitura", () => {
  const funcao = ler("supabase/functions/mesa-instagram/index.ts");
  const inicio = funcao.indexOf("async function baixarDoPainel");
  const fim = funcao.indexOf("const ACOES:");
  const bloco = funcao.slice(inicio, fim);

  it("está registrada, fora das ações longas, e reutiliza a grade e a ordem do painel", () => {
    expect(inicio).toBeGreaterThan(-1);
    expect(fim).toBeGreaterThan(inicio);
    expect(funcao).toContain("simulacao_grade: simulacaoDaGrade,");
    expect(funcao).toMatch(/const ACOES_LONGAS = new Set\(\[[^\]]*\]\)/);
    expect((funcao.match(/const ACOES_LONGAS = new Set\(\[[^\]]*\]\)/) as RegExpMatchArray)[0]).not.toContain("simulacao_grade");
    expect(bloco).toContain("const c = await abrir(ch, corpo);");
    expect(bloco).toContain("gradePlanejada(c.clientId, c.marca, c.marcas)");
    expect(bloco).toContain("proximosDaSimulacao(grade, PROXIMOS_NA_SIMULACAO)");
    expect(bloco).toContain("itemEnxutoDaSimulacao(i, k + 1)");
    // Conta ou marca que não é do cliente é recusada, nunca trocada pela principal.
    expect(bloco).toContain('"conta_nao_encontrada"');
    expect(bloco).toContain('"marca_nao_encontrada"');
  });

  it("não grava, não chama a Meta nem IA, não assina link e só lê o Storage do painel", () => {
    for (const proibido of [".insert(", ".upsert(", ".update(", ".delete(", ".upload(", ".rpc(", "fetch(", "GRAPH", "chamarTexto", "chamarImagem", "jevPerguntar", "cobrarJev", "createSignedUrl", "previaDoPerfil", "gravarPlano", "gravarMensagens"]) {
      expect(bloco, proibido).not.toContain(proibido);
    }
    expect(bloco).toContain(".storage.from(bucket).download(caminho)");
    // A imagem só é aberta sob demanda (FN-01) e dentro do orçamento de pixels.
    expect(funcao).toContain('import { decodificar, dimensoesDoCabecalho } from "../_shared/imagem-sob-demanda.ts";');
    expect(bloco).toContain("cabeNoOrcamentoDaCor(dim, restante)");
    expect(bloco).toContain("corDeFundoDosPixels(");
  });

  it("os arquivos novos seguem a casa: sem travessão", () => {
    for (const f of [
      "supabase/functions/mesa-instagram/modulos/ordem-da-simulacao.ts",
      "supabase/functions/mesa-instagram/modulos/cor-de-fundo-da-capa.ts",
      "supabase/functions/mcp-server/modulos/simulacao-da-grade.ts",
      "supabase/functions/mcp-server/modulos/aprovacoes-recentes.ts",
    ]) {
      expect(ler(f), f).not.toMatch(TRAVESSAO);
    }
    expect(bloco).not.toMatch(TRAVESSAO);
  });
});

describe("a ponte do MCP só abre a leitura da mesa-instagram", () => {
  it("simulacao_grade passa; ações que gravam ou gastam ficam fora", () => {
    expect([...ACOES_DA_PONTE["mesa-instagram"]]).toEqual(["simulacao_grade"]);
    expect(acaoPermitida("mesa-instagram", "simulacao_grade")).toBe(true);
    for (const fora of ["painel", "salvar_ordem", "gerar_capa", "bio", "conversar", "foto_do_perfil", "arquivar_capa", "adicionar_rede", "executar_acao_agente"]) {
      expect(acaoPermitida("mesa-instagram", fora), fora).toBe(false);
    }
  });
});
