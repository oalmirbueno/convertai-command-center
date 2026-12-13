import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createElement as h } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 04/12/2026, Estúdio (pedido integral e referência como estilo). Só fixtures
 * sintéticas e gerador simulado (nenhuma conta, modelo ou rede).
 * 1. O pedido multilinha chega inteiro (com a última restrição) ao diretor e ao
 *    gerador, nas duas rotas; a copy explícita fica em bloco próprio e, literal,
 *    não é reescrita nem enxugada; acima do teto, erro claro (nada cortado).
 * 2. Até 3 referências, Estilo como padrão (sem molde, grade, coordenadas,
 *    cena, inventário nem base); a 4ª é sinalizada; o teto do modelo dá
 *    precedência a foto, logo, selo e base; Fazer igual (Idêntica) preservado.
 * 3. Arte Ads: só a fidelidade visual; a fidelidade de conteúdo da Arte rápida
 *    fica independente das referências de estilo.
 * 4. Composição comum: respiro e contraste por cor e peso; caixa, painel, faixa
 *    ou tarja só quando o pedido ou o kit pedem.
 */

const mock = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => {
  const consulta = () => {
    const b: any = {};
    for (const m of ["select", "eq", "neq", "not", "in", "is", "or", "contains", "limit", "range", "order", "update", "insert", "textSearch", "ilike"]) b[m] = () => b;
    b.maybeSingle = () => Promise.resolve({ data: null, error: null });
    b.single = () => Promise.resolve({ data: null, error: null });
    b.then = (ok: any, erro: any) => Promise.resolve({ data: [], error: null, count: 0 }).then(ok, erro);
    return b;
  };
  return {
    supabase: {
      functions: { invoke: mock.invoke },
      rpc: vi.fn(() => Promise.resolve({ data: null, error: null })),
      from: () => consulta(),
      storage: { from: () => ({ createSignedUrl: () => Promise.resolve({ data: null, error: new Error("sem") }), upload: () => Promise.resolve({ data: {}, error: null }) }) },
      auth: { getSession: () => Promise.resolve({ data: { session: null } }) },
    },
  };
});
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn(), message: vi.fn() } }));

import { corpoDoPreparar } from "@/components/mesa/estudioUtil";
import { TooltipProvider } from "@/components/ui/tooltip";
import { MesaProvider, type MesaValor } from "@/components/mesa/MesaContexto";
import ReferenciasDoEstudio, { MAX_NO_ESTUDIO } from "@/components/mesa/ReferenciasDoEstudio";
import { fidelidadeDaLamina as fidelidadeNaTela, papelDaReferencia } from "@/components/mesa/fidelidadeDaReferencia";
import { MAX_REFERENCIAS_DO_CRIATIVO, referenciaQueSai } from "@/components/mesa-ads/ReferenciasDoCriativo";
import {
  anexosDaLamina,
  blocosDoTexto,
  type CardDirecao,
  layoutPadrao,
  type MarcaParaDirecao,
  MAX_ANEXOS_DA_LAMINA,
  promptDaLamina,
  promptDoReplicar,
  type TipoDoAnexo,
} from "../../supabase/functions/_shared/direcao-arte";
import {
  FIDELIDADE_PADRAO,
  fidelidadeDaLamina,
  MAX_REFERENCIAS_DE_ESTILO,
  rotuloDaReferenciaDeEstilo,
  rotuloDaReferenciaNaFidelidade,
} from "../../supabase/functions/_shared/fidelidade-da-referencia";
import {
  aplicarCopyLiteral,
  blocoDoPedidoParaOGerador,
  copyDoPedido,
  copyGravada,
  copyPorLamina,
  erroDoTamanhoDoPedido,
  MAX_CHARS_DO_PEDIDO_INTEGRAL,
  lerPedidoConfirmado,
  ordensLiterais,
  pedidoConfirmadoDaLamina,
  pedidoIntegral,
  pedeCaixaNoTexto,
} from "../../supabase/functions/estudio-arte/modulos/pedido-integral";
import {
  arteRapidaDa,
  corpoDaArteRapida,
  decidirArteRapida,
  INSTRUCOES_DA_ARTE_RAPIDA,
  MAX_CHARS_DO_PEDIDO,
  normalizarPedidoDaArteRapida,
  pedidoParaODiretor,
  pedidoPassaDoLimite,
  pedidoProntoParaIr,
} from "../../supabase/functions/estudio-arte/modulos/arte-rapida";
import { blocoDasReferenciasDeEstilo, referenciasNoTeto } from "../../supabase/functions/estudio-arte/modulos/referencias-do-pedido";
import { enxugarMiolo } from "../../supabase/functions/estudio-arte/composicao-dinamica";
import { precisaEnxugarNaGeracao } from "../../supabase/functions/estudio-arte/texto-da-lamina";
import { revisarConteudo } from "../../supabase/functions/estudio-arte/modulos/conteudo-especifico";
import { CONHECIMENTO_DIRETOR, PADRAO_NA_IMAGEM } from "../../supabase/functions/estudio-arte/modulos/conhecimento-design";
import { referenciasDaPecaComPadrao } from "../../supabase/functions/_shared/padrao-da-campanha";
import { CASOS_DO_REPLICAR, MARCA_CASO } from "./fixtures/replicarCasos";

const CLIENTE = "11111111-1111-4111-8111-111111111111";
const ler = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8").replace(/\r\n/g, "\n");
const estudio = ler("supabase/functions/estudio-arte/index.ts");
const corpoDe = (nome: string, fim: string) => estudio.slice(estudio.indexOf(`async function ${nome}(`), estudio.indexOf(fim, estudio.indexOf(`async function ${nome}(`) + 10));
const gerar = estudio.slice(estudio.indexOf("async function gerarCard("), estudio.indexOf("async function gravarVersao("));
const HOJE_IDENTICA = JSON.parse(ler("src/test/fixtures/replicar-identica-hoje.json")) as { replicar: { prompt: string }[] };

