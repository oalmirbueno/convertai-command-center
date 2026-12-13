/**
 * Orçamento do pedido inteiro de UMA lâmina (04/12/2026).
 *
 * gerarCard é o ponto comum de gerar_card (chamada direta) e da etapa "gerar" da fila. Antes da
 * imagem ele pode fazer chamadas pagas de preparo (texto enxuto, leitura da logo, molde, leitura do
 * conteúdo, cena, inventário e preenchimento da referência, mais as perguntas do Jev). O motor confere
 * o saldo de CADA chamada; sem esta conferência única, o pedido podia pagar o preparo e parar na
 * imagem por falta de saldo. Aqui o pedido inteiro é estimado pelos estimadores do motor
 * (estimarComModelo, custoJev) e conferido UMA vez, com garantirSaldo e a referência estudio_trabalho
 * (mesma escolha de carteira Cliente/Laboratório e mesmos erros, inclusive o limite desligado).
 *
 * É uma estimativa, não uma reserva: a conferência por chamada do motor continua valendo, e dois
 * pedidos ao mesmo tempo podem passar pela mesma leitura de saldo (sem trava nem reserva no banco).
 *
 * Teste: deno test supabase/functions/estudio-arte/modulos/orcamento-da-lamina_test.ts
 */
import {
  CARACTERES_POR_TOKEN,
  capacidadesDoModelo,
  custoJev,
  estimarComModelo,
  garantirSaldo,
  type ModeloIa,
  type Qualidade,
  TOKENS_POR_IMAGEM_ENTRADA,
} from "../../_shared/ia-motor.ts";

export type PapelDoPreparo = "leitura" | "diretor_arte";
export type NomeDaEtapa = "texto_enxuto" | "leitura_da_logo" | "molde" | "leitura_do_conteudo" | "cena" | "inventario" | "preenchimento";

/** Tamanho em caracteres do sistema de cada etapa (as constantes reais, passadas por quem chama). */
export type SistemasDoPreparo = Record<NomeDaEtapa, number>;

export type EtapaDoPreparo = { etapa: NomeDaEtapa; papel: PapelDoPreparo; caracteres: number; imagens: number; saida: number };

/**
 * Saída máxima de cada etapa: o maxTokensSaida da chamada real em estudio-arte/index.ts, que é
 * também o que chamarTexto usa na estimativa dele. Imagens: as anexadas na mensagem.
 */
const ETAPAS: Record<NomeDaEtapa, { papel: PapelDoPreparo; saida: number; imagens: number; serie: number }> = {
  texto_enxuto: { papel: "diretor_arte", saida: 1_500, imagens: 0, serie: 1 }, // textoDaLaminaNaGeracao
  leitura_da_logo: { papel: "leitura", saida: 1_500, imagens: 1, serie: 0 }, // leituraDaLogo
  molde: { papel: "leitura", saida: 6_000, imagens: 1, serie: 0 }, // moldeDaReferencia (uma por referência)
  leitura_do_conteudo: { papel: "leitura", saida: 2_500, imagens: 1, serie: 0 }, // depsDaAdaptacao.lerPorVisao
  cena: { papel: "diretor_arte", saida: 2_000, imagens: 0, serie: 1 }, // depsDaAdaptacao.escreverCena
  inventario: { papel: "leitura", saida: 4_000, imagens: 1, serie: 0 }, // lerInventarioPorVisao
  preenchimento: { papel: "diretor_arte", saida: 2_000, imagens: 0, serie: 2 }, // escreverPreenchimento (a pauta vai duas vezes)
};

/** Parte fixa do pedido de cada etapa (moldura, instruções curtas, JSON do molde ou do inventário). */
export const PEDIDO_BASE_CARACTERES = 3_000;
/** Entrada estimada de uma pergunta ao Jev (40 candidatas de até 700 caracteres na escolha de referências). */
export const ENTRADA_DO_JEV_TOKENS = 10_000;
/**
 * Margem sobre o preparo e o Jev, a parte incerta: entrada por caracteres/3,5 com pedido orçado, saída
 * de raciocínio que o provedor pode somar e custo informado pelo provedor no lugar da tabela. A imagem
 * não leva margem: ela é estimada com a mesma fórmula do motor, já nos tetos (tamanho, anexos, prompt).
 */
export const MARGEM_DO_PREPARO = 0.25;
/**
 * Caracteres de referência do prompt da imagem: estimativa de um prompt grande de lâmina (base, campanha,
 * tipografia, regras de render). Não é teto: um prompt maior custa mais na entrada que esta estimativa.
 */
export const PROMPT_DE_REFERENCIA_CARACTERES = 20_000;

export type PedidoDaLamina = {
  ads: boolean;
  /** Referências da equipe possíveis (da lâmina, do conjunto ou herdadas da capa), já no teto. 0 = sem replicar. */
  refs: number;
  /** A adaptação da copy pode ligar (tentaAdaptar): leitura do conteúdo e cena. */
  adaptacao: boolean;
  /** Inventário e preenchimento da referência (fora do Ads e da fidelidade criativa). */
  inventario: boolean;
  textoEnxuto: boolean;
  /** A lâmina leva logo e o kit tem o arquivo (a leitura é guardada pelo hash: pode já estar paga). */
  logo: boolean;
  /** Arte rápida com o inventário guardado: o preenchimento roda mesmo sem replicar. */
  preenchimentoDaArteRapida: boolean;
  /** Perguntas ao Jev possíveis neste pedido (fontes do livre, escolha de referências, rosto, série, adaptação). */
  jevs: number;
  /** Caracteres do texto da série (todas as lâminas e o conceito): entram nos pedidos do redator. */
  textoDaSerie: number;
  /** Qualidade do trabalho; com referência a imagem vai em "alta" (replicar e série da capa). */
  qualidade: Qualidade;
  /** Tamanhos que podem ir ao gerador (o pedido e a reserva 2:3 quando o quadro não é fixo). */
  tamanhos: string[];
  /** Teto plausível de imagens de entrada antes do limite do modelo. */
  anexos: number;
  /** Caracteres de referência do prompt da imagem (estimativa, não teto do que é enviado). */
  promptCaracteres: number;
  sistemas: SistemasDoPreparo;
};

