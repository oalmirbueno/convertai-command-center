/**
 * Orçamento do pedido inteiro da lâmina. Dados sintéticos, sem rede, banco nem modelo:
 * catálogo falso e carteira espiã; o fluxo de gerarCard é simulado.
 */
import { assert, assertAlmostEquals, assertEquals, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { estimarComModelo, IaMotorErro, type ModeloIa } from "../../_shared/ia-motor.ts";
import {
  comOrcamentoDaLamina,
  etapasDoPreparo,
  MARGEM_DO_PREPARO,
  type ModelosDoOrcamento,
  orcamentoDaLamina,
  type PedidoDaLamina,
} from "./orcamento-da-lamina.ts";

const CLIENTE = "00000000-0000-4000-8000-000000000001";
const TRABALHO = "00000000-0000-4000-8000-000000000002";

function modelo(o: Partial<ModeloIa> & Pick<ModeloIa, "id" | "tipo" | "modelo_api">): ModeloIa {
  return {
    provedor: "openrouter",
    rotulo: null,
    preco_entrada_1m: 0,
    preco_saida_1m: 0,
    preco_cache_1m: null,
    preco_imagem: null,
    raciocinio: null,
    padrao_para: null,
    ativo: true,
    fonte_preco: null,
    conferido_em: null,
    ...o,
  };
}

// Preço por qualidade, cobrança por imagem de entrada e limite de 4 referências (catálogo sintético).
const GERADOR = modelo({
  id: "teste:gerador",
  tipo: "imagem",
  modelo_api: "teste/gerador-por-qualidade",
  preco_entrada_1m: 2,
  preco_imagem: { baixa: 0.01, media: 0.04, alta: 0.16, entrada_imagem_1m: 8, entrada_por_imagem: 0.002 },
  capacidades: { api: "imagens", refs_max: 4 },
});
// Preço por megapixel: o tamanho muda o custo.
const GERADOR_POR_MP = modelo({
  id: "teste:gerador-mp",
  tipo: "imagem",
  modelo_api: "teste/gerador-por-megapixel",
  preco_imagem: { media: 0.03, por_megapixel: 0.05 },
  capacidades: { api: "imagens", refs_max: 16 },
});
const LEITOR = modelo({ id: "teste:leitor", tipo: "texto", modelo_api: "teste/leitor", preco_entrada_1m: 0.5, preco_saida_1m: 2 });
const DIRETOR = modelo({ id: "teste:diretor", tipo: "texto", modelo_api: "teste/diretor", preco_entrada_1m: 3, preco_saida_1m: 15 });
const MODELOS: ModelosDoOrcamento = { imagem: GERADOR, leitura: LEITOR, diretor_arte: DIRETOR };

function pedido(o: Partial<PedidoDaLamina> = {}): PedidoDaLamina {
  return {
    ads: false,
    refs: 0,
    adaptacao: false,
    inventario: false,
    textoEnxuto: false,
    logo: false,
    preenchimentoDaArteRapida: false,
    jevs: 0,
    textoDaSerie: 600,
    qualidade: "media",
    tamanhos: ["1088x1360", "1024x1536"],
    anexos: 6,
    promptCaracteres: 20_000,
    sistemas: { texto_enxuto: 2_000, leitura_da_logo: 1_000, molde: 4_000, leitura_do_conteudo: 2_000, cena: 3_000, inventario: 3_000, preenchimento: 3_000 },
    ...o,
  };
}

Deno.test("caminho simples, catálogo sintético com teto de anexos: só a imagem, sem preparo nem margem", () => {
  const o = orcamentoDaLamina(pedido(), MODELOS);
  assertEquals(o.etapas, []);
  assertEquals(o.preparo, 0);
  assertEquals(o.margem, 0);
  assertEquals(o.qualidade, "media");
  // Limite do modelo: 6 anexos possíveis, 4 vão.
  assertEquals(o.imagensEntrada, 4);
  const esperado = estimarComModelo(GERADOR, { imagens: 1, qualidade: "media", tokensEntrada: Math.ceil(20_000 / 3.5) + 4 * 1_600, imagensEntrada: 4, tamanho: "1088x1360" });
  assertAlmostEquals(o.imagem, esperado, 1e-9);
  assertAlmostEquals(o.total, o.imagem, 1e-9);
});

Deno.test("logo e texto enxuto entram sem referência; sem molde nem adaptação", () => {
  const nomes = etapasDoPreparo(pedido({ logo: true, textoEnxuto: true })).map((e) => e.etapa);
  assertEquals(nomes, ["texto_enxuto", "leitura_da_logo"]);
});

Deno.test("com referências: molde por referência, adaptação, inventário e preenchimento; imagem em alta; margem proporcional", () => {
  const p = pedido({ refs: 2, adaptacao: true, inventario: true, logo: true, jevs: 4 });
  assertEquals(etapasDoPreparo(p).map((e) => e.etapa), ["leitura_da_logo", "molde", "molde", "leitura_do_conteudo", "cena", "inventario", "preenchimento"]);
  const o = orcamentoDaLamina(p, MODELOS);
  const simples = orcamentoDaLamina(pedido({ jevs: 4 }), MODELOS);
  assertEquals(o.qualidade, "alta");
  assert(o.imagem > simples.imagem, "a referência leva a imagem para a qualidade alta");
  assert(o.preparo > 0 && o.jev > 0);
  assertAlmostEquals(o.margem, (o.preparo + o.jev) * MARGEM_DO_PREPARO, 1e-6);
  assertAlmostEquals(o.total, o.imagem + o.preparo + o.jev + o.margem, 1e-6);
  // Cada etapa pelo estimador do motor: o molde com 6.000 tokens de saída no leitor.
  const molde = o.etapas.find((e) => e.etapa === "molde")!;
  assertAlmostEquals(molde.usd, estimarComModelo(LEITOR, { tokensEntrada: Math.ceil((4_000 + 3_000) / 3.5) + 1_600, tokensSaida: 6_000 }), 1e-9);
});

Deno.test("anúncio com referência: só o molde (a adaptação e o preenchimento não rodam no Ads)", () => {
  assertEquals(etapasDoPreparo(pedido({ ads: true, refs: 1, adaptacao: true, inventario: true, textoEnxuto: true, preenchimentoDaArteRapida: true })).map((e) => e.etapa), ["molde"]);
});

Deno.test("referência com adaptação e inventário desligados: só o molde, sem leitura do conteúdo, cena nem preenchimento", () => {
  const desligados = orcamentoDaLamina(pedido({ refs: 1 }), MODELOS);
  const ligados = orcamentoDaLamina(pedido({ refs: 1, adaptacao: true, inventario: true }), MODELOS);
  assertEquals(desligados.etapas.map((e) => e.etapa), ["molde"]);
  assert(desligados.total < ligados.total);
  // Só a adaptação ligada (fidelidade criativa desliga o inventário).
  assertEquals(etapasDoPreparo(pedido({ refs: 1, adaptacao: true })).map((e) => e.etapa), ["molde", "leitura_do_conteudo", "cena"]);
});

Deno.test("referência sem inventário mantém o preenchimento da arte rápida como rota alternativa", () => {
  assertEquals(etapasDoPreparo(pedido({ refs: 1, preenchimentoDaArteRapida: true })).map((e) => e.etapa), ["molde", "preenchimento"]);
});

Deno.test("arte rápida com inventário guardado: preenchimento sem replicar", () => {
  assertEquals(etapasDoPreparo(pedido({ preenchimentoDaArteRapida: true })).map((e) => e.etapa), ["preenchimento"]);
});

Deno.test("modelo opcional ausente: a etapa dele não entra e nada quebra", () => {
  const o = orcamentoDaLamina(pedido({ refs: 1, adaptacao: true, inventario: true, textoEnxuto: true }), { ...MODELOS, diretor_arte: null });
  assertEquals(o.etapas.map((e) => e.etapa), ["molde", "leitura_do_conteudo", "inventario"]);
});

Deno.test("preço por formato: vale o tamanho mais caro que pode sair (reserva 2:3)", () => {
  const so4x5 = orcamentoDaLamina(pedido({ tamanhos: ["1088x1360"] }), { ...MODELOS, imagem: GERADOR_POR_MP });
  const comReserva = orcamentoDaLamina(pedido({ tamanhos: ["1088x1360", "1024x1536"] }), { ...MODELOS, imagem: GERADOR_POR_MP });
  assert(comReserva.imagem > so4x5.imagem, "1024x1536 tem mais megapixels que 1088x1360");
  assertEquals(comReserva.imagensEntrada, 6, "limite 16: os 6 anexos possíveis vão");
});

/** Carteira espiã com a regra de garantirSaldo: saldo menor que a estimativa recusa. */
function carteira(saldo: number, chamadas: string[]) {
  const recebido: { clientId: string; usd: number; referencia: unknown }[] = [];
  const garantir = (clientId: string, usd: number, referencia?: unknown) => {
    chamadas.push("garantir");
    recebido.push({ clientId, usd, referencia });
    if (saldo < usd) return Promise.reject(new IaMotorErro("saldo_insuficiente", "sintético", { saldo_usd: saldo, estimativa_usd: usd }));
    return Promise.resolve(saldo);
  };
  return { garantir, recebido };
}

/** Simulação de gerarCard: os passos pagos vão como callback do mesmo helper da produção. */
function lamina(orcamento: { total: number }, garantir: ReturnType<typeof carteira>["garantir"], chamadas: string[]) {
  return comOrcamentoDaLamina(CLIENTE, TRABALHO, orcamento, () => {
    chamadas.push("fontes_do_livre", "preparo", "imagem", "debito");
    return "versao";
  }, garantir);
}

Deno.test("saldo que cobre só a imagem: recusa antes de qualquer preparo, imagem ou débito", async () => {
  const orcamento = orcamentoDaLamina(pedido({ refs: 1, adaptacao: true, inventario: true, logo: true, jevs: 2 }), MODELOS);
  const saldo = orcamento.imagem;
  assert(saldo < orcamento.total, "o saldo sintético cobre a imagem sozinha, não o pedido inteiro");
  const chamadas: string[] = [];
  const c = carteira(saldo, chamadas);
  const erro = await assertRejects(() => lamina(orcamento, c.garantir, chamadas), IaMotorErro);
  assertEquals(erro.codigo, "saldo_insuficiente");
  assertEquals(chamadas, ["garantir"]);
  assert(c.recebido[0].usd > saldo);
  assertAlmostEquals(c.recebido[0].usd, orcamento.total, 1e-12);
});

Deno.test("saldo igual ao total: confere uma vez na carteira do trabalho e segue na ordem", async () => {
  const orcamento = orcamentoDaLamina(pedido({ refs: 2, adaptacao: true, inventario: true, textoEnxuto: true, logo: true, jevs: 3 }), MODELOS);
  const chamadas: string[] = [];
  const c = carteira(orcamento.total, chamadas);
  assertEquals(await lamina(orcamento, c.garantir, chamadas), "versao");
  assertEquals(chamadas, ["garantir", "fontes_do_livre", "preparo", "imagem", "debito"]);
  assertEquals(c.recebido.length, 1);
  assertEquals(c.recebido[0].clientId, CLIENTE);
  assertAlmostEquals(c.recebido[0].usd, orcamento.total, 1e-12);
  // estudio_trabalho: o motor escolhe a carteira do cliente ou os Créditos do Laboratório.
  assertEquals(c.recebido[0].referencia, { tipo: "estudio_trabalho", id: TRABALHO });
});

Deno.test("orçamento zero (catálogo sem preço): libera o callback sem consultar a carteira", async () => {
  const chamadas: string[] = [];
  const c = carteira(0, chamadas);
  assertEquals(await lamina({ total: 0 }, c.garantir, chamadas), "versao");
  assertEquals(chamadas, ["fontes_do_livre", "preparo", "imagem", "debito"]);
  assertEquals(c.recebido.length, 0);
});

Deno.test("prompt de referência: a imagem segue a fórmula do motor e cresce com os caracteres estimados", () => {
  const menor = orcamentoDaLamina(pedido({ promptCaracteres: 7_000, tamanhos: ["1088x1360"] }), MODELOS);
  const maior = orcamentoDaLamina(pedido({ promptCaracteres: 14_000, tamanhos: ["1088x1360"] }), MODELOS);
  const conta = (caracteres: number) =>
    estimarComModelo(GERADOR, { imagens: 1, qualidade: "media", tokensEntrada: Math.ceil(caracteres / 3.5) + 4 * 1_600, imagensEntrada: 4, tamanho: "1088x1360" });
  assertAlmostEquals(menor.imagem, conta(7_000), 1e-9);
  assertAlmostEquals(maior.imagem, conta(14_000), 1e-9);
  assert(maior.imagem > menor.imagem);
});