// Pedido longo e multilinha, sintético, com a copy literal e a última restrição no fim.
const LINHAS = Array.from({ length: 120 }, (_, i) => `Linha ${i + 1} do briefing: a clínica atende de segunda a sábado, com hora marcada pelo site.`);
const PEDIDO_LONGO = [
  "Arte única para a campanha de dezembro.",
  ...LINHAS,
  "",
  "Copy (literal):",
  "Seu sorriso merece dezembro",
  "Avaliação gratuita até dia 20",
  "",
  "Restrição final: nada de vermelho e nenhuma pessoa de jaleco na cena.",
].join("\n");

const MARCA: MarcaParaDirecao = {
  nomeCliente: "Clínica sintética",
  paleta: [{ nome: "Azul", hex: "#1D3557", papel: "fundo" }, { nome: "Creme", hex: "#F1FAEE", papel: "texto" }, { nome: "Laranja", hex: "#E76F51", papel: "destaque" }],
  estilo: null,
  regras: null,
  fontes: [{ nome: "Fonte Título", papel: "titulo" }, { nome: "Fonte Texto", papel: "texto" }],
  temLogo: true,
};
const capa = (texto: string): CardDirecao => ({
  ordem: 1,
  funcao: "capa",
  texto_exato: texto,
  blocos: blocosDoTexto(texto, "capa"),
  layout: layoutPadrao("capa", 1, 1),
  composicao: "",
  ilustracao: "",
  prompt_imagem: "",
});

// ------------------------------------------------------------------ 1. pedido integral