export type ModelosDoOrcamento = { imagem: ModeloIa; leitura: ModeloIa | null; diretor_arte: ModeloIa | null };

export type OrcamentoDaLamina = {
  total: number;
  imagem: number;
  preparo: number;
  jev: number;
  margem: number;
  qualidade: Qualidade;
  imagensEntrada: number;
  etapas: { etapa: NomeDaEtapa; usd: number }[];
};

const arred = (v: number) => Math.round(v * 1_000_000) / 1_000_000;

/** As etapas pagas de preparo que este pedido pode fazer antes da imagem. */
export function etapasDoPreparo(p: PedidoDaLamina): EtapaDoPreparo[] {
  const nomes: NomeDaEtapa[] = [];
  if (p.textoEnxuto && !p.ads) nomes.push("texto_enxuto");
  if (p.logo) nomes.push("leitura_da_logo");
  // Replicar ou série pela referência da capa: o molde de cada referência.
  for (let i = 0; i < p.refs; i++) nomes.push("molde");
  const comReferencia = p.refs > 0 && !p.ads;
  if (comReferencia && p.adaptacao) nomes.push("leitura_do_conteudo", "cena");
  if (comReferencia && p.inventario) nomes.push("inventario");
  // Preenchimento: o da referência ou, se a lâmina não replicar, o da arte rápida com inventário guardado.
  if (!p.ads && ((comReferencia && p.inventario) || p.preenchimentoDaArteRapida)) nomes.push("preenchimento");
  return nomes.map((etapa) => {
    const e = ETAPAS[etapa];
    return {
      etapa,
      papel: e.papel,
      caracteres: Math.max(0, p.sistemas[etapa] || 0) + PEDIDO_BASE_CARACTERES + e.serie * Math.max(0, p.textoDaSerie),
      imagens: e.imagens,
      saida: e.saida,
    };
  });
}

/** Imagens de entrada que o modelo recebe de fato (o mesmo corte do motor em chamarImagem). */
export function imagensDeEntrada(m: ModeloIa, anexos: number): number {
  const limite = capacidadesDoModelo(m).refs_max ?? anexos;
  return Math.min(Math.max(0, anexos), Math.max(0, limite));
}

/** Estimativa do pedido inteiro, só com o catálogo (sem rede, sem banco), pela fórmula do motor. */
export function orcamentoDaLamina(p: PedidoDaLamina, modelos: ModelosDoOrcamento): OrcamentoDaLamina {
  const etapas: { etapa: NomeDaEtapa; usd: number }[] = [];
  for (const e of etapasDoPreparo(p)) {
    const m = modelos[e.papel];
    // Sem modelo padrão do papel a etapa não cobra (ela mesma falha ou segue sem): não entra no orçamento.
    if (!m) continue;
    etapas.push({
      etapa: e.etapa,
      usd: estimarComModelo(m, { tokensEntrada: Math.ceil(e.caracteres / CARACTERES_POR_TOKEN) + e.imagens * TOKENS_POR_IMAGEM_ENTRADA, tokensSaida: e.saida }),
    });
  }
  const preparo = arred(etapas.reduce((s, e) => s + e.usd, 0));
  const jev = arred(Math.max(0, p.jevs) * custoJev(ENTRADA_DO_JEV_TOKENS));
  const qualidade: Qualidade = p.refs > 0 ? "alta" : p.qualidade;
  const enviadas = imagensDeEntrada(modelos.imagem, p.anexos);
  const tamanhos = p.tamanhos.length ? p.tamanhos : [null];
  // Mesma conta de chamarImagem. Preço por formato (por megapixel) e reserva 2:3: vale o tamanho mais caro.
  const imagem = Math.max(...tamanhos.map((tamanho) =>
    estimarComModelo(modelos.imagem, {
      imagens: 1,
      qualidade,
      tokensEntrada: Math.ceil(p.promptCaracteres / CARACTERES_POR_TOKEN) + enviadas * TOKENS_POR_IMAGEM_ENTRADA,
      imagensEntrada: enviadas,
      tamanho,
    })
  ));
  const margem = arred((preparo + jev) * MARGEM_DO_PREPARO);
  return { total: arred(imagem + preparo + jev + margem), imagem, preparo, jev, margem, qualidade, imagensEntrada: enviadas, etapas };
}

export type GarantirSaldo = (clientId: string, estimativaUsd: number, referencia?: { tipo?: string | null; id?: string | null } | null) => Promise<unknown>;

/**
 * Confere a carteira UMA vez pelo pedido inteiro, com a referência do trabalho (o motor escolhe a
 * carteira do cliente ou os Créditos do Laboratório), e só então executa. Sobe o mesmo IaMotorErro.
 */
export async function comOrcamentoDaLamina<T>(
  clientId: string,
  trabalhoId: string,
  o: Pick<OrcamentoDaLamina, "total">,
  executar: () => T | Promise<T>,
  garantir: GarantirSaldo = garantirSaldo,
): Promise<T> {
  if (o.total > 0) await garantir(clientId, o.total, { tipo: "estudio_trabalho", id: trabalhoId });
  return await executar();
}