describe("1. pedido multilinha longo, última restrição e copy literal", () => {
  it("o pedido fica inteiro, com as quebras de linha e a última restrição (sem o corte de 3.000)", () => {
    expect(PEDIDO_LONGO.length).toBeGreaterThan(9_000);
    expect(PEDIDO_LONGO.length).toBeLessThan(MAX_CHARS_DO_PEDIDO_INTEGRAL);
    expect(MAX_CHARS_DO_PEDIDO).toBe(MAX_CHARS_DO_PEDIDO_INTEGRAL);
    const p = normalizarPedidoDaArteRapida({ pedido: PEDIDO_LONGO.replace(/\n/g, "\r\n"), peca: "unica" }, CLIENTE);
    expect(p.pedido).toBe(PEDIDO_LONGO);
    expect(p.pedido.split("\n").pop()).toBe("Restrição final: nada de vermelho e nenhuma pessoa de jaleco na cena.");
    // A tela não corta o corpo; o gravado volta igual.
    expect(corpoDoPreparar("pauta-sintetica", { modo: "diretor", pedido: PEDIDO_LONGO, laminas: 1, continuo: false }).instrucao).toBe(PEDIDO_LONGO);
    expect(corpoDaArteRapida({ clientId: CLIENTE, pedido: PEDIDO_LONGO, peca: "unica", campanha: null, arquivos: [], documentos: [] }).pedido).toBe(PEDIDO_LONGO);
    expect(arteRapidaDa({ arte_rapida: { pedido: PEDIDO_LONGO, peca: "unica", arquivos: [] } })!.pedido).toBe(PEDIDO_LONGO);
  });

  it("acima do teto: erro claro, nada cortado; a tela segura o botão", () => {
    const enorme = "x".repeat(MAX_CHARS_DO_PEDIDO_INTEGRAL + 1);
    expect(erroDoTamanhoDoPedido(PEDIDO_LONGO)).toBeNull();
    const erro = erroDoTamanhoDoPedido(enorme)!;
    expect(erro).toContain("Nada foi cortado");
    expect(erro).toContain("12.000");
    expect(pedidoPassaDoLimite(enorme)).toBe(true);
    expect(pedidoProntoParaIr(enorme, 0, 0)).toBe(false);
    expect(pedidoProntoParaIr(PEDIDO_LONGO, 0, 0)).toBe(true);
    expect(pedidoIntegral("  a  \r\n\r\n  b\t \n")).toBe("a\n\n  b");
  });

  it("a copy explícita sai das instruções, em bloco próprio, literal quando pedida", () => {
    const { instrucoes, copy } = copyDoPedido(PEDIDO_LONGO);
    expect(copy).toEqual({ texto: "Seu sorriso merece dezembro\nAvaliação gratuita até dia 20", literal: true });
    expect(instrucoes).not.toContain("Seu sorriso merece dezembro");
    expect(instrucoes.split("\n").pop()).toBe("Restrição final: nada de vermelho e nenhuma pessoa de jaleco na cena.");
    expect(instrucoes).toContain("Linha 120 do briefing");
    // Sem rótulo: o pedido todo são as instruções.
    expect(copyDoPedido("faz um post do Natal\nsem vermelho")).toEqual({ instrucoes: "faz um post do Natal\nsem vermelho", copy: null });
    // Copy sem pedido de literal: base do texto; "não mude a copy" torna literal.
    expect(copyDoPedido("Texto da arte: Promoção de verão").copy).toEqual({ texto: "Promoção de verão", literal: false });
    expect(copyDoPedido("Texto da arte: \"Promoção de verão\"\nNão mude a copy").copy).toEqual({ texto: "Promoção de verão", literal: true });
    expect(copyGravada({ texto: "A\nB", literal: true })).toEqual({ texto: "A\nB", literal: true });
    expect(copyGravada({ texto: "" })).toBeNull();
  });

  it("o diretor recebe o pedido inteiro e a copy em bloco separado; as regras dizem literal", () => {
    const { copy } = copyDoPedido(PEDIDO_LONGO);
    const ctx = pedidoParaODiretor({ pedido: PEDIDO_LONGO, peca: "unica", arquivos: [], copy }, []) as Record<string, any>;
    expect(ctx.pedido).toBe(PEDIDO_LONGO);
    expect(ctx.copy_da_equipe).toEqual({ texto: "Seu sorriso merece dezembro\nAvaliação gratuita até dia 20", literal: true });
    // Sem copy: o contexto é o de sempre (sem a chave).
    expect("copy_da_equipe" in (pedidoParaODiretor({ pedido: "x", peca: "unica", arquivos: [] }, []) as object)).toBe(false);
    expect(INSTRUCOES_DA_ARTE_RAPIDA).toContain("palavra por palavra, sem resumir, reescrever, encurtar nem acrescentar");
    expect(INSTRUCOES_DA_ARTE_RAPIDA).toContain("A última linha (ou restrição) vale tanto quanto a primeira.");
    expect(arteRapidaDa({ arte_rapida: { pedido: "x", peca: "unica", arquivos: [], copy } })!.copy).toEqual(copy);
    expect("copy" in arteRapidaDa({ arte_rapida: { pedido: "x", peca: "unica", arquivos: [] } })!).toBe(false);
  });

  it("preserva a copy entre aspas e mantém a última instrução fora dela", () => {
    expect(copyDoPedido("Copy literal: “Título com — travessão\n\nFrase final”\nSem faixa atrás do título")).toEqual({
      copy: { texto: "Título com — travessão\n\nFrase final", literal: true },
      instrucoes: "Sem faixa atrás do título",
    });
    expect(copyDoPedido("Texto exato: Frase breve\nSem faixa atrás do título").instrucoes).toBe("Sem faixa atrás do título");
    const extracao = copyDoPedido("Copy literal:\nLâmina 1: Capa\n\nLâmina 2: Encerramento\n\nVisual: use papel reciclado");
    expect(copyPorLamina(extracao.copy!.texto, [1, 2])).toEqual({ 1: "Capa", 2: "Encerramento" });
  });

  it("aplicação e plano persistem a confirmação no escopo, e só a ordem vigente chega à lâmina", () => {
    const anterior = { texto: "Cor fria", em: 1 };
    const posterior = { texto: "Use coral.\nSem faixa atrás do título.", em: 2 };
    expect(pedidoConfirmadoDaLamina(anterior, posterior)).toEqual(posterior);
    expect(pedidoConfirmadoDaLamina(posterior, anterior)).toEqual(posterior);
    expect(pedidoConfirmadoDaLamina(undefined, anterior)).toEqual(anterior);
    expect(lerPedidoConfirmado({ ...posterior, em: "2" })).toBeNull();
    const aplicar = corpoDe("aplicarMudancas", "\nasync function ");
    expect(aplicar).toContain("confirmarPedidoNaDirecao(r.direcao, pedido, alvo)");
    expect(aplicar).toContain("todasAprovadas && alvoUnico !== null ? guardado : null");
    expect(corpoDe("planoPasso", "\nasync function ")).toContain("confirmarPedidoNaDirecao(x.direcao, pedido, [ordem])");
  });

  it("copy literal: entra palavra por palavra na lâmina certa e fica marcada", () => {
    const literal = copyDoPedido(PEDIDO_LONGO).copy;
    const unica = aplicarCopyLiteral([capa("Texto do diretor")], literal, blocosDoTexto);
    expect(unica.literais).toEqual([1]);
    expect(unica.cards[0].texto_exato).toBe("Seu sorriso merece dezembro\nAvaliação gratuita até dia 20");
    expect(unica.cards[0].texto_literal).toBe(true);
    const tres = [1, 2, 3].map((o) => ({ ...capa(`Diretor ${o}`), ordem: o, funcao: o === 1 ? "capa" : o === 3 ? "cta" : "conteudo" }));
    const porLamina = aplicarCopyLiteral(tres, { texto: "Lâmina 1: Gancho da capa\nLâmina 3: Agende pelo site", literal: true }, blocosDoTexto);
    expect(porLamina.literais).toEqual([1, 3]);
    expect(porLamina.cards[1].texto_exato).toBe("Diretor 2");
    expect(ordensLiterais(porLamina.cards)).toEqual([1, 3]);
    // Texto único para várias lâminas sem marca: nada muda e a equipe é avisada.
    const sem = aplicarCopyLiteral(tres, { texto: "Uma frase só", literal: true }, blocosDoTexto);
    expect(sem.literais).toEqual([]);
    expect(sem.aviso).toContain("Lâmina 1:");
    expect(copyPorLamina("A\n\nB", [1, 2])).toEqual({ 1: "A", 2: "B" });
    // Não literal: nada é aplicado em código.
    expect(aplicarCopyLiteral([capa("x")], { texto: "y", literal: false }, blocosDoTexto).literais).toEqual([]);
  });

  it("copy literal não é revisada, enxugada no miolo nem na geração", async () => {
    const longo = "Esta lâmina de conteúdo traz um texto bem longo que passaria do limite do miolo com folga, com muitas palavras, detalhes, explicações e exemplos para enxugar sempre";
    const cards = [capa("Capa"), { ...capa(longo), ordem: 2, funcao: "conteudo", texto_literal: true }, { ...capa("Agende"), ordem: 3, funcao: "cta" }];
    let chamou = false;
    const r = await enxugarMiolo(cards, null, async () => {
      chamou = true;
      return { json: {}, custoUsd: 0 };
    });
    expect(chamou).toBe(false);
    expect(r.longas).toEqual([]);
    expect(precisaEnxugarNaGeracao({ card: { ...cards[1] } as any, total: 3 })).toBe(false);
    expect(precisaEnxugarNaGeracao({ card: { ...cards[1], texto_literal: false } as any, total: 3 })).toBe(true);
    const generica = [{ ordem: 1, funcao: "capa", texto_exato: "Dicas importantes para sua saúde e qualidade de vida", texto_literal: true }];
    let revisou = false;
    await revisarConteudo(generica, { fatos: [], pular: ordensLiterais(generica) }, async () => {
      revisou = true;
      return { json: {}, custoUsd: 0 };
    });
    expect(revisou).toBe(false);
  });

  it("ao gerador: só instrução, o pedido inteiro com a última restrição, a última ordem por último", () => {
    const { instrucoes } = copyDoPedido(PEDIDO_LONGO);
    const b = blocoDoPedidoParaOGerador({ pedido: instrucoes, ultimaOrdem: "Agora troque o fundo para azul-marinho.\nSem texto extra.", copyLiteral: true });
    expect(b).toContain("nada deste bloco é escrito na arte");
    expect(b).toContain("Linha 1 do briefing");
    expect(b).toContain("Linha 120 do briefing");
    expect(b).toContain("Restrição final: nada de vermelho e nenhuma pessoa de jaleco na cena.");
    expect(b.indexOf("Restrição final")).toBeLessThan(b.indexOf("Última ordem da equipe"));
    expect(b.endsWith("mantendo maiúsculas, minúsculas, acentos e pontuação.")).toBe(true);
    expect(b).not.toContain("Seu sorriso merece dezembro");
    const revisado = blocoDoPedidoParaOGerador({ pedido: instrucoes, revisao: "Troque a cor do título." });
    expect(revisado).toContain("Restrição final");
    expect(revisado).toContain("Troque a cor do título.");
    // Sem pedido nem ordem: vazio (o prompt de sempre, byte a byte).
    expect(blocoDoPedidoParaOGerador({ pedido: "", ultimaOrdem: null })).toBe("");
  });

  it("servidor: sem corte calado na instrução, na conversa e no pedido; erro claro; as duas rotas levam o bloco", () => {
    const preparar = corpoDe("prepararItem", "\nasync function ");
    expect(preparar).toContain("const instrucao = pedidoIntegral(corpo.instrucao);");
    expect(preparar).not.toContain("texto(corpo.instrucao, 2000)");
    expect(preparar).toContain('throw new ErroEstudio(400, "pedido_longo_demais", erroDaInstrucao');
    expect(preparar).toContain("if (instrucao) direcao.pedido = instrucao;");
    expect(preparar).toContain("pular: (fidelidadeDaRapida && fidelidadeDaRapida !== \"criativo\" && !capaParaRevisar ? [capa] : []).concat(literais),");
    expect(preparar).toContain("corpo.escolher_capa !== false && !direcao.cards[0].texto_literal");
    const conversa = corpoDe("conversar", "\nasync function ");
    expect(conversa).not.toContain("limparTexto(corpo.mensagem, 2000)");
    expect(conversa).toContain('erroDoTamanhoDoPedido(mensagem, MAX_CHARS_DO_PEDIDO_INTEGRAL, "A mensagem")');
    expect(corpoDe("rapidaPreparar", "\nasync function ")).toContain("const erroDoPedido = erroDoTamanhoDoPedido(pedidoIntegral(corpo.pedido));");
    expect(gerar).toContain("pedidoConfirmadoDaLamina(card.pedido_confirmado, t.direcao.pedido_confirmado)");
    expect(gerar).toContain("    blocoDasReferenciasDeEstilo(indicesDeEstilo),\n    blocoDoPedidoAqui,\n    preferencias,");
    expect(gerar).toContain("      // 04/12/2026: o pedido integral e a última ordem também no replicar (só instrução; o layout segue o nível escolhido).\n      blocoDoPedidoAqui,");
    expect(corpoDe("textoDaLaminaNaGeracao", "\nasync function ")).toContain("if (e.desligado || card.texto_literal) return null;");
  });
});

// ------------------------------------------------------------------ 2. referências

describe("2. até 3 referências limpas, como estilo; a 4ª sinalizada; teto do modelo", () => {
  it("Estilo é o padrão (servidor e tela); Idêntica e os outros níveis continuam quando escolhidos", () => {
    expect(FIDELIDADE_PADRAO).toBe("estilo");
    expect(MAX_REFERENCIAS_DE_ESTILO).toBe(3);
    expect(MAX_NO_ESTUDIO).toBe(3);
    expect(MAX_REFERENCIAS_DO_CRIATIVO).toBe(3);
    for (const f of [fidelidadeDaLamina, fidelidadeNaTela]) {
      expect(f({}, {})).toBe("estilo");
      expect(f({}, { fidelidade_referencia: "identica" })).toBe("identica");
    }
    expect(papelDaReferencia(2, 3, "estilo")).toBe("3ª: estilo");
    expect(papelDaReferencia(0, 2, "identica")).toBe("1ª: estrutura e layout");
  });

  it("3 referências de estilo: rótulos e bloco sem coordenadas, grade, cena, inventário nem base", () => {
    const rotulos = [0, 1, 2].map((i) => rotuloDaReferenciaDeEstilo(i));
    expect(rotulos[2]).toContain("REFERÊNCIA DE ESTILO 3");
    expect(rotuloDaReferenciaNaFidelidade("estilo", 1)).toBe(rotulos[1]);
    for (const r of rotulos) {
      expect(r).toContain("não é imagem base, layout, grade nem cena a copiar");
      expect(r).not.toMatch(/molde|posição de cada bloco/);
    }
    const b = blocoDasReferenciasDeEstilo([2, 3, 4]);
    expect(b).toContain("imagem 2, imagem 3 e imagem 4");
    expect(b).toContain("atmosfera");
    expect(b).toContain("paleta");
    expect(b).toContain("material");
    expect(b).toContain("linguagem gráfica");
    expect(b).toContain("Não use nenhuma como imagem base nem como molde");
    expect(b).not.toMatch(/\d+%|de \d+ a \d+/);
    expect(blocoDasReferenciasDeEstilo([])).toBe("");
  });

  it("gerar_card: no Estilo as escolhidas saem do replicar (sem molde, prancha, série da capa nem base)", () => {
    expect(gerar).toContain("const refsDeEstiloDaEquipe = estiloSo ? refsDaEquipe.splice(0, refsDaEquipe.length) : [];");
    // O splice vem antes da prancha, da série da capa e do replicar.
    const iSplice = gerar.indexOf("const refsDeEstiloDaEquipe");
    expect(iSplice).toBeLessThan(gerar.indexOf("const quadrosDaPrancha ="));
    expect(iSplice).toBeLessThan(gerar.indexOf("const serieDaCapa = herdaReferenciaDaCapa({"));
    expect(iSplice).toBeLessThan(gerar.indexOf("const replicar = refsDaEquipe.length > 0 && !panorama;"));
    expect(gerar).toContain('candidatos.push({ tipo: "referencia_equipe", rotulo: rotuloDaReferenciaDeEstilo(i), carregar: () => imagemDaReferencia(ref), ref });');
    expect(gerar).toContain('? { refs: [] as Referencia[], jev: "estilo_da_equipe" }');
    expect(gerar).toContain('if (c.tipo === "referencia_equipe" && estiloSo) indicesDeEstilo.push(indice);');
    // A 4ª é sinalizada na geração e no configurar.
    expect(gerar).toContain("const aviso4a = referenciasNoTeto(");
    expect(estudio).toContain("return json({ trabalho: gravado, ...(avisosDasReferencias.length ? { avisos_das_referencias: avisosDasReferencias } : {}) });");
  });

  it("a 4ª referência nunca é cortada calada", () => {
    const r = referenciasNoTeto(["a", "b", "c", "d"]);
    expect(r.entram).toEqual(["a", "b", "c"]);
    expect(r.fora).toEqual(["d"]);
    expect(r.aviso).toContain("a 4ª ficou de fora");
    expect(referenciasNoTeto(["a", "b", "c"]).aviso).toBe("");
    expect(referenciaQueSai(["a", "b", "c"], "d")).toBe("c");
    expect(referenciaQueSai(["a", "b"], "c")).toBeNull();
    expect(referenciasDaPecaComPadrao({ referencias_ids: ["p1", "p2"] } as any, ["x1", "x2"], null).referencias_ids).toEqual(["p1", "p2", "x1"]);
  });

  it("arte rápida: até 3 Referências; a 4ª sai com aviso pelo nome; papéis e Fazer igual intactos", () => {
    const arq = (n: number, papel: "referencia" | "arte_para_melhorar" | "logo") => ({ caminho: `${CLIENTE}/pedidos/r${n}.png`, nome: `ref-${n}.png`, papel });
    const p = normalizarPedidoDaArteRapida({ pedido: "post de Natal", peca: "unica", arquivos: [arq(1, "referencia"), arq(2, "referencia"), arq(3, "referencia"), arq(4, "referencia"), arq(5, "arte_para_melhorar"), arq(6, "logo")] }, CLIENTE);
    const d = decidirArteRapida(p, null, null);
    expect(d.arquivos.filter((a) => a.papel === "referencia").map((a) => a.codigo)).toEqual(["R1", "R2", "R3"]);
    expect(d.arquivos.some((a) => a.nome === "ref-4.png")).toBe(false);
    expect(d.arquivos.find((a) => a.papel === "arte_para_melhorar")!.codigo).toBe("A1");
    expect(d.avisos.join(" ")).toContain('"ref-4.png" ficou de fora');
    expect(INSTRUCOES_DA_ARTE_RAPIDA).toContain("Referência (R1..., até 3): INSPIRE, NUNCA COPIE. Dela vem só o ESTILO");
    expect(INSTRUCOES_DA_ARTE_RAPIDA).toContain("Escolher uma referência não é pedir para replicar.");
    // Fazer igual continua reproduzindo a arte.
    expect(INSTRUCOES_DA_ARTE_RAPIDA).toContain("- Fazer igual (A1...): a arte que a equipe quer reproduzida.");
  });

  it("arte rápida: Referência solta não vira fidelidade de conteúdo nem inventário (Fazer igual e 'faça igual' sim)", () => {
    const fid = estudio.slice(estudio.indexOf("function fidelidadeDoPedido("), estudio.indexOf("async function lerCardsDaReferencia("));
    expect(fid).toContain('if (soConteudoDeEstilo && padrao !== "identico") return { fidelidade: null, fidelidade_por: null };');
    const inv = corpoDe("inventarioDaArteRapida", "\nasync function ");
    expect(inv).toContain('a.arquivos.filter((x) => x.papel === "arte_para_melhorar" || (x.papel === "referencia" && pedeFazerIgualNaArteRapida(a)))');
  });

  it("teto do modelo: foto, logo, selo e a base pedida antes das referências, inclusive quando há reserva com teto menor", () => {
    type C = { tipo: TipoDoAnexo; nome: string; obrigatorio?: boolean };
    const candidatos: C[] = [
      { tipo: "foto_cliente", nome: "foto" },
      { tipo: "referencia_equipe", nome: "estilo-1" },
      { tipo: "referencia_equipe", nome: "estilo-2" },
      { tipo: "referencia_equipe", nome: "estilo-3" },
      { tipo: "logo", nome: "logo" },
      { tipo: "selo", nome: "selo" },
    ];
    // Modelo que recebe 4 imagens: foto, logo e selo ficam; entra só uma referência.
    expect(anexosDaLamina(candidatos, { base: false, max: 4 }).map((c) => c.nome)).toEqual(["foto", "logo", "selo", "estilo-1"]);
    // Teto do estúdio (6): as 3 referências cabem junto com foto e logo; o selo não perde a vaga.
    expect(anexosDaLamina(candidatos, { base: false, max: MAX_ANEXOS_DA_LAMINA }).map((c) => c.nome)).toEqual(["foto", "logo", "selo", "estilo-1", "estilo-2", "estilo-3"]);
    // Com a base (foto fixa ou recorte) a vaga dela conta: sai a 3ª referência, nunca a logo ou o selo.
    expect(anexosDaLamina(candidatos, { base: true, max: MAX_ANEXOS_DA_LAMINA }).map((c) => c.nome)).toEqual(["foto", "logo", "selo", "estilo-1", "estilo-2"]);
    // Replicar (Idêntica): a referência 1 é a base pedida e não sai para a tipografia.
    const replicar: C[] = [{ tipo: "fonte", nome: "fonte" }, { tipo: "referencia_equipe", nome: "molde", obrigatorio: true }, { tipo: "logo", nome: "logo" }];
    expect(anexosDaLamina(replicar, { base: false, max: 2 }).map((c) => c.nome)).toEqual(["molde", "logo"]);
    expect(gerar).toContain("const tetoDeAnexos = Math.min(MAX_ANEXOS_DA_LAMINA, limiteDeReferencias(modeloImagem));");
    expect(gerar).toContain("o modelo recebe até ${limiteDeReferencias(modeloImagem)} imagens e a foto, a logo e a base pedida vêm antes");
    expect(gerar).toContain("obrigatorio: i === 0,");
  });

  it("Fazer igual mantém a copy literal sem aplicar a caixa alta ou o texto decorativo do molde", () => {
    const texto = "Maiúscula, minúscula e — pontuação\nNa segunda linha";
    const r = promptDoReplicar({
      ...CASOS_DO_REPLICAR[0].entrada,
      card: { ...capa(texto), texto_literal: true },
      termoDecorativo: "Letreiro decorativo",
      fidelidade: "identica",
    });
    expect(r.textoExato).toBe(texto);
    expect(r.prompt).not.toContain("Letreiro decorativo");
    expect(r.prompt).not.toContain("Sem travessão no texto.");
  });

  it("Fazer igual (Idêntica) preservado: 1 e 2 referências byte a byte; a 3ª só acabamento", () => {
    expect(promptDoReplicar({ ...CASOS_DO_REPLICAR[0].entrada, fidelidade: "identica" }).prompt).toBe(HOJE_IDENTICA.replicar[0].prompt);
    expect(promptDoReplicar({ ...CASOS_DO_REPLICAR[1].entrada, fidelidade: "identica" }).prompt).toBe(HOJE_IDENTICA.replicar[1].prompt);
    const tres = promptDoReplicar({ ...CASOS_DO_REPLICAR[1].entrada, referencias: [...CASOS_DO_REPLICAR[1].entrada.referencias, { indice: 5, molde: null }], fidelidade: "identica" }).prompt;
    expect(tres).toContain("Referência 3 (imagem 5): como a 2, só o acabamento");
    expect(tres).toContain("MODO REPLICAR REFERÊNCIA");
    // "estilo" nunca replica: chamado mesmo assim, fica no nível mais livre (sem layout medido).
    const estilo = promptDoReplicar({ ...CASOS_DO_REPLICAR[0].entrada, fidelidade: "estilo" }).prompt;
    expect(estilo).not.toContain("LAYOUT DA REFERÊNCIA 1");
    expect(estilo).not.toMatch(/de \d+% a \d+% da largura/);
  });
});

// ------------------------------------------------------------------ 4. composição comum

describe("4. prompt comum: respiro e contraste por cor e peso, sem convite a caixa ou tarja", () => {
  const opcoes = { total: 1, carrosselInfinito: false, levaLogo: true };

  it("sem pedido de caixa: nada de painel, caixa, faixa ou tarja atrás do texto", () => {
    const p = promptDaLamina(capa("Seu sorriso merece dezembro"), MARCA, opcoes);
    expect(p).toContain("essa área é respiro da própria cena");
    expect(p).toContain("o contraste vem da cor e do peso das letras, sem caixa, painel, faixa ou tarja atrás do texto");
    expect(p).not.toContain("recebe um painel da paleta");
    expect(p).not.toContain("painel sólido do grid");
    expect(p).toContain("Caixa, painel, faixa ou tarja atrás do texto só quando o pedido ou o kit da marca pedirem.");
    // Foto e logo preservadas.
    expect(promptDaLamina(capa("x"), MARCA, { ...opcoes, fotoReal: "foto da recepção" })).toContain("Não redesenhe a foto");
    expect(p).toContain("3. LOGO");
  });

  it("com pedido explícito (pedido, última ordem ou kit): o painel volta a valer", () => {
    expect(pedeCaixaNoTexto("Coloque uma tarja laranja atrás do título")).toBe(true);
    expect(pedeCaixaNoTexto(null, "texto dentro de uma caixa branca")).toBe(true);
    expect(pedeCaixaNoTexto("Sem faixa atrás do título", "título em uma faixa")).toBe(false);
    expect(pedeCaixaNoTexto("Título em uma faixa. Sem caixa para a logo")).toBe(true);
    expect(pedeCaixaNoTexto("", "", "Kit: título sempre numa faixa da cor de destaque")).toBe(true);
    for (const nao of ["sem caixa atrás do texto", "título em caixa alta", "faixas de 128 px no topo e na base", "o apoio desce para a faixa de baixo", "nada de tarja no texto", "post de Natal"]) {
      expect(pedeCaixaNoTexto(nao), nao).toBe(false);
    }
    const p = promptDaLamina(capa("x"), MARCA, { ...opcoes, caixaPedida: true });
    expect(p).toContain("ou recebe um painel da paleta alinhado ao grid");
  });

  it("base do diretor e regras da imagem: painel só a pedido", () => {
    expect(CONHECIMENTO_DIRETOR).toContain("- Painel: só quando o pedido da equipe ou o kit da marca pedem caixa, painel, faixa ou tarja para o texto.");
    expect(CONHECIMENTO_DIRETOR).not.toContain("(2) painel ou plano sólido ou fosco integrado ao grid");
    expect(PADRAO_NA_IMAGEM).not.toContain("painel sólido ou fosco integrado ao grid");
    expect(PADRAO_NA_IMAGEM).toContain("contraste forte pela cor e pelo peso das letras");
    expect(estudio).not.toContain("painel sólido na cor da marca cobrindo um terço da lâmina");
    expect(gerar).toContain("const caixaPedida = pedeCaixaNoTexto(ultimaOrdem, revisaoDoPedido, pedidoDaPeca, marca.regras);");
  });
});

// ------------------------------------------------------------------ integração com gerador simulado

describe("integração: composição da lâmina normal até o gerador simulado", () => {
  /** Monta a chamada como o gerar_card (rota normal): anexos no teto, bloco do estilo e pedido, sem rede. */
  async function gerarSimulado(e: { pedido: string; ultimaOrdem?: string | null; refs: number; tetoDoModelo: number; regrasDoKit?: string | null }) {
    const chamadas: Array<{ prompt: string; referencias: string[] }> = [];
    const gerador = async (x: { prompt: string; referencias: string[] }) => {
      chamadas.push(x);
      return { png: new Uint8Array([137, 80, 78, 71]) };
    };
    const { instrucoes, copy } = copyDoPedido(e.pedido);
    const ultima = e.ultimaOrdem ? copyDoPedido(e.ultimaOrdem).instrucoes : "";
    const lit = aplicarCopyLiteral([capa("Texto do diretor")], copy, blocosDoTexto);
    const card = lit.cards[0];
    const candidatos: Array<{ tipo: TipoDoAnexo; nome: string }> = [{ tipo: "logo", nome: "logo.png" }];
    for (let i = 0; i < e.refs; i++) candidatos.push({ tipo: "referencia_equipe", nome: `estilo-${i + 1}.png` });
    const noTeto = referenciasNoTeto(candidatos.filter((c) => c.tipo === "referencia_equipe"));
    const lista = candidatos.filter((c) => c.tipo !== "referencia_equipe" || noTeto.entram.indexOf(c) >= 0);
    const escolhidos = anexosDaLamina(lista, { base: false, max: Math.min(MAX_ANEXOS_DA_LAMINA, e.tetoDoModelo) });
    const indicesDeEstilo = escolhidos.map((c, i) => (c.tipo === "referencia_equipe" ? i + 1 : 0)).filter(Boolean);
    const marca = { ...MARCA, regras: e.regrasDoKit ?? null };
    const prompt = [
      promptDaLamina(card, marca, { total: 1, carrosselInfinito: false, levaLogo: true, caixaPedida: pedeCaixaNoTexto(ultima, instrucoes, marca.regras) }),
      blocoDasReferenciasDeEstilo(indicesDeEstilo),
      blocoDoPedidoParaOGerador({ pedido: instrucoes, ultimaOrdem: ultima, copyLiteral: !!card.texto_literal }),
    ].filter(Boolean).join("\n\n");
    await gerador({ prompt, referencias: escolhidos.map((c) => c.nome) });
    return { chamada: chamadas[0], avisos: [noTeto.aviso].filter(Boolean), card };
  }

  it("pedido longo + última restrição + copy literal + 3 referências de estilo chegam ao gerador", async () => {
    const r = await gerarSimulado({ pedido: PEDIDO_LONGO, ultimaOrdem: "Use mais respiro em volta do título.", refs: 3, tetoDoModelo: 8 });
    expect(r.chamada.referencias).toEqual(["logo.png", "estilo-1.png", "estilo-2.png", "estilo-3.png"]);
    expect(r.chamada.prompt).toContain("Seu sorriso merece dezembro");
    expect(r.chamada.prompt).toContain("Avaliação gratuita até dia 20");
    expect(r.chamada.prompt).toContain("A copy desta lâmina foi dada pela equipe, literal");
    expect(r.card.texto_exato).toBe("Seu sorriso merece dezembro\nAvaliação gratuita até dia 20");
    expect(r.chamada.prompt).toContain("REFERÊNCIAS DE ESTILO DA EQUIPE (imagem 2, imagem 3 e imagem 4)");
    expect(r.chamada.prompt).toContain("Restrição final: nada de vermelho e nenhuma pessoa de jaleco na cena.");
    expect(r.chamada.prompt).toContain("Use mais respiro em volta do título.");
    expect(r.chamada.prompt).not.toContain("recebe um painel da paleta");
    expect(r.avisos).toEqual([]);
  });

  it("4 referências e modelo de 2 imagens: a 4ª avisada, a logo fica e entra só uma referência", async () => {
    const r = await gerarSimulado({ pedido: "Post de Natal", refs: 4, tetoDoModelo: 2 });
    expect(r.avisos[0]).toContain("a 4ª ficou de fora");
    expect(r.chamada.referencias).toEqual(["logo.png", "estilo-1.png"]);
    expect(r.chamada.prompt).toContain("REFERÊNCIAS DE ESTILO DA EQUIPE (imagem 2)");
  });

  it("caixa pedida pelo kit: o prompt permite o painel; sem pedido nem ordem, o bloco do pedido não entra", async () => {
    const comKit = await gerarSimulado({ pedido: "", refs: 0, tetoDoModelo: 8, regrasDoKit: "Título sempre dentro de uma caixa da cor de destaque." });
    expect(comKit.chamada.prompt).toContain("ou recebe um painel da paleta alinhado ao grid");
    expect(comKit.chamada.prompt).not.toContain("PEDIDO DA EQUIPE PARA ESTA PEÇA");
    expect(comKit.chamada.prompt).not.toContain("REFERÊNCIAS DE ESTILO");
  });
});

// ------------------------------------------------------------------ 3. telas

const valorDaMesa = (): MesaValor => ({
  clientId: CLIENTE,
  clientName: "Cliente sintético",
  userId: "u-1",
  isAdmin: true,
  podeRecarregar: true,
  saldoUsd: 50,
  catalogo: [],
  catalogoCarregando: false,
  atualizarCusto: vi.fn(),
  abrirRecarga: vi.fn(),
  abrirChaves: vi.fn(),
  abrirModelos: vi.fn(),
});
function montar(filho: any) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(h(MemoryRouter, null, h(QueryClientProvider, { client: qc }, h(TooltipProvider, null, h(MesaProvider, { valor: valorDaMesa(), children: filho })))));
}
const REF = (n: number) => `${n}${n}${n}${n}${n}${n}${n}${n}-1111-4111-8111-111111111111`;
const trabalho = (direcao: Record<string, unknown>) => ({ id: "t-1", client_id: CLIENTE, status: "dirigido", cards: [], direcao: { cards: [{ ordem: 1, funcao: "capa", texto_exato: "x" }], ...direcao } }) as any;

describe("3. Arte Ads: só a fidelidade visual; Estúdio com os extras; Arte rápida independente", () => {
  beforeEach(() => {
    mock.invoke.mockReset();
    mock.invoke.mockResolvedValue({ data: { trabalho: null }, error: null });
  });

  const props = (extra: Record<string, unknown>) => ({
    trabalho: trabalho({ referencias_ids: [REF(1), REF(2), REF(3)] }),
    cardSelecionado: null,
    alvo: "conjunto",
    onAlvo: vi.fn(),
    aba: "cliente",
    onAba: vi.fn(),
    onAtualizar: vi.fn(),
    ...extra,
  });

  it("Ads (fidelidadeVisual): o controle de fidelidade visual, sem adaptar copy, rosto nem prancha; o texto diz Estilo", async () => {
    const { container } = montar(h(ReferenciasDoEstudio, props({ fidelidadeVisual: true }) as any));
    expect(container.querySelector("[data-fidelidade-visual]")).not.toBeNull();
    expect(container.querySelector('[data-controle="fidelidade-referencia"]')).not.toBeNull();
    expect(container.querySelector('[data-controle="adaptar-conteudo"]')).toBeNull();
    expect(container.querySelector('[data-controle="rosto-da-referencia"]')).toBeNull();
    expect(container.querySelector('[data-papel-das-referencias="estilo"]')!.textContent).toContain("só o clima, a paleta, o material e a linguagem");
    expect(screen.getByText(/O gerador usa estas só como estilo/)).toBeTruthy();
    const radios = screen.getAllByRole("radio").filter((r) => ["Estilo", "Idêntica", "Próxima", "Inspirada", "Criativa"].indexOf(r.textContent || "") >= 0);
    expect(radios.map((r) => r.textContent)).toEqual(["Estilo", "Idêntica", "Próxima", "Inspirada", "Criativa"]);
    fireEvent.click(radios[1]);
    await waitFor(() => expect(mock.invoke).toHaveBeenCalledWith("estudio-arte", expect.objectContaining({ body: expect.objectContaining({ acao: "configurar", conjunto: { fidelidade_referencia: "identica" } }) })));
  });

  it("sem fidelidadeVisual nem extras (outros usos): nenhum controle de fidelidade; Fazer igual mostra o layout", () => {
    const { container } = montar(h(ReferenciasDoEstudio, props({ trabalho: trabalho({ referencias_ids: [REF(1)], fidelidade_referencia: "identica" }) }) as any));
    expect(container.querySelector('[data-controle="fidelidade-referencia"]')).toBeNull();
    expect(container.querySelector('[data-papel-das-referencias="identica"]')!.textContent).toContain("A lâmina segue o layout desta referência");
  });

  it("fonte das telas: o criativo liga só a fidelidade visual; a arte rápida separa conteúdo de estilo e mostra o teto", () => {
    const criativo = ler("src/components/mesa-ads/ReferenciasDoCriativo.tsx");
    expect(criativo).toContain("        fidelidadeVisual\n      />");
    expect(criativo).not.toContain("extrasDoEstudio");
    const rapida = ler("src/components/mesa/EstudioArteRapida.tsx");
    expect(rapida).toContain("const comReferencia = !!(postLido && usaConteudoDoPost(modoDoPost)) || temFazerIgual;");
    expect(rapida).toContain("data-pedido-longo");
    expect(ler("src/components/mesa/ReferenciasDoEstudio.tsx")).toContain("if (r && r.avisos_das_referencias && r.avisos_das_referencias.length) toast.warning(");
  });
});
