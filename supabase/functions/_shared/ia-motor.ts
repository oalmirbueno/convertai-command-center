/**
 * Motor de modelos da Mesa do cliente (docs/mesa-do-cliente/SPEC.md, secao 3).
 *
 * Unico lugar do painel que fala com provedores de IA para a Mesa. Toda
 * chamada segue a mesma ordem, sem atalho:
 *   1. le o modelo no catalogo (ia_modelos) com o cliente de servico
 *      (desligado ou indisponivel no provedor: erro);
 *   2. resolve a chave (SPEC 2.1): a chave propria do cliente para aquele
 *      provedor, pela RPC backend ia_chave_resolver; sem ela, a da agencia
 *      (ambiente) quando ia_clientes_config.usar_chave_agencia e verdadeiro ou
 *      nao ha linha; senao erro cliente_sem_chave. Agencia sem chave no
 *      ambiente: erro provedor_sem_chave.
 *      Rota de reserva (decisao do dono, 2026-09-22): se o modelo pedido e do
 *      OpenRouter e nao ha chave do OpenRouter (nem do cliente, nem da
 *      agencia), o motor usa o equivalente direto do catalogo quando existe
 *      ("openrouter:openai/gpt-6-sol" vira a linha openai com modelo_api
 *      "gpt-6-sol"; "openrouter:anthropic/claude-opus-5.5" vira a linha
 *      anthropic "claude-opus-5-5"), com os precos e a chave desse provedor.
 *      So quando nem o equivalente tem chave o erro original sobe
 *      (provedor_sem_chave ou cliente_sem_chave). O uso fica registrado no
 *      modelo que de fato respondeu.
 *      Reserva por credito: se o OpenRouter responder 402 (sem credito) ou
 *      401 (chave recusada), o motor tenta o equivalente direto com chave na
 *      mesma chamada (conferindo de novo cota e saldo) e devolve o aviso
 *      reservaUsada = "openrouter_sem_credito"; sem equivalente, erro
 *      openrouter_sem_credito (402) pedindo recarga. O caminho inverso
 *      (18/10/2026): a conta DIRETA (OpenAI, Anthropic) sem credito (429
 *      insufficient_quota, "no credits remaining") ou com a chave recusada
 *      (401) vai pelo mesmo modelo no OpenRouter, com reservaUsada =
 *      "direto_sem_credito"; o 429 de limite por minuto nao muda de rota
 *      (recusa-do-provedor.ts separa os dois). Sem OpenRouter, erro
 *      provedor_sem_credito com a frase de recarga. O registro do uso
 *      acontece uma vez so, depois da chamada que deu certo: sem cobranca
 *      dupla;
 *   3. estima o custo pela tabela; com chave do cliente, confere a cota do mes
 *      (gasto_mes_usd + estimativa <= cota_mensal_usd, senao erro
 *      cota_da_chave_esgotada); depois confere a carteira do cliente
 *      (saldo menor que a estimativa: erro saldo_insuficiente com o que falta);
 *   4. chama o provedor com tempo limite (texto 120 s, imagem 150 s);
 *   5. calcula o custo real (o do provedor quando ele informa; senao tokens
 *      vezes a tabela; imagem vezes preco_imagem[qualidade]) e grava o uso
 *      pela RPC ia_registrar_uso (com chave_origem e chave_id), que debita a
 *      carteira.
 *
 * Provedores:
 * - texto (OpenAI Responses, Anthropic Messages, OpenRouter Chat): corpo-dos-provedores.ts.
 * - openai: Images API (generations; edits em multipart com referencias e mascara).
 * - openrouter: imagem: GPT Image e todo modelo
 *   so de imagem (Seedream, FLUX.2, MAI, Riverflow, Qwen, Grok, Krea) pela API
 *   de imagens (POST /api/v1/images), com proporcao, resolucao (1K, 2K, 4K),
 *   qualidade, semente e fundo so quando o modelo aceita; Gemini segue no chat
 *   (modalities image+text), com image_size quando a resolucao e pedida.
 *   Referencias cortadas no limite de cada modelo (capacidades-imagem.ts), com
 *   aviso. O custo vem em usage.cost.
 *
 * Catalogo: listarCatalogoOpenRouter le a lista publica do OpenRouter (chat
 * e imagens, com preco e capacidades de cada endpoint) e converte para linhas
 * de ia_modelos (usada pela acao sincronizar_catalogo do ia-gateway, que roda
 * todo dia).
 *
 * Privacidade: nunca registrar chave (nem o segredo do Vault) nem prompt em
 * log. Os logs daqui levam so codigo de erro, status e ids.
 */

import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { tetoDeSaidaNoProvedor } from "./teto-de-saida.ts";
import { chave as chaveDoPainel } from "./chaves.ts";
import { esquemaNoProvedor, LIMITE_DE_OPCIONAIS, LIMITE_DE_UNIOES, respostaNoFormatoOriginal } from "./esquema-compativel.ts";
import {
  capacidadesDaListaDeImagens,
  type CapacidadesImagem,
  capacidadesDoModelo,
  type EndpointDeImagemOpenRouter,
  type ModeloDeImagemOpenRouter,
  OPENROUTER_IMAGENS_URL,
  precoDasEntradas,
  precoImagemDoEndpoint,
  precoPorImagem,
  precosDoEndpoint,
  proporcaoEntre,
  qualidadeParaModelo,
  imagensNoTetoDeBytes,
  mensagensNoTetoDeBytes,
  referenciasNoLimite,
  type Resolucao,
  resolucaoParaModelo,
  urlDosEndpointsDeImagem,
} from "./capacidades-imagem.ts";
// Frente SPP (30/09): o método da casa (superpoderes) entra no fim do sistema, fora dos tetos que existem.
import { juntarMetodoAoSistema, type MetodoInjetado } from "./superpoderes-catalogo.ts";
import { base64 as paraBase64, betasDoCorpoAnthropic, corpoAnthropic, corpoOpenAi, corpoOpenRouter, type EntradaDoCorpo, type FonteDaWeb, fontesDaAnthropic, fontesDaOpenAi, fontesDoOpenRouter, nomeEsquema } from "./corpo-dos-provedores.ts";
import { ehApelidoDoOpenRouter, type ModeloOpenRouterBruto, niveisDeRaciocinio, por1m, type RecursosDoModelo, recursosDoOpenRouter } from "./recursos-dos-modelos.ts";
// 18/10: o que a recusa do provedor quer dizer (sem crédito, chave recusada, limite por minuto) e a decisão da reserva.
import { classificarRecusa, mensagemChaveRecusada, mensagemSemCredito, nomeDoProvedor, vaiPeloOpenRouter } from "./recusa-do-provedor.ts";

export {
  aceitaResolucao,
  type CapacidadesImagem,
  capacidadesDoModelo,
  lerResolucao,
  limiteDeReferencias,
  precoPorImagem,
  type Resolucao,
  RESOLUCOES,
} from "./capacidades-imagem.ts";

export type Provedor = "openai" | "anthropic" | "openrouter";
export type TipoModelo = "texto" | "imagem";
export type Qualidade = "baixa" | "media" | "alta";
/**
 * Papéis das mesas novas (frente BAS, 29/09): o mesmo nome é papel em
 * ia_modelos.padrao_para (modeloPadrao), tarefa e agente em ia_usos
 * (migration 20260930000000_papeis_de_modelo_das_mesas_novas.sql).
 */
export type PapelDasMesasNovas =
  | "proposta"
  | "contrato"
  | "briefing"
  | "conselho"
  | "identidade"
  | "naming"
  | "site"
  | "motion"
  | "documento";
export const PAPEIS_DAS_MESAS_NOVAS: PapelDasMesasNovas[] = [
  "proposta",
  "contrato",
  "briefing",
  "conselho",
  "identidade",
  "naming",
  "site",
  "motion",
  "documento",
];
export type Tarefa = "calendario" | "estudio" | "conversa" | "leitura_referencia" | "verificacao" | "contexto" | "ads" | "computador" | PapelDasMesasNovas;
export type Agente = "estrategista" | "diretor_arte" | "gerador_imagem" | "leitor" | "jev" | "contexto" | "estrategista_ads" | "computador" | PapelDasMesasNovas;

export type ModeloIa = {
  id: string;
  provedor: Provedor;
  modelo_api: string;
  tipo: TipoModelo;
  rotulo: string | null;
  preco_entrada_1m: number | null;
  preco_saida_1m: number | null;
  preco_cache_1m: number | null;
  /** {"baixa","media","alta"} por imagem 1024x1536; opcional "entrada_imagem_1m" para token de imagem de entrada. */
  preco_imagem: Record<string, number> | null;
  raciocinio: string[] | null;
  padrao_para: string[] | null;
  ativo: boolean;
  fonte_preco: string | null;
  conferido_em: string | null;
  /** Entrou pela sincronizacao e o dono ainda nao revisou. */
  novo?: boolean;
  /** O provedor ainda oferece o modelo. */
  disponivel?: boolean;
  contexto_tokens?: number | null;
  modalidades?: { entrada?: string[]; saida?: string[] } | null;
  /**
   * Modelos de imagem: referências máximas, resoluções, proporções, qualidade,
   * semente, fundo transparente e a API do OpenRouter (capacidades-imagem.ts).
   * Coluna nova (docs/mesa-foto/migrations/03_modelos_canvas.sql); sem ela
   * valem as famílias conhecidas.
   */
  capacidades?: CapacidadesImagem | null;
  /** Modelos de texto (recursos-dos-modelos.ts). */
  recursos?: Partial<RecursosDoModelo> | null;
};

export type ImagemEntrada = { bytes: Uint8Array; mime: string; nome?: string };
export type MensagemMotor = { papel: "usuario" | "agente"; conteudo: string; imagens?: ImagemEntrada[] };
export type EsquemaJson = { nome?: string; schema: Record<string, unknown> } | Record<string, unknown>;
export type ReferenciaUso = { tipo: string; id: string };

export type EntradaTexto = {
  clientId: string;
  tarefa: Tarefa;
  agente: Agente;
  modeloId: string;
  sistema: string;
  mensagens: MensagemMotor[];
  raciocinio?: string;
  pesquisaWeb?: boolean;
  /** Busca web só nestes domínios (vazio: a web toda). */
  dominiosWeb?: string[];
  esquemaJson?: EsquemaJson;
  /** Cache do prompt nos Claude: liga sozinho com sistema grande; "1h" ou false. */
  cachePrompt?: boolean | "1h";
  referencia?: ReferenciaUso;
  criadoPor?: string | null;
  maxTokensSaida?: number;
  /**
   * Tempo limite da chamada ao provedor (padrão TIMEOUT_TEXTO_MS). Tarefas longas
   * (planejar o mês com raciocínio alto) pedem mais; a função precisa responder
   * com fôlego (resposta-com-folego.ts) para a plataforma não cortar em 150 s.
   */
  timeoutMs?: number;
  /**
   * Frente SPP (30/09): o método da casa (superpoderes-catalogo.ts), montado por
   * superpoderesPara. Vai no fim do sistema nos 3 provedores e na estimativa, e o
   * uso registra quais métodos foram. Sem ele, o sistema sai byte a byte igual.
   * Proibido no gerador de imagem, nos leitores, nas conferências, no diretor e
   * nas variações da Mesa Foto e na escreverCena (motores.ts: SEM_METODO_DE_PROPOSITO).
   */
  metodo?: MetodoInjetado | null;
};

export type SaidaTexto = {
  texto: string;
  json?: unknown;
  usoId: string;
  custoUsd: number;
  saldoUsd: number;
  modeloId: string;
  /** Aviso para a tela quando o motor atendeu por outro caminho (a funcao de borda devolve como reserva_usada). */
  reservaUsada?: ReservaUsada;
  /** Páginas citadas pela busca web (só com pesquisaWeb). */
  fontes?: FonteDaWeb[];
};

export type EntradaImagem = {
  clientId: string;
  modeloId: string;
  prompt: string;
  referencias: ImagemEntrada[];
  qualidade: Qualidade;
  tamanho: "1024x1536" | "1088x1360" | string;
  /** Prompt a usar se o provedor recusar o 4:5 e a arte sair em 2:3 (quadro 4:5 no centro). */
  promptSe2x3?: string;
  /** Sem reserva em 2:3: a tela dupla do carrossel contínuo só serve no tamanho pedido. */
  tamanhoFixo?: boolean;
  editar?: { bytes: Uint8Array; mascara?: Uint8Array };
  /**
   * Fundo transparente (Mesa Foto): vai como `background: "transparent"` no
   * GPT Image (OpenAI direto e API de imagens do OpenRouter). Modelo que não
   * aceita (Gemini pelo chat do OpenRouter) recusa antes de cobrar, com
   * entrada_invalida e motivo fundo_transparente_nao_suportado: nunca cai
   * calado para fundo opaco.
   */
  fundo?: "transparente";
  /** Sem ele, PNG como sempre. GIF só existe no GPT Image 2.6 pelo OpenRouter: quem pede usa mesmoModelo (sem reserva em PNG). */
  formatoSaida?: "gif";
  /**
   * Resolução pedida (Mesa Foto: 1K, 2K, 4K). Vai ao provedor só quando o
   * modelo aceita (capacidades.resolucoes); aceita outra: a mais perto abaixo,
   * com aviso em SaidaImagem.avisos. Sem ela, o corpo sai como antes.
   */
  resolucao?: Resolucao | null;
  /** Semente (reprodutibilidade), só nos modelos que aceitam. */
  seed?: number | null;
  /**
   * Só o mesmo modelo (ou o equivalente dele em outra conta) pode atender:
   * sem a reserva por "gerador da mesma família" ou "qualquer gerador ativo".
   * O panorama do carrossel contínuo precisa do tamanho em pixels do GPT
   * Image; outro gerador devolveria outra proporção e o corte daria zoom.
   */
  mesmoModelo?: boolean;
  referencia?: ReferenciaUso;
  criadoPor?: string | null;
  tarefa?: Tarefa;
  agente?: Agente;
};

export type SaidaImagem = {
  /** Bytes como o provedor devolveu (PNG, JPEG ou WebP: ver mime). */
  png: Uint8Array;
  mime: string;
  /** Tamanho em que a arte saiu de fato (4:5 pedido ou 2:3 de reserva). */
  tamanho: string;
  usoId: string;
  custoUsd: number;
  saldoUsd: number;
  modeloId: string;
  /** Aviso para a tela quando o motor atendeu por outro caminho (a funcao de borda devolve como reserva_usada). */
  reservaUsada?: ReservaUsada;
  /** Resolução que foi ao provedor (null quando o modelo não escolhe). */
  resolucao?: Resolucao | null;
  /** Imagens de entrada que foram de fato (depois do limite do modelo). */
  referenciasEnviadas?: number;
  /** Referências cortadas pelo limite, resolução ajustada e afins. */
  avisos?: string[];
  /**
   * Imagens além da primeira na mesma resposta (chat do OpenRouter): o Nano
   * Banana 3 devolve fundo + camadas transparentes quando pedem para separar.
   * O custo do provedor já cobre todas.
   */
  extras?: Array<{ bytes: Uint8Array; mime: string }>;
  /** Texto que o modelo escreveu junto das imagens (ex.: nomes das camadas). */
  texto?: string;
};

export type EntradaEstimativa = {
  modeloId: string;
  tipo: TipoModelo;
  tokensEntrada?: number;
  tokensSaida?: number;
  imagens?: number;
  qualidade?: Qualidade;
  buscasWeb?: number;
  /** Imagem: resolução pedida (preço por variante) e imagens de entrada (preço por referência). */
  resolucao?: Resolucao | null;
  imagensEntrada?: number;
  tamanho?: string | null;
};

export type CodigoErroMotor =
  | "saldo_insuficiente"
  | "provedor_sem_chave"
  | "cliente_sem_chave"
  | "cota_da_chave_esgotada"
  | "chave_indisponivel"
  | "modelo_inexistente"
  | "modelo_inativo"
  | "modelo_indisponivel"
  | "modelo_tipo_errado"
  | "raciocinio_nao_aceito"
  | "provedor_sem_imagem"
  | "provedor_erro"
  | "provedor_timeout"
  | "provedor_recusou"
  | "openrouter_sem_credito"
  | "provedor_sem_credito"
  | "resposta_vazia"
  | "json_invalido"
  | "uso_nao_registrado"
  | "entrada_invalida";

const STATUS_POR_CODIGO: Record<CodigoErroMotor, number> = {
  saldo_insuficiente: 402,
  provedor_sem_chave: 503,
  cliente_sem_chave: 403,
  cota_da_chave_esgotada: 402,
  chave_indisponivel: 503,
  modelo_inexistente: 404,
  modelo_inativo: 409,
  modelo_indisponivel: 410,
  modelo_tipo_errado: 400,
  raciocinio_nao_aceito: 400,
  provedor_sem_imagem: 400,
  provedor_erro: 502,
  provedor_timeout: 504,
  provedor_recusou: 422,
  openrouter_sem_credito: 402,
  provedor_sem_credito: 402,
  resposta_vazia: 502,
  json_invalido: 502,
  uso_nao_registrado: 500,
  entrada_invalida: 400,
};

export class IaMotorErro extends Error {
  codigo: CodigoErroMotor;
  status: number;
  detalhes: Record<string, unknown>;
  constructor(codigo: CodigoErroMotor, mensagem: string, detalhes: Record<string, unknown> = {}) {
    super(mensagem);
    this.name = "IaMotorErro";
    this.codigo = codigo;
    this.status = STATUS_POR_CODIGO[codigo];
    this.detalhes = detalhes;
  }
  paraJson() {
    return { error: this.codigo, mensagem: this.message, ...this.detalhes };
  }
}

// Tempos limite de toda chamada externa.
export const TIMEOUT_TEXTO_MS = 120_000;
// Imagem: 280 s. O panorama do carrossel contínuo (3264 x 1360) levou 136 s na
// qualidade baixa; nas maiores passaria de 150 s. A função tem 400 s no plano Pro e
// faz uma imagem por chamada (preparar_fundo e gerar_card são chamadas separadas).
export const TIMEOUT_IMAGEM_MS = 280_000;
export const TIMEOUT_LISTA_MS = 30_000;

// Busca na web cobrada por chamada, fora dos tokens (US$ 10 por mil nos dois).
// OpenAI: https://platform.openai.com/docs/pricing (ferramentas). Anthropic:
// https://docs.claude.com/en/docs/agents-and-tools/tool-use/web-search-tool
export const CUSTO_BUSCA_WEB_USD: Record<Provedor, number> = { openai: 0.01, anthropic: 0.01, openrouter: 0 };

const QUALIDADE_OPENAI: Record<Qualidade, string> = { baixa: "low", media: "medium", alta: "high" };

// Saida estimada por nivel de raciocinio (so para a checagem previa).
const SAIDA_ESTIMADA: Record<string, number> = {
  none: 3_000, minimal: 3_000, low: 4_000, medium: 8_000, high: 16_000, xhigh: 24_000, max: 32_000,
};
// Exportadas (04/12/2026) para o orçamento da lâmina do Estúdio estimar como o motor estima.
export const TOKENS_POR_IMAGEM_ENTRADA = 1_600;
export const CARACTERES_POR_TOKEN = 3.5;
const TOKENS_BUSCA_WEB_ESTIMADOS = 10_000;
const BUSCAS_ESTIMADAS = 3;

const ENV_CHAVE: Record<Provedor, string> = {
  openai: "OPENAI_API_KEY",
  anthropic: "ANTHROPIC_API_KEY",
  openrouter: "OPENROUTER_API_KEY",
};

let servico: SupabaseClient | null = null;
function clienteServico(): SupabaseClient {
  if (!servico) {
    servico = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return servico;
}

/** A chave da agencia: o ambiente do servidor e, sem ele, o cofre do painel (chaves.ts). */
export async function chaveDoProvedor(provedor: Provedor): Promise<string> {
  const chave = await chaveDoPainel(ENV_CHAVE[provedor]);
  if (!chave) {
    throw new IaMotorErro("provedor_sem_chave", `O provedor ${provedor} ainda nao tem chave configurada.`, { provedor });
  }
  return chave;
}

export type ChaveResolvida = {
  /** Segredo em memoria so durante a chamada. Nunca logar nem devolver. */
  segredo: string;
  origem: "cliente" | "agencia";
  chaveId: string | null;
  cotaMensalUsd: number | null;
  gastoMesUsd: number;
};

/**
 * Resolve a chave de uma chamada (SPEC 2.1). Ordem: chave ativa do cliente
 * (RPC so backend ia_chave_resolver, segredo lido do Vault); sem ela, a da
 * agencia se o cliente permitir (ou nao tiver configuracao); senao bloqueia.
 */
export async function resolverChave(clientId: string, provedor: Provedor): Promise<ChaveResolvida> {
  const servicoDb = clienteServico();
  const { data, error } = await servicoDb.rpc("ia_chave_resolver", { _client_id: clientId, _provedor: provedor });
  if (error) {
    throw new IaMotorErro("chave_indisponivel", "Nao foi possivel resolver a chave de IA do cliente.", { provedor, erro_banco: error.code ?? null });
  }
  const linha = (Array.isArray(data) ? data[0] : data) as
    | { chave_id?: string | null; segredo?: string | null; cota_mensal_usd?: unknown; gasto_mes_usd?: unknown }
    | null
    | undefined;
  const segredo = typeof linha?.segredo === "string" ? linha.segredo.trim() : "";
  if (segredo) {
    return {
      segredo,
      origem: "cliente",
      chaveId: linha?.chave_id ? String(linha.chave_id) : null,
      cotaMensalUsd: linha?.cota_mensal_usd == null ? null : num(linha.cota_mensal_usd),
      gastoMesUsd: num(linha?.gasto_mes_usd),
    };
  }

  const { data: config, error: erroConfig } = await servicoDb
    .from("ia_clientes_config")
    .select("usar_chave_agencia")
    .eq("client_id", clientId)
    .maybeSingle();
  if (erroConfig) {
    throw new IaMotorErro("chave_indisponivel", "Nao foi possivel ler a configuracao de IA do cliente.", { provedor });
  }
  // Sem linha de configuracao vale o padrao: usar a chave da agencia.
  const usarAgencia = (config as { usar_chave_agencia?: boolean } | null)?.usar_chave_agencia !== false;
  if (!usarAgencia) {
    throw new IaMotorErro("cliente_sem_chave", `O cliente nao tem chave propria de ${provedor} e nao usa a chave da agencia.`, { provedor });
  }
  return { segredo: await chaveDoProvedor(provedor), origem: "agencia", chaveId: null, cotaMensalUsd: null, gastoMesUsd: 0 };
}

/** Com chave do cliente, a cota do mes precisa cobrir a estimativa. */
export function garantirCota(chave: ChaveResolvida, estimativaUsd: number) {
  if (chave.origem !== "cliente" || chave.cotaMensalUsd == null) return;
  if (chave.gastoMesUsd + estimativaUsd > chave.cotaMensalUsd) {
    throw new IaMotorErro("cota_da_chave_esgotada", "A cota do mes da chave de IA do cliente acabou.", {
      chave_id: chave.chaveId,
      cota_mensal_usd: arred(chave.cotaMensalUsd),
      gasto_mes_usd: arred(chave.gastoMesUsd),
      estimativa_usd: arred(estimativaUsd),
    });
  }
}

/**
 * Equivalente direto de um modelo do OpenRouter, pelo slug "dono/modelo".
 * So OpenAI e Anthropic tem conta direta; a Anthropic usa hifen onde o
 * OpenRouter usa ponto (claude-opus-5.5 no OpenRouter e claude-opus-5-5 na API).
 */
export function equivalenteDireto(m: Pick<ModeloIa, "provedor" | "modelo_api">): { provedor: Provedor; modeloApi: string } | null {
  if (m.provedor !== "openrouter") return null;
  const barra = m.modelo_api.indexOf("/");
  if (barra <= 0) return null;
  const dono = m.modelo_api.slice(0, barra);
  const nome = m.modelo_api.slice(barra + 1).split(":")[0];
  if (!nome) return null;
  if (dono === "openai") return { provedor: "openai", modeloApi: nome };
  if (dono === "anthropic") return { provedor: "anthropic", modeloApi: nome.replace(/\./g, "-") };
  return null;
}

export type ReservaUsada = "openrouter_sem_chave" | "openrouter_sem_credito" | "direto_sem_credito";

/**
 * Equivalente direto com chave, para a rota de reserva. A linha direta nao
 * precisa estar ativa (e o mesmo modelo que o dono escolheu), mas precisa
 * existir no catalogo com preco e estar disponivel. Sem equivalente ou sem
 * chave para ele: null.
 */
export async function rotaDireta(clientId: string, pedido: ModeloIa): Promise<{ m: ModeloIa; chave: ChaveResolvida } | null> {
  const eq = equivalenteDireto(pedido);
  if (!eq) return null;
  const { data } = await clienteServico()
    .from("ia_modelos")
    .select("*")
    .eq("provedor", eq.provedor)
    .eq("modelo_api", eq.modeloApi)
    .eq("tipo", pedido.tipo)
    .neq("disponivel", false)
    .limit(1);
  const direto = ((data ?? [])[0] as ModeloIa | undefined) ?? null;
  if (!direto) return null;
  try {
    return { m: direto, chave: await resolverChave(clientId, direto.provedor) };
  } catch {
    return null;
  }
}

/**
 * Modelo e chave de uma chamada. Sem chave do OpenRouter (nem do cliente,
 * nem da agencia), cai no equivalente direto; sem ele, sobe o erro original.
 */
export async function resolverRota(
  clientId: string,
  pedido: ModeloIa,
): Promise<{ m: ModeloIa; chave: ChaveResolvida; reserva?: ReservaUsada }> {
  try {
    return { m: pedido, chave: await resolverChave(clientId, pedido.provedor) };
  } catch (err) {
    const semChave = err instanceof IaMotorErro && (err.codigo === "provedor_sem_chave" || err.codigo === "cliente_sem_chave");
    if (!semChave || pedido.provedor !== "openrouter") throw err;
    const direta = await rotaDireta(clientId, pedido);
    // Nem o equivalente tem chave: vale o erro do modelo pedido.
    if (!direta) throw err;
    return { ...direta, reserva: "openrouter_sem_chave" };
  }
}

/**
 * Caminho inverso: a conta DIRETA do provedor (OpenAI, Anthropic) ficou sem
 * credito. A agencia paga pelo OpenRouter (dono, 23/09): o motor procura o
 * mesmo modelo no OpenRouter; sem ele, e for imagem, o gerador de imagem da
 * mesma familia no OpenRouter (o mais barato disponivel); sem isso, qualquer
 * gerador de imagem ativo no OpenRouter. Precisa da chave do OpenRouter.
 */
export async function rotaOpenRouter(clientId: string, pedido: ModeloIa, soOMesmo = false): Promise<{ m: ModeloIa; chave: ChaveResolvida } | null> {
  if (pedido.provedor === "openrouter") return null;
  const db = clienteServico();
  const base = () => db.from("ia_modelos").select("*").eq("provedor", "openrouter").eq("tipo", pedido.tipo).neq("disponivel", false);
  let achado: ModeloIa | null = null;
  const { data: igual } = await base().eq("modelo_api", `${pedido.provedor}/${pedido.modelo_api}`).limit(1);
  achado = ((igual ?? [])[0] as ModeloIa | undefined) ?? null;
  if (!achado && pedido.tipo === "imagem" && !soOMesmo) {
    const { data: familia } = await base().like("modelo_api", `${pedido.provedor}/%`).limit(20);
    const { data: ativos } = await base().eq("ativo", true).limit(20);
    const preco = (m: ModeloIa) => num((m.preco_imagem as Record<string, unknown> | null)?.media) || 999;
    const lista = [...((familia ?? []) as ModeloIa[]), ...((ativos ?? []) as ModeloIa[])];
    const daFamilia = ((familia ?? []) as ModeloIa[]).sort((a, b) => preco(a) - preco(b));
    achado = daFamilia[0] ?? lista.sort((a, b) => preco(a) - preco(b))[0] ?? null;
  }
  if (!achado) return null;
  try {
    return { m: achado, chave: await resolverChave(clientId, "openrouter") };
  } catch {
    return null;
  }
}

/**
 * A conta direta (nao OpenRouter) recusou por falta de credito ou com a chave
 * recusada (401, 18/10): a mesma chamada vai pelo OpenRouter. O limite por
 * minuto nao entra (decisao em recusa-do-provedor.ts, vaiPeloOpenRouter).
 */
export function ehDiretoSemCredito(err: unknown, m: ModeloIa): boolean {
  return err instanceof IaMotorErro && vaiPeloOpenRouter(m.provedor, err);
}

/** O OpenRouter recusou por falta de credito (402), chave invalida (401) ou limite de gasto da chave (403). */
export function ehOpenRouterSemCredito(err: unknown, m: ModeloIa): boolean {
  if (m.provedor !== "openrouter" || !(err instanceof IaMotorErro) || err.codigo !== "provedor_erro") return false;
  const status = Number(err.detalhes.status_provedor);
  return status === 402 || status === 401 || err.detalhes.limite_da_chave === true;
}

function erroOpenRouterSemCredito(err: IaMotorErro, pedido: ModeloIa): IaMotorErro {
  // Limite da chave: a frase já diz onde mexer (não é recarga da conta).
  if (err.detalhes.limite_da_chave === true) {
    return new IaMotorErro("openrouter_sem_credito", err.message, { modelo_id: pedido.id, status_provedor: err.detalhes.status_provedor ?? null, limite_da_chave: true });
  }
  return new IaMotorErro(
    "openrouter_sem_credito",
    "O OpenRouter recusou a chamada por falta de credito ou chave invalida, e este modelo nao tem equivalente direto com chave. Recarregue em https://openrouter.ai/settings/credits ou confira a chave do OpenRouter.",
    { modelo_id: pedido.id, status_provedor: err.detalhes.status_provedor ?? null },
  );
}

/**
 * Chama o provedor pela rota escolhida. Se o OpenRouter responder 402 ou 401,
 * tenta na mesma chamada o equivalente direto com chave, conferindo de novo
 * cota e saldo pela estimativa do modelo direto. Nenhum uso e registrado aqui:
 * quem chama registra uma vez so, no modelo que de fato atendeu, depois do
 * sucesso. Assim nao ha cobranca dupla.
 */
async function comReservaOpenRouter<R>(
  clientId: string,
  rota: { m: ModeloIa; chave: ChaveResolvida; reserva?: ReservaUsada },
  estimativaPara: (m: ModeloIa) => number,
  despachar: (m: ModeloIa, segredo: string) => Promise<R>,
  soOMesmo = false,
): Promise<{ r: R; m: ModeloIa; chave: ChaveResolvida; reserva?: ReservaUsada }> {
  try {
    return { r: await despachar(rota.m, rota.chave.segredo), m: rota.m, chave: rota.chave, reserva: rota.reserva };
  } catch (err) {
    // Conta direta sem credito: a mesma chamada vai pelo OpenRouter.
    if (ehDiretoSemCredito(err, rota.m)) {
      const viaOpenRouter = await rotaOpenRouter(clientId, rota.m, soOMesmo);
      if (!viaOpenRouter) throw err;
      const estimativa = estimativaPara(viaOpenRouter.m);
      garantirCota(viaOpenRouter.chave, estimativa);
      await garantirSaldo(clientId, estimativa);
      return {
        r: await despachar(viaOpenRouter.m, viaOpenRouter.chave.segredo),
        m: viaOpenRouter.m,
        chave: viaOpenRouter.chave,
        reserva: "direto_sem_credito",
      };
    }
    if (!ehOpenRouterSemCredito(err, rota.m)) throw err;
    const direta = await rotaDireta(clientId, rota.m);
    if (!direta) throw erroOpenRouterSemCredito(err as IaMotorErro, rota.m);
    const estimativa = estimativaPara(direta.m);
    garantirCota(direta.chave, estimativa);
    await garantirSaldo(clientId, estimativa);
    return { r: await despachar(direta.m, direta.chave.segredo), m: direta.m, chave: direta.chave, reserva: "openrouter_sem_credito" };
  }
}

// ---------------------------------------------------------------- utilidades

const num = (v: unknown): number => {
  const n = typeof v === "string" ? Number(v) : (v as number);
  return typeof n === "number" && Number.isFinite(n) ? n : 0;
};
const arred = (v: number) => Math.round(v * 1_000_000) / 1_000_000;

export { paraBase64 };

export function deBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// Copia para um ArrayBuffer proprio (o Blob nao aceita buffer compartilhado).
const paraBlob = (bytes: Uint8Array, mime: string) => new Blob([new Uint8Array(bytes)], { type: mime });
const dataUrl = (img: ImagemEntrada) => `data:${img.mime};base64,${paraBase64(img.bytes)}`;

/**
 * Toda chamada externa passa por aqui: nao existe fetch sem tempo limite.
 */
async function buscar(provedor: Provedor, url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch (err) {
    const nome = err instanceof Error ? err.name : "";
    console.warn("[ia-motor] provedor não respondeu", { provedor, erro: nome || String(err).slice(0, 200), prazo_ms: timeoutMs });
    if (nome === "TimeoutError" || nome === "AbortError") {
      throw new IaMotorErro("provedor_timeout", `O provedor ${provedor} nao respondeu em ${Math.round(timeoutMs / 1000)} s.`, { provedor });
    }
    throw new IaMotorErro("provedor_erro", `Falha de rede ao chamar ${provedor}.`, { provedor });
  }
  if (!res.ok) {
    // A mensagem do provedor vai no erro (nao no log) e cortada.
    let msg = "";
    let codigoDoCorpo: string | null = null;
    let tipoDoCorpo: string | null = null;
    try {
      const corpo = await res.json() as { error?: { message?: string; code?: unknown; type?: unknown; metadata?: { raw?: unknown } } | string; message?: string };
      msg = typeof corpo.error === "string" ? corpo.error : corpo.error?.message || corpo.message || "";
      // 18/10: a OpenAI separa sem crédito (insufficient_quota) de limite por minuto (rate_limit_exceeded) no code.
      if (typeof corpo.error === "object" && corpo.error) {
        codigoDoCorpo = corpo.error.code == null ? null : String(corpo.error.code);
        tipoDoCorpo = corpo.error.type == null ? null : String(corpo.error.type);
      }
      // Frente LR (29/09): o OpenRouter devolve só "Provider returned error"; o motivo real (ex.: "The image
      // data you provided does not represent a valid image") vem em error.metadata.raw.
      const raw = typeof corpo.error === "object" ? corpo.error?.metadata?.raw : undefined;
      if (raw != null) {
        let interno = "";
        try {
          const r = typeof raw === "string" ? JSON.parse(raw) : raw;
          interno = String(r?.error?.message || r?.message || "");
        } catch {
          interno = String(raw);
        }
        if (interno && interno !== msg) msg = msg ? `${msg} (${interno.slice(0, 240)})` : interno;
      }
    } catch { /* corpo sem JSON */ }
    // Frente LR: toda recusa do provedor fica no log da função (antes só ia no erro, e um catch que engolia apagava o rastro).
    console.warn("[ia-motor] provedor recusou", { provedor, status: res.status, motivo: String(msg).slice(0, 300) });
    const motivo = classificarRecusa(provedor, res.status, { mensagem: String(msg), codigo: codigoDoCorpo, tipo: tipoDoCorpo });
    // Chave do OpenRouter no limite de gasto DELA (limite por chave, não o saldo da conta). 26/09: a conta
    // estava recarregada e o painel dizia "sem crédito"; o motivo real era "Key limit exceeded (total limit)".
    // A regra mora em classificarRecusa (recusa-do-provedor.ts).
    if (motivo === "limite_da_chave") {
      throw new IaMotorErro("provedor_erro", "A chave que o painel usa na OpenRouter chegou ao limite de gasto dela (o limite é da chave, não o saldo da conta). Aumente ou tire o limite da chave em openrouter.ai/settings/keys.", {
        provedor,
        status_provedor: res.status,
        limite_da_chave: true,
      });
    }
    // Limite de uso do provedor por minuto: não é falta de crédito e não muda de rota. 18/10: o 429 de limite
    // da OpenAI fala em "billing" e "payment method"; o code (rate_limit_exceeded) e o "rate limit" decidem antes.
    if (motivo === "limite_de_uso") {
      throw new IaMotorErro("provedor_erro", `O provedor do modelo está no limite de uso neste momento (${provedor} 429). Tente de novo em instantes ou escolha outro modelo no seletor.`, {
        provedor,
        status_provedor: res.status,
        limite_de_uso: true,
      });
    }
    // OpenRouter sem crédito (402) ou com a chave recusada (401): provedor_erro com o status, que é o que
    // ehOpenRouterSemCredito lê para tentar o equivalente direto (sem ele, erro openrouter_sem_credito).
    // Antes do 18/10 o 402 com "credits" no texto virava provedor_sem_credito e a reserva direta nunca rodava.
    if (provedor === "openrouter" && (motivo === "sem_credito" || motivo === "chave_recusada")) {
      throw new IaMotorErro("provedor_erro", `O OpenRouter recusou a chamada (${res.status}): ${motivo === "sem_credito" ? "sem crédito" : "chave recusada"}.`, {
        provedor,
        status_provedor: res.status,
        ...(motivo === "sem_credito" ? { sem_credito: true } : { chave_recusada: true }),
      });
    }
    // Conta direta sem crédito (a da agência ou a do cliente): mensagem clara, não o texto cru. O motor tenta
    // o mesmo modelo pelo OpenRouter antes (comReservaOpenRouter); esta frase só chega à tela sem reserva.
    if (motivo === "sem_credito") {
      throw new IaMotorErro("provedor_sem_credito", mensagemSemCredito(provedor), {
        provedor,
        provedor_nome: nomeDoProvedor(provedor),
        status_provedor: res.status,
      });
    }
    // Chave da conta direta recusada (401): também vai pelo OpenRouter quando há rota.
    if (motivo === "chave_recusada") {
      throw new IaMotorErro("provedor_erro", mensagemChaveRecusada(provedor), {
        provedor,
        status_provedor: res.status,
        chave_recusada: true,
      });
    }
    throw new IaMotorErro("provedor_erro", `${provedor} respondeu ${res.status}${msg ? `: ${String(msg).slice(0, 300)}` : ""}`, {
      provedor,
      status_provedor: res.status,
    });
  }
  // O corpo também corre contra o mesmo tempo limite: lido aqui, o estouro vira
  // provedor_timeout (antes escapava como TimeoutError e virava "falha inesperada").
  try {
    const corpo = await res.arrayBuffer();
    return new Response(corpo, { status: res.status, headers: res.headers });
  } catch (err) {
    const nome = err instanceof Error ? err.name : "";
    if (nome === "TimeoutError" || nome === "AbortError") {
      throw new IaMotorErro("provedor_timeout", `O provedor ${provedor} nao terminou a resposta em ${Math.round(timeoutMs / 1000)} s.`, { provedor });
    }
    throw new IaMotorErro("provedor_erro", `Falha de rede ao ler a resposta de ${provedor}.`, { provedor });
  }
}

/**
 * Esquema na forma que o provedor aceita (ESQ 30/09). Modelo da Anthropic,
 * direto ou anthropic/* no OpenRouter: sem enum com null, sem minimum e
 * maximum e, acima de 16 uniões, com o vazio no lugar do null
 * (esquema-compativel.ts). OpenAI e os outros modelos do OpenRouter: o
 * esquema original, sem mudança nenhuma. O que ainda ficar fora das regras
 * vai para o log (o provedor devolve 400 e a tela mostra).
 */
function esquemaDoProvedor(m: ModeloIa, e: EsquemaJson): EsquemaJson {
  const { esquema, conversao } = esquemaNoProvedor(m, e);
  if (conversao && (conversao.depois.problemas.length || conversao.depois.unioes.length > LIMITE_DE_UNIOES || conversao.depois.opcionais.length > LIMITE_DE_OPCIONAIS)) {
    console.warn("[ia-motor] esquema fora das regras da Anthropic mesmo convertido", {
      esquema: nomeEsquema(e).nome,
      modelo: m.id,
      unioes: conversao.depois.unioes.length,
      opcionais: conversao.depois.opcionais.length,
      problemas: conversao.depois.problemas.slice(0, 5),
    });
  }
  return esquema as EsquemaJson;
}

function lerJson(texto: string): unknown {
  const limpo = texto.trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  try {
    return JSON.parse(limpo);
  } catch {
    const ini = limpo.search(/[[{]/);
    const fim = Math.max(limpo.lastIndexOf("}"), limpo.lastIndexOf("]"));
    if (ini >= 0 && fim > ini) {
      try { return JSON.parse(limpo.slice(ini, fim + 1)); } catch { /* cai no erro abaixo */ }
    }
    throw new IaMotorErro("json_invalido", "O modelo nao devolveu JSON valido.");
  }
}

// ------------------------------------------------------------------ catalogo

export async function carregarModelo(modeloId: string, tipo?: TipoModelo): Promise<ModeloIa> {
  const { data, error } = await clienteServico().from("ia_modelos").select("*").eq("id", modeloId).maybeSingle();
  if (error) throw new IaMotorErro("modelo_inexistente", `Catalogo indisponivel: ${error.message}`, { modelo_id: modeloId });
  if (!data) throw new IaMotorErro("modelo_inexistente", `Modelo ${modeloId} nao esta no catalogo.`, { modelo_id: modeloId });
  const m = data as ModeloIa;
  if (!m.ativo) throw new IaMotorErro("modelo_inativo", `Modelo ${modeloId} esta desligado no catalogo.`, { modelo_id: modeloId });
  if (m.disponivel === false) {
    throw new IaMotorErro("modelo_indisponivel", `O provedor nao oferece mais o modelo ${modeloId}.`, { modelo_id: modeloId });
  }
  if (tipo && m.tipo !== tipo) {
    throw new IaMotorErro("modelo_tipo_errado", `Modelo ${modeloId} e de ${m.tipo}, nao de ${tipo}.`, { modelo_id: modeloId });
  }
  return m;
}

/** Modelo padrao de um papel (estrategista, diretor_arte, imagem, leitura e os das mesas novas). */
export async function modeloPadrao(papel: string): Promise<ModeloIa | null> {
  const { data } = await clienteServico().from("ia_modelos").select("*").eq("ativo", true).contains("padrao_para", [papel]).limit(1);
  return ((data ?? [])[0] as ModeloIa | undefined) ?? null;
}

/**
 * Modelo de um pedido das mesas novas: o escolhido na tela (SeletorDeModelo)
 * quando existe; senão o padrao do papel; senão o da estrategia (mesma regra
 * de padraoPara em src/lib/mesa/api.ts). null = nenhum modelo de texto ligado.
 */
export async function modeloDoPapel(papel: PapelDasMesasNovas, escolhidoId?: string | null): Promise<ModeloIa | null> {
  if (escolhidoId) return await carregarModelo(escolhidoId, "texto");
  return (await modeloPadrao(papel)) ?? (await modeloPadrao("estrategista"));
}

type UsoTokens = {
  entrada: number;
  saida: number;
  cache: number;
  /** Entrada escrita no cache de 5 min e 1 h (1,25x e 2x, ou o preço publicado). */
  cacheEscrita?: number;
  cacheEscrita1h?: number;
  /** Parte da entrada que e imagem (so modelos de imagem). */
  entradaImagem?: number;
  imagens?: number;
  qualidade?: Qualidade;
  buscasWeb?: number;
  /** Imagem: resolução que foi ao provedor e quantas imagens de entrada. */
  resolucao?: Resolucao | null;
  imagensEntrada?: number;
};

/**
 * Custo pela tabela do catalogo. Entrada em cache paga preco_cache_1m (ou o
 * preco cheio quando o catalogo nao tem preco de cache). Imagem paga o preco
 * por imagem da qualidade, a menos que o provedor informe tokens de saida e o
 * catalogo tenha preco de saida por token.
 */
export function custoPelaTabela(m: ModeloIa, u: UsoTokens): number {
  const pe = num(m.preco_entrada_1m);
  const ps = num(m.preco_saida_1m);
  const pc = m.preco_cache_1m == null ? pe : num(m.preco_cache_1m);
  const busca = num(u.buscasWeb) * custoDaBuscaWeb(m);
  if (m.tipo === "imagem") {
    const pImgEntrada = m.preco_imagem && m.preco_imagem.entrada_imagem_1m != null ? num(m.preco_imagem.entrada_imagem_1m) : pe;
    const entradaImagem = Math.min(num(u.entradaImagem), num(u.entrada));
    const entradaTexto = num(u.entrada) - entradaImagem;
    const custoEntrada = (entradaTexto * pe + entradaImagem * pImgEntrada) / 1_000_000;
    // Modelo cobrado por imagem de entrada (Seedream, Qwen, Grok): soma por referência.
    const entradasPorImagem = precoDasEntradas(m, num(u.imagensEntrada));
    if (num(u.saida) > 0 && ps > 0) return arred(custoEntrada + entradasPorImagem + (num(u.saida) * ps) / 1_000_000);
    // Com resolução, o preço da variante (res_2K, por megapixel ou por token); sem ela, o da qualidade.
    const porImagem = u.resolucao ? precoPorImagem(m, u.qualidade ?? "media", u.resolucao) : num(m.preco_imagem?.[u.qualidade ?? "media"]);
    return arred(custoEntrada + entradasPorImagem + num(u.imagens ?? 1) * porImagem);
  }
  const cache = Math.min(num(u.cache), num(u.entrada));
  const escrita = Math.min(num(u.cacheEscrita), num(u.entrada) - cache);
  const escrita1h = Math.min(num(u.cacheEscrita1h), num(u.entrada) - cache - escrita);
  const r = m.recursos || {};
  const pw = r.cache_escrita_1m != null ? num(r.cache_escrita_1m) : pe * 1.25;
  const pw1h = r.cache_escrita_1h_1m != null ? num(r.cache_escrita_1h_1m) : pe * 2;
  const cheia = num(u.entrada) - cache - escrita - escrita1h;
  return arred((cheia * pe + cache * pc + escrita * pw + escrita1h * pw1h + num(u.saida) * ps) / 1_000_000 + busca);
}

/** US$ por busca web: o publicado do modelo ou o do provedor. */
export function custoDaBuscaWeb(m: Pick<ModeloIa, "provedor" | "recursos">): number {
  const publicado = m.recursos && m.recursos.busca_web_usd;
  return typeof publicado === "number" && Number.isFinite(publicado) && publicado >= 0 ? publicado : CUSTO_BUSCA_WEB_USD[m.provedor];
}

/** Estimativa pela tabela do catalogo, sem chamar provedor. */
export async function estimar(e: EntradaEstimativa): Promise<number> {
  const m = await carregarModelo(e.modeloId, e.tipo);
  return estimarComModelo(m, e);
}

export function estimarComModelo(m: ModeloIa, e: Omit<EntradaEstimativa, "modeloId" | "tipo">): number {
  if (m.tipo === "imagem") {
    // Resolução pedida: preço da variante (1K, 2K, 4K, megapixel ou token); sem ela, o da qualidade, como antes.
    const porImagem = e.resolucao || m.preco_imagem?.por_megapixel != null
      ? precoPorImagem(m, e.qualidade ?? "media", e.resolucao ?? null, e.tamanho ?? null)
      : num(m.preco_imagem?.[e.qualidade ?? "media"]);
    const pImgEntrada = m.preco_imagem && m.preco_imagem.entrada_imagem_1m != null ? num(m.preco_imagem.entrada_imagem_1m) : num(m.preco_entrada_1m);
    // Na estimativa toda a entrada e cobrada como imagem: fica do lado seguro.
    return arred(num(e.imagens ?? 1) * porImagem + (num(e.tokensEntrada) * pImgEntrada) / 1_000_000 + precoDasEntradas(m, num(e.imagensEntrada)));
  }
  return custoPelaTabela(m, { entrada: num(e.tokensEntrada), saida: num(e.tokensSaida), cache: 0, buscasWeb: num(e.buscasWeb) });
}

// ------------------------------------------------------------------ carteira

export async function lerSaldo(clientId: string): Promise<number> {
  const { data, error } = await clienteServico().from("ia_carteiras").select("saldo_usd").eq("client_id", clientId).maybeSingle();
  if (error) throw new IaMotorErro("entrada_invalida", `Carteira indisponivel: ${error.message}`);
  return num((data as { saldo_usd?: unknown } | null)?.saldo_usd);
}

/**
 * 19/10/2026: arte do Estúdio livre (registrada em estudio_livre_trabalhos) não usa a carteira do cliente.
 * 20/10 (dono: "ainda tá com essa patifaria de créditos"): ela é cobrada dos Créditos do Laboratório
 * (lab_carteira, o saldo do topo do Laboratório). Limite desligado: não trava (só registra).
 */
async function saldoDoEstudioLivre(referencia?: { tipo?: string | null; id?: string | null } | null): Promise<number | null> {
  if (!referencia || referencia.tipo !== "estudio_trabalho" || !referencia.id) return null;
  const db = clienteServico();
  const { data: livre } = await db.from("estudio_livre_trabalhos").select("trabalho_id").eq("trabalho_id", referencia.id).maybeSingle();
  if (!livre) return null;
  const { data, error } = await db.from("lab_carteira").select("saldo_usd, ativa").eq("id", true).maybeSingle();
  if (error) throw new IaMotorErro("entrada_invalida", `Créditos do Laboratório indisponíveis: ${error.message}`);
  const carteira = data as { saldo_usd?: unknown; ativa?: boolean } | null;
  if (!carteira || carteira.ativa !== true) return Number.POSITIVE_INFINITY;
  return num(carteira.saldo_usd);
}

/** Saldo precisa cobrir a estimativa antes de qualquer chamada paga. */
export async function garantirSaldo(clientId: string, estimativaUsd: number, referencia?: { tipo?: string | null; id?: string | null } | null): Promise<number> {
  const doLivre = await saldoDoEstudioLivre(referencia);
  const saldo = doLivre ?? await lerSaldo(clientId);
  if (saldo < estimativaUsd) {
    const falta = arred(estimativaUsd - saldo);
    throw new IaMotorErro("saldo_insuficiente", doLivre !== null
      ? `Os Créditos do Laboratório não cobrem esta arte: faltam US$ ${falta.toFixed(4)}. Carregue créditos no Laboratório.`
      : `Saldo insuficiente na carteira de IA do cliente: faltam US$ ${falta.toFixed(4)}.`, {
      saldo_usd: arred(saldo),
      estimativa_usd: arred(estimativaUsd),
      falta_usd: falta,
      ...(doLivre !== null ? { carteira: "laboratorio" } : {}),
    });
  }
  return saldo;
}

type RegistroUso = {
  clientId: string;
  tarefa: Tarefa;
  agente: Agente;
  modelo: ModeloIa;
  tokensEntrada: number;
  tokensSaida: number;
  tokensCache: number;
  imagens: number;
  qualidade: Qualidade | null;
  custoUsd: number;
  custoFonte: "provedor" | "tabela";
  referencia?: ReferenciaUso;
  criadoPor?: string | null;
  chave: ChaveResolvida;
  /** Frente SPP: o método da casa que foi junto (gravado depois, sem esperar). */
  metodo?: MetodoInjetado | null;
};

/**
 * Frente SPP (30/09): grava no uso quais métodos da casa foram, a fonte da
 * escolha, o agente e a versão (RPC so backend). Nao espera: o uso ja foi
 * registrado e cobrado; erro vai para o log com ids.
 */
function marcarMetodoDoUso(usoId: string, m: MetodoInjetado) {
  if (!usoId) return;
  const p = Promise.resolve()
    .then(() => clienteServico().rpc("ia_uso_marcar_metodo", {
      _uso_id: usoId,
      _metodos: m.ids,
      _fonte: m.fonte,
      _prova: null,
      _agente: m.agente ?? null,
      _versao: m.versao,
    }))
    .then((r) => {
      if (r.error) console.error("ia-motor: metodo nao gravado no uso", { uso_id: usoId, erro: r.error.message });
    })
    .catch((err) => {
      console.error("ia-motor: metodo nao gravado no uso", { uso_id: usoId, erro: err instanceof Error ? err.message : "desconhecido" });
    });
  const er = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
  if (er && typeof er.waitUntil === "function") er.waitUntil(p);
}

/** Grava o uso e debita a carteira pela RPC (so backend). Tenta duas vezes. */
export async function registrarUso(r: RegistroUso): Promise<{ usoId: string; saldoUsd: number }> {
  const params = {
    _client_id: r.clientId,
    _tarefa: r.tarefa,
    _agente: r.agente,
    _modelo_id: r.modelo.id,
    _provedor: r.modelo.provedor,
    _tokens_entrada: Math.round(r.tokensEntrada),
    _tokens_saida: Math.round(r.tokensSaida),
    _tokens_cache: Math.round(r.tokensCache),
    _imagens: r.imagens,
    _qualidade: r.qualidade,
    _custo_usd: arred(r.custoUsd),
    _custo_fonte: r.custoFonte,
    _referencia_tipo: r.referencia?.tipo ?? null,
    _referencia_id: r.referencia?.id ?? null,
    _criado_por: r.criadoPor ?? null,
    _chave_origem: r.chave.origem,
    _chave_id: r.chave.chaveId,
  };
  let ultimoErro = "";
  for (let tentativa = 0; tentativa < 2; tentativa++) {
    const { data, error } = await clienteServico().rpc("ia_registrar_uso", params);
    if (!error) {
      const linha = (Array.isArray(data) ? data[0] : data) as { uso_id?: string; saldo_usd?: unknown } | null;
      const usoId = String(linha?.uso_id ?? "");
      if (r.metodo) marcarMetodoDoUso(usoId, r.metodo);
      return { usoId, saldoUsd: arred(num(linha?.saldo_usd)) };
    }
    ultimoErro = error.message;
  }
  // So ids e o codigo do banco; nada de prompt.
  console.error("ia-motor: ia_registrar_uso falhou", { modelo_id: r.modelo.id, client_id: r.clientId, erro: ultimoErro });
  throw new IaMotorErro("uso_nao_registrado", "A chamada foi feita, mas o uso nao foi registrado na carteira.", {
    custo_usd: arred(r.custoUsd),
  });
}

// ----------------------------------------------------------------------- jev

/** Jev 1.13: US$ 0,042 por milhao de tokens de entrada; saida gratis (docs.typesafe.ai/models). */
export const JEV_MODELO_ID = "typesafe:jev-latest";
export const JEV_PRECO_ENTRADA_1M = 0.042;

export function custoJev(tokensEntrada: number): number {
  return Math.max(0, Number(tokensEntrada) || 0) * JEV_PRECO_ENTRADA_1M / 1e6;
}

/**
 * Registra na carteira do cliente o que o Jev gastou numa resposta. A chave
 * do Jev e sempre a da agencia. Nao derruba quem chamou: o julgamento ja foi
 * feito e o valor e de fracao de centavo; se o registro falhar, fica no log.
 */
export async function cobrarJev(
  resultado: { usage: { input_tokens?: number; output_tokens?: number } | null; modelo?: string },
  c: { clientId: string; tarefa: Tarefa; referencia?: ReferenciaUso; criadoPor?: string | null },
): Promise<{ usoId: string; custoUsd: number } | null> {
  const entrada = Math.round(Number(resultado.usage?.input_tokens) || 0);
  const saida = Math.round(Number(resultado.usage?.output_tokens) || 0);
  const custo = arred(custoJev(entrada));
  const params = {
    _client_id: c.clientId,
    _tarefa: c.tarefa,
    _agente: "jev",
    _modelo_id: JEV_MODELO_ID,
    _provedor: "typesafe",
    _tokens_entrada: entrada,
    _tokens_saida: saida,
    _tokens_cache: 0,
    _imagens: 0,
    _qualidade: null,
    _custo_usd: custo,
    _custo_fonte: "tabela",
    _referencia_tipo: c.referencia?.tipo ?? null,
    _referencia_id: c.referencia?.id ?? null,
    _criado_por: c.criadoPor ?? null,
    _chave_origem: "agencia",
    _chave_id: null,
  };
  try {
    const { data, error } = await clienteServico().rpc("ia_registrar_uso", params);
    if (error) throw new Error(error.message);
    const linha = (Array.isArray(data) ? data[0] : data) as { uso_id?: string } | null;
    return { usoId: String(linha?.uso_id ?? ""), custoUsd: custo };
  } catch (err) {
    console.error("ia-motor: uso do jev nao registrado", {
      client_id: c.clientId,
      erro: err instanceof Error ? err.message : "desconhecido",
    });
    return null;
  }
}

// --------------------------------------------------------------------- texto

/** O sistema que vai ao provedor: o do agente e, no fim, o método da casa (frente SPP). */
function sistemaCompleto(e: EntradaTexto): string {
  return juntarMetodoAoSistema(e.sistema, e.metodo);
}

/** Entrada do corpo: sistema com o método (SPP), teto de saída e esquema na forma do provedor (ESQ). */
function entradaDoProvedor(m: ModeloIa, e: EntradaTexto): EntradaDoCorpo {
  return {
    ...e,
    sistema: sistemaCompleto(e),
    maxTokensSaida: tetoDeSaidaNoProvedor(m, e.maxTokensSaida, e.raciocinio),
    // OpenAI direta: o esquema original.
    esquemaJson: !e.esquemaJson ? undefined : m.provedor === "openai" ? e.esquemaJson : esquemaDoProvedor(m, e.esquemaJson),
  };
}

type RespostaProvedorTexto = {
  texto: string;
  entrada: number;
  saida: number;
  cache: number;
  cacheEscrita: number;
  cacheEscrita1h: number;
  buscasWeb: number;
  custoProvedor: number | null;
  fontes: FonteDaWeb[];
};

async function textoOpenAi(m: ModeloIa, chave: string, e: EntradaTexto): Promise<RespostaProvedorTexto> {
  const corpo = corpoOpenAi(m.modelo_api, entradaDoProvedor(m, e));
  const res = await buscar("openai", "https://api.openai.com/v1/responses", {
    method: "POST",
    headers: { "Authorization": `Bearer ${chave}`, "Content-Type": "application/json" },
    body: JSON.stringify(corpo),
  }, e.timeoutMs ?? TIMEOUT_TEXTO_MS);
  const data = await res.json() as {
    output_text?: string;
    output?: Array<{ type?: string; content?: Array<{ type?: string; text?: string; refusal?: string }> }>;
    usage?: { input_tokens?: number; output_tokens?: number; input_tokens_details?: { cached_tokens?: number } };
  };
  let texto = "";
  let recusa = "";
  let buscas = 0;
  for (const item of data.output ?? []) {
    if (item.type === "web_search_call") buscas += 1;
    if (item.type !== "message") continue;
    for (const c of item.content ?? []) {
      if (c.type === "output_text" && c.text) texto += c.text;
      if (c.type === "refusal" && c.refusal) recusa = c.refusal;
    }
  }
  if (!texto && typeof data.output_text === "string") texto = data.output_text;
  if (!texto && recusa) throw new IaMotorErro("provedor_recusou", "O modelo recusou o pedido.", { provedor: "openai" });
  return {
    texto,
    entrada: num(data.usage?.input_tokens),
    saida: num(data.usage?.output_tokens),
    cache: num(data.usage?.input_tokens_details?.cached_tokens),
    cacheEscrita: 0,
    cacheEscrita1h: 0,
    buscasWeb: buscas,
    custoProvedor: null,
    fontes: e.pesquisaWeb ? fontesDaOpenAi(data as Parameters<typeof fontesDaOpenAi>[0]) : [],
  };
}

type RespostaAnthropic = {
  stop_reason?: string;
  content?: Array<{ type?: string; text?: string; citations?: Array<{ url?: string; title?: string; cited_text?: string }>; content?: unknown }>;
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
    cache_read_input_tokens?: number;
    cache_creation_input_tokens?: number;
    cache_creation?: { ephemeral_5m_input_tokens?: number; ephemeral_1h_input_tokens?: number };
    server_tool_use?: { web_search_requests?: number };
  };
};

/** Rodadas extras com pause_turn da busca web. */
const MAX_CONTINUACOES_ANTHROPIC = 2;

function cabecalhosAnthropic(chave: string, betas: string): Record<string, string> {
  const h: Record<string, string> = { "x-api-key": chave, "anthropic-version": "2023-06-01", "Content-Type": "application/json" };
  if (betas) h["anthropic-beta"] = betas;
  return h;
}

async function textoAnthropic(m: ModeloIa, chave: string, e: EntradaTexto): Promise<RespostaProvedorTexto> {
  const corpo = corpoAnthropic(m.modelo_api, entradaDoProvedor(m, e));
  const blocos: NonNullable<RespostaAnthropic["content"]> = [];
  const soma = { entrada: 0, saida: 0, cache: 0, escrita: 0, escrita1h: 0, buscas: 0 };
  for (let rodada = 0; rodada <= MAX_CONTINUACOES_ANTHROPIC; rodada++) {
    const res = await buscar("anthropic", "https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: cabecalhosAnthropic(chave, betasDoCorpoAnthropic(corpo)),
      body: JSON.stringify(corpo),
    }, e.timeoutMs ?? TIMEOUT_TEXTO_MS);
    const data = await res.json() as RespostaAnthropic;
    if (data.stop_reason === "refusal") throw new IaMotorErro("provedor_recusou", "O modelo recusou o pedido.", { provedor: "anthropic" });
    const u = data.usage ?? {};
    // input_tokens da Anthropic nao inclui o cache: a entrada total soma leitura e escrita.
    const escrita = num(u.cache_creation_input_tokens);
    const escrita1h = Math.min(num(u.cache_creation?.ephemeral_1h_input_tokens), escrita);
    const leitura = num(u.cache_read_input_tokens);
    soma.entrada += num(u.input_tokens) + escrita + leitura;
    soma.saida += num(u.output_tokens);
    soma.cache += leitura;
    soma.escrita += escrita - escrita1h;
    soma.escrita1h += escrita1h;
    soma.buscas += num(u.server_tool_use?.web_search_requests);
    for (const b of data.content ?? []) blocos.push(b);
    if (data.stop_reason !== "pause_turn") break;
    corpo.messages = (corpo.messages as unknown[]).concat([{ role: "assistant", content: data.content ?? [] }]);
  }
  const texto = blocos.filter((b) => b.type === "text" && b.text).map((b) => b.text).join("");
  return {
    texto,
    entrada: soma.entrada,
    saida: soma.saida,
    cache: soma.cache,
    cacheEscrita: soma.escrita,
    cacheEscrita1h: soma.escrita1h,
    buscasWeb: soma.buscas,
    custoProvedor: null,
    fontes: e.pesquisaWeb ? fontesDaAnthropic(blocos) : [],
  };
}

function cabecalhosOpenRouter(chave: string) {
  return {
    "Authorization": `Bearer ${chave}`,
    "Content-Type": "application/json",
    "HTTP-Referer": "https://aceleriq.online",
    "X-Title": "Aceleriq",
  };
}

type UsoOpenRouter = {
  prompt_tokens?: number;
  completion_tokens?: number;
  cost?: number;
  prompt_tokens_details?: { cached_tokens?: number; cache_write_tokens?: number };
  server_tool_use?: { web_search_requests?: number };
};

async function textoOpenRouter(m: ModeloIa, chave: string, e: EntradaTexto): Promise<RespostaProvedorTexto> {
  const corpo = corpoOpenRouter(m.modelo_api, entradaDoProvedor(m, e));
  const enviar = (c: Record<string, unknown>) => buscar("openrouter", "https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: cabecalhosOpenRouter(chave),
    body: JSON.stringify(c),
  }, e.timeoutMs ?? TIMEOUT_TEXTO_MS);
  let res: Response;
  try {
    res = await enviar(corpo);
  } catch (err) {
    // IDR (30/09, estratégia da Mesa Identidade parada em 30/09 15:53): alguns provedores do OpenRouter
    // recusam o esquema estrito grande ("The compiled grammar is too large"). Uma nova tentativa em modo
    // JSON, com o esquema escrito no sistema; a resposta passa pela mesma leitura e normalização de quem chamou.
    const entrada = entradaDoProvedor(m, e);
    if (!entrada.esquemaJson || !ehEsquemaGrandeDemais(err)) throw err;
    const { nome, schema } = nomeEsquema(entrada.esquemaJson);
    const sistema = `${entrada.sistema}\n\nResponda só com um objeto JSON válido que siga este esquema (${nome}):\n${JSON.stringify(schema)}`;
    const emJson = corpoOpenRouter(m.modelo_api, { ...entrada, sistema, esquemaJson: undefined });
    emJson.response_format = { type: "json_object" };
    console.warn("[ia-motor] esquema estrito recusado pelo provedor; nova tentativa em modo JSON", { modelo: m.id, esquema: nome });
    res = await enviar(emJson);
  }
  const data = await res.json() as { choices?: Array<{ message?: { content?: string | null } }>; usage?: UsoOpenRouter };
  const u = data.usage ?? {};
  return {
    texto: String(data.choices?.[0]?.message?.content ?? ""),
    entrada: num(u.prompt_tokens),
    saida: num(u.completion_tokens),
    cache: num(u.prompt_tokens_details?.cached_tokens),
    cacheEscrita: num(u.prompt_tokens_details?.cache_write_tokens),
    cacheEscrita1h: 0,
    buscasWeb: num(u.server_tool_use?.web_search_requests),
    custoProvedor: typeof u.cost === "number" && Number.isFinite(u.cost) ? u.cost : null,
    fontes: e.pesquisaWeb ? fontesDoOpenRouter(data as Parameters<typeof fontesDoOpenRouter>[0]) : [],
  };
}

/** O provedor recusou o esquema estrito por tamanho ou complexidade (não é erro do pedido nem de crédito). */
export function ehEsquemaGrandeDemais(err: unknown): boolean {
  if (!(err instanceof IaMotorErro)) return false;
  const status = Number((err.detalhes as Record<string, unknown> | undefined)?.status_provedor);
  return status === 400 && /grammar is too large|too many (strict )?tools|schema is too (large|complex)|simplify your (tool )?schemas?/i.test(err.message);
}

function validarRaciocinio(m: ModeloIa, raciocinio?: string) {
  if (!raciocinio) return;
  const aceitos = m.raciocinio ?? [];
  if (!aceitos.includes(raciocinio)) {
    throw new IaMotorErro("raciocinio_nao_aceito", `O modelo ${m.id} nao aceita raciocinio "${raciocinio}".`, { aceitos });
  }
}

function estimarEntradaTexto(e: EntradaTexto): number {
  const caracteres = sistemaCompleto(e).length + e.mensagens.reduce((s, msg) => s + msg.conteudo.length, 0);
  const imagens = e.mensagens.reduce((s, msg) => s + (msg.imagens?.length ?? 0), 0);
  return Math.ceil(caracteres / CARACTERES_POR_TOKEN) + imagens * TOKENS_POR_IMAGEM_ENTRADA + (e.pesquisaWeb ? TOKENS_BUSCA_WEB_ESTIMADOS : 0);
}

/**
 * Chamada de texto com carteira. Ordem fixa: modelo, chave, estimativa,
 * saldo, provedor, custo, registro.
 */
export async function chamarTexto(e: EntradaTexto): Promise<SaidaTexto> {
  if (!e.clientId || !e.modeloId || !Array.isArray(e.mensagens) || e.mensagens.length === 0) {
    throw new IaMotorErro("entrada_invalida", "clientId, modeloId e mensagens sao obrigatorios.");
  }
  // Teto de bytes das imagens (413 do provedor acima de 30 MB): as mais antigas
  // saem primeiro e o modelo fica sabendo, para não responder como se tivesse visto.
  const noTeto = mensagensNoTetoDeBytes(e.mensagens);
  if (noTeto.cortadas) {
    console.warn("[ia-motor] imagens acima do teto do pedido", { cortadas: noTeto.cortadas, agente: e.agente, tarefa: e.tarefa });
    const ultima = noTeto.mensagens.length - 1;
    const mensagens = noTeto.mensagens.slice();
    mensagens[ultima] = { ...mensagens[ultima], conteudo: `${mensagens[ultima].conteudo}\n\n(Aviso do sistema: ${noTeto.aviso})` };
    e = { ...e, mensagens };
  }
  const pedido = await carregarModelo(e.modeloId, "texto");
  validarRaciocinio(pedido, e.raciocinio);
  const rota = await resolverRota(e.clientId, pedido);
  if (rota.m.id !== pedido.id) validarRaciocinio(rota.m, e.raciocinio);

  const estimativaPara = (mod: ModeloIa) => estimarComModelo(mod, {
    tokensEntrada: estimarEntradaTexto(e),
    tokensSaida: e.maxTokensSaida ?? SAIDA_ESTIMADA[e.raciocinio ?? ""] ?? 4_000,
    buscasWeb: e.pesquisaWeb ? BUSCAS_ESTIMADAS : 0,
  });
  const estimativa = estimativaPara(rota.m);
  garantirCota(rota.chave, estimativa);
  await garantirSaldo(e.clientId, estimativa, e.referencia);

  // Provedor; com 402 ou 401 do OpenRouter, reserva no equivalente direto; com a conta
  // direta sem crédito ou chave recusada, o mesmo modelo pelo OpenRouter.
  const { r, m, chave, reserva } = await comReservaOpenRouter(e.clientId, rota, estimativaPara, (mod, segredo) => {
    if (mod.id !== pedido.id) validarRaciocinio(mod, e.raciocinio);
    return mod.provedor === "openai"
      ? textoOpenAi(mod, segredo, e)
      : mod.provedor === "anthropic"
      ? textoAnthropic(mod, segredo, e)
      : textoOpenRouter(mod, segredo, e);
  });

  const custoFonte: "provedor" | "tabela" = r.custoProvedor != null ? "provedor" : "tabela";
  const custoUsd = r.custoProvedor != null
    ? arred(r.custoProvedor)
    : custoPelaTabela(m, { entrada: r.entrada, saida: r.saida, cache: r.cache, cacheEscrita: r.cacheEscrita, cacheEscrita1h: r.cacheEscrita1h, buscasWeb: r.buscasWeb });

  // Registra antes de validar o conteudo: a chamada ja custou.
  const { usoId, saldoUsd } = await registrarUso({
    clientId: e.clientId,
    tarefa: e.tarefa,
    agente: e.agente,
    modelo: m,
    tokensEntrada: r.entrada,
    tokensSaida: r.saida,
    tokensCache: r.cache,
    imagens: 0,
    qualidade: null,
    custoUsd,
    custoFonte,
    referencia: e.referencia,
    criadoPor: e.criadoPor,
    chave,
    metodo: e.metodo,
  });

  if (!r.texto.trim()) throw new IaMotorErro("resposta_vazia", "O modelo nao devolveu texto.", { uso_id: usoId });
  const saida: SaidaTexto = { texto: r.texto, usoId, custoUsd, saldoUsd, modeloId: m.id };
  if (reserva) saida.reservaUsada = reserva;
  if (r.fontes.length) saida.fontes = r.fontes;
  // Resposta de modelo da Anthropic volta à forma do esquema original (vazio da conversão vira null de novo).
  if (e.esquemaJson) saida.json = respostaNoFormatoOriginal(m, e.esquemaJson, lerJson(r.texto));
  return saida;
}

// -------------------------------------------------------------------- imagem

type RespostaProvedorImagem = {
  bytes: Uint8Array;
  mime: string;
  tamanho: string;
  entrada: number;
  entradaImagem: number;
  saida: number;
  custoProvedor: number | null;
  /** Só nos caminhos que sabem (API de imagens e chat do OpenRouter). */
  resolucao?: Resolucao | null;
  referenciasEnviadas?: number;
  avisos?: string[];
  extras?: Array<{ bytes: Uint8Array; mime: string }>;
  /** Texto que o modelo escreveu junto das imagens (chat do OpenRouter). */
  texto?: string;
};

/** A arte sai direto no formato do feed; 2:3 fica de reserva. */
export const TAMANHO_4X5 = "1088x1360";
export const TAMANHO_2X3 = "1024x1536";

export function recusouTamanho(err: unknown): boolean {
  return err instanceof IaMotorErro && err.codigo === "provedor_erro" &&
    Number(err.detalhes?.status_provedor) === 400 && /size|dimension|resolution|aspect|pixel/i.test(err.message);
}

async function imagemOpenAi(m: ModeloIa, chave: string, e: EntradaImagem): Promise<RespostaProvedorImagem> {
  const pedido = e.tamanho || TAMANHO_2X3;
  try {
    return await imagemOpenAiNoTamanho(m, chave, e, pedido, e.prompt);
  } catch (err) {
    // Provedor que ainda não aceita 4:5: a mesma chamada em 2:3, com o prompt do recorte central.
    if (!e.tamanhoFixo && pedido !== TAMANHO_2X3 && recusouTamanho(err)) {
      return await imagemOpenAiNoTamanho(m, chave, e, TAMANHO_2X3, e.promptSe2x3 || e.prompt);
    }
    throw err;
  }
}

async function imagemOpenAiNoTamanho(m: ModeloIa, chave: string, e: EntradaImagem, tamanho: string, prompt: string): Promise<RespostaProvedorImagem> {
  const qualidade = QUALIDADE_OPENAI[e.qualidade] ?? "medium";
  const usarEdicao = !!e.editar || e.referencias.length > 0;
  // Fundo transparente (Mesa Foto): parâmetro background do GPT Image.
  const fundo: Record<string, string> = e.fundo === "transparente" ? { background: "transparent" } : {};
  let res: Response;
  if (!usarEdicao) {
    res = await buscar("openai", "https://api.openai.com/v1/images/generations", {
      method: "POST",
      headers: { "Authorization": `Bearer ${chave}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: m.modelo_api, prompt, n: 1, size: tamanho, quality: qualidade, output_format: "png", ...fundo }),
    }, TIMEOUT_IMAGEM_MS);
  } else {
    // Edicao: a imagem a editar vai primeiro; depois as referencias, na ordem.
    const form = new FormData();
    form.append("model", m.modelo_api);
    form.append("prompt", prompt);
    form.append("n", "1");
    form.append("size", tamanho);
    form.append("quality", qualidade);
    form.append("output_format", "png");
    if (e.fundo === "transparente") form.append("background", "transparent");
    if (e.editar) form.append("image[]", paraBlob(e.editar.bytes, "image/png"), "atual.png");
    e.referencias.forEach((ref, i) => {
      form.append("image[]", paraBlob(ref.bytes, ref.mime), ref.nome || `referencia_${i + 1}.png`);
    });
    if (e.editar?.mascara) form.append("mask", paraBlob(e.editar.mascara, "image/png"), "mascara.png");
    res = await buscar("openai", "https://api.openai.com/v1/images/edits", {
      method: "POST",
      headers: { "Authorization": `Bearer ${chave}` },
      body: form,
    }, TIMEOUT_IMAGEM_MS);
  }
  const data = await res.json() as {
    data?: Array<{ b64_json?: string }>;
    usage?: { input_tokens?: number; output_tokens?: number; input_tokens_details?: { image_tokens?: number; text_tokens?: number } };
  };
  const b64 = data.data?.[0]?.b64_json;
  if (!b64) throw new IaMotorErro("resposta_vazia", "O gerador nao devolveu imagem.", { provedor: "openai" });
  return {
    bytes: deBase64(b64),
    mime: "image/png",
    tamanho,
    entrada: num(data.usage?.input_tokens),
    entradaImagem: num(data.usage?.input_tokens_details?.image_tokens),
    saida: num(data.usage?.output_tokens),
    custoProvedor: null,
  };
}

/** Proporções que os geradores do OpenRouter aceitam (Gemini e GPT pelo OpenRouter). */
const PROPORCOES_ACEITAS = ["1:1", "2:3", "3:2", "3:4", "4:3", "4:5", "5:4", "9:16", "16:9", "21:9"];

/** Proporção do tamanho pedido, arredondada para a aceita mais próxima (o código recorta depois). */
export function proporcao(tamanho: string): string {
  const [l, a] = tamanho.split("x").map((v) => Number(v));
  if (!l || !a) return "2:3";
  const alvo = l / a;
  let melhor = PROPORCOES_ACEITAS[0];
  let dif = Infinity;
  for (const p of PROPORCOES_ACEITAS) {
    const [x, y] = p.split(":").map(Number);
    const d = Math.abs(Math.log((x / y) / alvo));
    if (d < dif) { dif = d; melhor = p; }
  }
  return melhor;
}

/**
 * API dedicada de imagens do OpenRouter (POST /api/v1/images), não o chat.
 * Vai por ela o GPT Image (tamanho em pixels, qualidade e fundo) e todo modelo
 * só de imagem (Seedream, FLUX.2, MAI, Riverflow, Qwen, Grok, Krea), com os
 * parâmetros que as capacidades dizem que o modelo aceita: proporção,
 * resolução, qualidade, semente, fundo e formato. Imagens de entrada (a
 * editada primeiro, depois as referências, em ordem) em input_references como
 * data URL, cortadas no limite do modelo. Não aceita máscara: quem precisa de
 * área travada já devolve o original fora da área no código.
 * Resposta: data[0].b64_json (ou url) e usage.cost.
 */
export const usaApiDeImagensDoOpenRouter = (m: ModeloIa) =>
  (m.provedor === "openrouter" && /^openai\/gpt-image/.test(m.modelo_api)) ||
  (m.provedor === "openrouter" && capacidadesDoModelo(m).api === "imagens");

async function imagemOpenRouterImages(m: ModeloIa, chave: string, e: EntradaImagem): Promise<RespostaProvedorImagem> {
  const caps = capacidadesDoModelo(m);
  const gpt = /^openai\/gpt-image/.test(m.modelo_api);
  const noLimite = referenciasNoLimite(e.editar ? { bytes: e.editar.bytes, mime: "image/png" } : null, e.referencias, caps.refs_max ?? 16);
  const noTeto = imagensNoTetoDeBytes(noLimite.imagens);
  const imagens = noTeto.imagens;
  const avisos: string[] = [noLimite.aviso, noTeto.aviso].filter((a): a is string => !!a);
  const tamanho = e.tamanho || TAMANHO_2X3;
  const corpo: Record<string, unknown> = { model: m.modelo_api, prompt: e.prompt, n: 1 };
  let resolucao: Resolucao | null = null;
  if (gpt) {
    // GPT Image: como sempre foi (tamanho em pixels e qualidade da OpenAI).
    corpo.size = tamanho;
    corpo.quality = QUALIDADE_OPENAI[e.qualidade] ?? "medium";
    corpo.output_format = e.formatoSaida ?? "png";
  } else {
    corpo.aspect_ratio = proporcaoEntre(tamanho, caps.proporcoes);
    const r = resolucaoParaModelo(caps, e.resolucao ?? null);
    resolucao = r.resolucao;
    if (r.resolucao) corpo.resolution = r.resolucao;
    if (r.aviso) avisos.push(r.aviso);
    const q = qualidadeParaModelo(caps, e.qualidade);
    if (q) corpo.quality = q;
    if (caps.seed && typeof e.seed === "number" && Number.isFinite(e.seed)) corpo.seed = Math.floor(e.seed);
    if ((caps.formatos_saida ?? []).includes("png")) corpo.output_format = "png";
  }
  if (imagens.length) corpo.input_references = imagens.map((img) => ({ type: "image_url", image_url: { url: dataUrl(img) } }));
  if (e.fundo === "transparente") corpo.background = "transparent";
  const res = await buscar("openrouter", "https://openrouter.ai/api/v1/images", {
    method: "POST",
    headers: cabecalhosOpenRouter(chave),
    body: JSON.stringify(corpo),
  }, TIMEOUT_IMAGEM_MS);
  const data = await res.json() as {
    data?: Array<{ b64_json?: string; media_type?: string; url?: string }>;
    usage?: UsoOpenRouter;
  };
  const item = data.data?.[0];
  let bytes: Uint8Array | null = item?.b64_json ? deBase64(item.b64_json) : null;
  let mime = item?.media_type || "";
  if (!bytes && item?.url) {
    const embutida = item.url.match(/^data:([^;]+);base64,(.+)$/);
    if (embutida) {
      bytes = deBase64(embutida[2]);
      mime = mime || embutida[1];
    } else {
      // Pelo mesmo ponto de saída do motor (tempo limite e erro padronizado).
      const baixada = await buscar("openrouter", item.url, { method: "GET" }, 60_000);
      mime = mime || baixada.headers.get("content-type")?.split(";")[0] || "";
      bytes = new Uint8Array(await baixada.arrayBuffer());
    }
  }
  if (!bytes || !bytes.length) throw new IaMotorErro("resposta_vazia", "O gerador nao devolveu imagem.", { provedor: "openrouter" });
  const u = data.usage ?? {};
  return {
    bytes,
    mime: mime || mimePelosBytes(bytes),
    tamanho,
    entrada: num(u.prompt_tokens),
    entradaImagem: 0,
    saida: num(u.completion_tokens),
    custoProvedor: typeof u.cost === "number" && Number.isFinite(u.cost) ? u.cost : null,
    resolucao,
    referenciasEnviadas: imagens.length,
    avisos,
  };
}

/** Tipo da imagem pelos primeiros bytes (PNG, JPEG, WebP, GIF); PNG quando não dá para saber. */
function mimePelosBytes(b: Uint8Array): string {
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return "image/gif";
  if (b[0] === 0xff && b[1] === 0xd8) return "image/jpeg";
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45) return "image/webp";
  return "image/png";
}

/**
 * Modelos que devolvem fundo transparente de verdade: GPT Image direto na
 * OpenAI e pela API de imagens do OpenRouter, e os modelos só de imagem cujas
 * capacidades dizem que aceitam (Riverflow). O chat do OpenRouter (Gemini e
 * outros) não tem esse parâmetro.
 */
export function aceitaFundoTransparente(m: Pick<ModeloIa, "provedor" | "modelo_api"> & Pick<Partial<ModeloIa>, "capacidades" | "modalidades">): boolean {
  if (m.provedor === "openai") return /^gpt-image/.test(m.modelo_api);
  if (m.provedor === "openrouter" && /^openai\/gpt-image/.test(m.modelo_api)) return true;
  if (m.provedor !== "openrouter") return false;
  const caps = capacidadesDoModelo(m);
  return caps.api === "imagens" && caps.fundo_transparente === true;
}

function erroFundoTransparente(m: ModeloIa): IaMotorErro {
  return new IaMotorErro("entrada_invalida", `O modelo ${m.id} não gera fundo transparente.`, {
    motivo: "fundo_transparente_nao_suportado",
    modelo_id: m.id,
  });
}

async function imagemOpenRouter(m: ModeloIa, chave: string, e: EntradaImagem): Promise<RespostaProvedorImagem> {
  if (usaApiDeImagensDoOpenRouter(m)) return await imagemOpenRouterImages(m, chave, e);
  if (e.fundo === "transparente") throw erroFundoTransparente(m);
  // Chat do OpenRouter (Gemini): corpo igual ao de antes; resolução (image_size) só quando pedida e aceita.
  const caps = capacidadesDoModelo(m);
  const noLimite = referenciasNoLimite(e.editar ? { bytes: e.editar.bytes, mime: "image/png" } : null, e.referencias, caps.refs_max ?? 14);
  const noTeto = imagensNoTetoDeBytes(noLimite.imagens);
  const imagens = noTeto.imagens;
  const avisos: string[] = [noLimite.aviso, noTeto.aviso].filter((a): a is string => !!a);
  const r = resolucaoParaModelo(caps, e.resolucao ?? null);
  if (r.aviso) avisos.push(r.aviso);
  const imageConfig: Record<string, unknown> = { aspect_ratio: proporcao(e.tamanho || TAMANHO_2X3) };
  if (r.resolucao) imageConfig.image_size = r.resolucao;
  const corpo = {
    model: m.modelo_api,
    messages: [{
      role: "user",
      content: [
        { type: "text", text: e.prompt },
        ...imagens.map((img) => ({ type: "image_url", image_url: { url: dataUrl(img) } })),
      ],
    }],
    modalities: ["image", "text"],
    image_config: imageConfig,
  };
  const res = await buscar("openrouter", "https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: cabecalhosOpenRouter(chave),
    body: JSON.stringify(corpo),
  }, TIMEOUT_IMAGEM_MS);
  const data = await res.json() as {
    choices?: Array<{ message?: { content?: unknown; images?: Array<{ image_url?: { url?: string } }> } }>;
    usage?: UsoOpenRouter;
  };
  const conteudo = data.choices?.[0]?.message?.content;
  const textoDoModelo = typeof conteudo === "string" ? conteudo : Array.isArray(conteudo) ? conteudo.map((p) => (p && typeof p === "object" && typeof (p as { text?: unknown }).text === "string" ? (p as { text: string }).text : "")).join(" ") : "";
  const todas = (data.choices?.[0]?.message?.images ?? [])
    .map((i) => (i.image_url?.url ?? "").match(/^data:([^;]+);base64,(.+)$/))
    .filter((a): a is RegExpMatchArray => !!a);
  const achado = todas[0];
  if (!achado) throw new IaMotorErro("resposta_vazia", "O gerador nao devolveu imagem.", { provedor: "openrouter" });
  const u = data.usage ?? {};
  return {
    ...(todas.length > 1 ? { extras: todas.slice(1).map((a) => ({ bytes: deBase64(a[2]), mime: a[1] })) } : {}),
    ...(textoDoModelo.trim() ? { texto: textoDoModelo.slice(0, 4000) } : {}),
    bytes: deBase64(achado[2]),
    mime: achado[1],
    tamanho: e.tamanho || TAMANHO_2X3,
    entrada: num(u.prompt_tokens),
    entradaImagem: 0,
    saida: num(u.completion_tokens),
    custoProvedor: typeof u.cost === "number" && Number.isFinite(u.cost) ? u.cost : null,
    resolucao: r.resolucao,
    referenciasEnviadas: imagens.length,
    avisos,
  };
}

/**
 * Uma imagem por chamada (uma lamina), com carteira. Mesma ordem do texto.
 */
export async function chamarImagem(e: EntradaImagem): Promise<SaidaImagem> {
  if (!e.clientId || !e.modeloId || !e.prompt?.trim()) {
    throw new IaMotorErro("entrada_invalida", "clientId, modeloId e prompt sao obrigatorios.");
  }
  const pedido = await carregarModelo(e.modeloId, "imagem");
  if (pedido.provedor === "anthropic") {
    throw new IaMotorErro("provedor_sem_imagem", "A Anthropic nao gera imagem.", { modelo_id: pedido.id });
  }
  const rota = await resolverRota(e.clientId, pedido);
  // Fundo transparente é pedido explícito: recusa antes de cobrar quando o modelo não faz.
  if (e.fundo === "transparente" && !aceitaFundoTransparente(rota.m)) throw erroFundoTransparente(rota.m);

  const qtdImagensEntrada = e.referencias.length + (e.editar ? 1 : 0);
  const estimativaPara = (mod: ModeloIa) => {
    const limite = capacidadesDoModelo(mod).refs_max ?? qtdImagensEntrada;
    const enviadas = Math.min(qtdImagensEntrada, Math.max(0, limite));
    return estimarComModelo(mod, {
      imagens: 1,
      qualidade: e.qualidade,
      tokensEntrada: Math.ceil(e.prompt.length / CARACTERES_POR_TOKEN) + enviadas * TOKENS_POR_IMAGEM_ENTRADA,
      resolucao: e.resolucao ? resolucaoParaModelo(capacidadesDoModelo(mod), e.resolucao).resolucao : null,
      imagensEntrada: enviadas,
      tamanho: e.tamanho,
    });
  };
  const estimativa = estimativaPara(rota.m);
  garantirCota(rota.chave, estimativa);
  await garantirSaldo(e.clientId, estimativa, e.referencia);

  // Provedor; com 402 ou 401 do OpenRouter, reserva no equivalente direto; com a conta
  // direta sem crédito ou chave recusada, o gerador equivalente no OpenRouter.
  const { r, m, chave, reserva } = await comReservaOpenRouter(e.clientId, rota, estimativaPara, (mod, segredo) =>
    mod.provedor === "openai" ? imagemOpenAi(mod, segredo, e) : imagemOpenRouter(mod, segredo, e), !!e.mesmoModelo
  );

  const custoFonte: "provedor" | "tabela" = r.custoProvedor != null ? "provedor" : "tabela";
  const custoUsd = r.custoProvedor != null
    ? arred(r.custoProvedor)
    : custoPelaTabela(m, {
      entrada: r.entrada,
      entradaImagem: r.entradaImagem,
      saida: r.saida,
      cache: 0,
      imagens: 1,
      qualidade: e.qualidade,
      resolucao: r.resolucao ?? null,
      imagensEntrada: r.referenciasEnviadas ?? qtdImagensEntrada,
    });

  const { usoId, saldoUsd } = await registrarUso({
    clientId: e.clientId,
    tarefa: e.tarefa ?? "estudio",
    agente: e.agente ?? "gerador_imagem",
    modelo: m,
    tokensEntrada: r.entrada,
    tokensSaida: r.saida,
    tokensCache: 0,
    imagens: 1,
    qualidade: e.qualidade,
    custoUsd,
    custoFonte,
    referencia: e.referencia,
    criadoPor: e.criadoPor,
    chave,
  });
  const saida: SaidaImagem = { png: r.bytes, mime: r.mime, tamanho: r.tamanho, usoId, custoUsd, saldoUsd, modeloId: m.id };
  if (reserva) saida.reservaUsada = reserva;
  if (r.resolucao !== undefined) saida.resolucao = r.resolucao;
  if (r.referenciasEnviadas !== undefined) saida.referenciasEnviadas = r.referenciasEnviadas;
  if (r.avisos?.length) saida.avisos = r.avisos;
  if (r.extras?.length) saida.extras = r.extras;
  if (r.texto) saida.texto = r.texto;
  return saida;
}

// ---------------------------------------------------- conferencia do catalogo

/** Lista os ids reais de modelo que o provedor oferece para a nossa chave. */
export async function listarModelosDoProvedor(provedor: Provedor): Promise<string[]> {
  const chave = await chaveDoProvedor(provedor);
  const alvo: Record<Provedor, { url: string; headers: Record<string, string> }> = {
    openai: { url: "https://api.openai.com/v1/models", headers: { "Authorization": `Bearer ${chave}` } },
    anthropic: { url: "https://api.anthropic.com/v1/models?limit=1000", headers: { "x-api-key": chave, "anthropic-version": "2023-06-01" } },
    openrouter: { url: "https://openrouter.ai/api/v1/models", headers: cabecalhosOpenRouter(chave) },
  };
  const { url, headers } = alvo[provedor];
  const res = await buscar(provedor, url, { method: "GET", headers }, TIMEOUT_LISTA_MS);
  const data = await res.json() as { data?: Array<{ id?: string }> };
  return (data.data ?? []).map((d) => String(d.id ?? "")).filter(Boolean).sort();
}

// ------------------------------------------------- catalogo do OpenRouter

/** Tokens de uma imagem 1K do Gemini, para a estimativa previa (o custo real vem em usage.cost). */
const TOKENS_IMAGEM_ESTIMADOS = 1_290;
export const OPENROUTER_MODELOS_URL = "https://openrouter.ai/api/v1/models";

export type LinhaCatalogo = {
  id: string;
  modelo_api: string;
  tipo: TipoModelo;
  rotulo: string;
  preco_entrada_1m: number | null;
  preco_saida_1m: number | null;
  preco_cache_1m: number | null;
  preco_imagem: Record<string, number> | null;
  raciocinio: string[];
  contexto_tokens: number | null;
  modalidades: { entrada: string[]; saida: string[] };
  fonte_preco: string;
  /** Só modelos de imagem (lista de imagens do OpenRouter); texto: null. */
  capacidades: CapacidadesImagem | null;
  /** Só modelos de texto. */
  recursos?: RecursosDoModelo | null;
};

/**
 * Converte um modelo da lista publica do OpenRouter em linha do catalogo.
 * Ficam de fora: variantes com ":" (batch, free), roteadores do proprio
 * OpenRouter, apelidos "~...-latest", preco negativo ou ausente e modelos que falam audio.
 */
export function converterModeloOpenRouter(o: ModeloOpenRouterBruto, hoje: string): LinhaCatalogo | null {
  const slug = String(o.id ?? "").trim();
  if (!slug || slug.includes(":") || slug.startsWith("openrouter/")) return null;
  if (ehApelidoDoOpenRouter(o)) return null;
  const saida = o.architecture?.output_modalities ?? [];
  const entrada = o.architecture?.input_modalities ?? [];
  if (saida.includes("audio")) return null;
  const tipo: TipoModelo | null = saida.includes("image") ? "imagem" : saida.includes("text") ? "texto" : null;
  if (!tipo) return null;
  const p = o.pricing ?? {};
  const pe = por1m(p.prompt);
  const ps = por1m(p.completion);
  if (pe == null || ps == null) return null;

  const raciocinio: string[] = niveisDeRaciocinio(o);

  let precoImagem: Record<string, number> | null = null;
  const saidaImagem = por1m(p.image_output);
  if (tipo === "imagem" && saidaImagem != null) {
    // Gemini nao tem nivel de qualidade: as tres levam a estimativa de 1K.
    const porImagem = Math.round((saidaImagem / 1_000_000) * TOKENS_IMAGEM_ESTIMADOS * 10_000) / 10_000;
    precoImagem = { baixa: porImagem, media: porImagem, alta: porImagem, saida_imagem_1m: saidaImagem };
    const entradaImagem = por1m(p.image);
    if (entradaImagem != null) precoImagem.entrada_imagem_1m = entradaImagem;
  }

  const contexto = Number(o.context_length);
  return {
    id: `openrouter:${slug}`,
    modelo_api: slug,
    tipo,
    rotulo: String(o.name ?? slug).slice(0, 200),
    preco_entrada_1m: pe,
    preco_saida_1m: ps,
    preco_cache_1m: por1m(p.input_cache_read),
    preco_imagem: precoImagem,
    raciocinio,
    contexto_tokens: Number.isInteger(contexto) && contexto > 0 ? contexto : null,
    modalidades: { entrada, saida },
    fonte_preco: `${OPENROUTER_MODELOS_URL} e https://openrouter.ai/${slug} (sincronizado ${hoje})`,
    capacidades: null,
    recursos: tipo === "texto" ? recursosDoOpenRouter(o) : null,
  };
}

/**
 * Converte um modelo da lista pública de IMAGENS do OpenRouter
 * (/api/v1/images/models + /endpoints) em linha do catálogo, com as
 * capacidades e o preço por imagem na variante certa (por imagem, por
 * megapixel ou por token). Ficam de fora: GPT Image (linha mantida à mão,
 * com o preço por qualidade da OpenAI; a sincronização não a derruba) e
 * modelo sem preço publicado no endpoint.
 */
export function converterModeloDeImagemOpenRouter(
  o: ModeloDeImagemOpenRouter,
  endpoints: EndpointDeImagemOpenRouter[] | null,
  hoje: string,
): LinhaCatalogo | null {
  const slug = String(o.id ?? "").trim();
  if (!slug || slug.includes(":") || slug.startsWith("openrouter/") || /^openai\/gpt-image/.test(slug)) return null;
  const saida = o.architecture?.output_modalities ?? [];
  if (!saida.includes("image")) return null;
  const endpoint = (endpoints ?? [])[0] ?? null;
  const caps = capacidadesDaListaDeImagens(o, endpoint);
  const precos = precosDoEndpoint(endpoint);
  const preco = precoImagemDoEndpoint(slug, caps, precos);
  if (!preco.preco_imagem) return null;
  return {
    id: `openrouter:${slug}`,
    modelo_api: slug,
    tipo: "imagem",
    rotulo: String(o.name ?? slug).slice(0, 200),
    preco_entrada_1m: preco.preco_entrada_1m,
    preco_saida_1m: preco.preco_saida_1m,
    preco_cache_1m: null,
    preco_imagem: preco.preco_imagem,
    raciocinio: [],
    contexto_tokens: null,
    modalidades: { entrada: o.architecture?.input_modalities ?? ["text"], saida },
    fonte_preco: `${OPENROUTER_IMAGENS_URL} e ${urlDosEndpointsDeImagem(slug)} (sincronizado ${hoje})`,
    capacidades: { ...caps, precos, fonte: urlDosEndpointsDeImagem(slug) },
  };
}

/**
 * Junta a linha do chat (Gemini, que também está na lista de imagens) com as
 * capacidades e os preços por resolução da lista de imagens. O preço por
 * token do chat fica; entram as chaves res_<R>.
 */
export function juntarCapacidades(linha: LinhaCatalogo, daImagem: LinhaCatalogo): LinhaCatalogo {
  const resolucoes: Record<string, number> = {};
  for (const [k, v] of Object.entries(daImagem.preco_imagem ?? {})) if (k.startsWith("res_") || k === "entrada_por_imagem") resolucoes[k] = v;
  return {
    ...linha,
    preco_imagem: linha.preco_imagem ? { ...linha.preco_imagem, ...resolucoes } : daImagem.preco_imagem,
    capacidades: daImagem.capacidades,
  };
}

/** Lista de imagens + endpoints de cada modelo (6 por vez, uma nova tentativa por falha). */
async function listarModelosDeImagemOpenRouter(hoje: string): Promise<LinhaCatalogo[]> {
  const obterJson = async (url: string) => (await buscar("openrouter", url, { method: "GET" }, TIMEOUT_LISTA_MS)).json();
  const comUmaNovaTentativa = async <T>(fn: () => Promise<T>): Promise<T> => {
    try {
      return await fn();
    } catch {
      return await fn();
    }
  };
  const lista = ((await comUmaNovaTentativa(() => obterJson(OPENROUTER_IMAGENS_URL))) as { data?: ModeloDeImagemOpenRouter[] }).data ?? [];
  const alvos = lista.filter((o) => {
    const slug = String(o.id ?? "");
    return slug && !slug.includes(":") && !slug.startsWith("~") && !/^openai\/gpt-image/.test(slug) && (o.architecture?.output_modalities ?? []).includes("image");
  });
  const linhas: LinhaCatalogo[] = [];
  let proximo = 0;
  const trabalhador = async () => {
    while (proximo < alvos.length) {
      const o = alvos[proximo++];
      const dados = await comUmaNovaTentativa(() => obterJson(urlDosEndpointsDeImagem(String(o.id)))) as { endpoints?: EndpointDeImagemOpenRouter[] };
      const linha = converterModeloDeImagemOpenRouter(o, dados.endpoints ?? [], hoje);
      if (linha) linhas.push(linha);
    }
  };
  await Promise.all(Array.from({ length: Math.min(6, alvos.length) }, trabalhador));
  return linhas;
}

/**
 * Lista publica do OpenRouter (sem chave), ja convertida para o catalogo:
 * a lista do chat (/api/v1/models) mais a de imagens (/api/v1/images/models,
 * com o preço e as capacidades de cada endpoint). Os modelos só de imagem
 * (Seedream, FLUX.2, MAI, Riverflow...) só aparecem na segunda. Se a lista de
 * imagens falhar duas vezes, a sincronização inteira falha (sem ela, a rodada
 * completa marcaria esses modelos como indisponíveis) e o cron tenta amanhã.
 */
export async function listarCatalogoOpenRouter(): Promise<{ linhas: LinhaCatalogo[]; recebidos: number }> {
  const res = await buscar("openrouter", OPENROUTER_MODELOS_URL, { method: "GET" }, TIMEOUT_LISTA_MS);
  const data = await res.json() as { data?: ModeloOpenRouterBruto[] };
  const hoje = new Date().toISOString().slice(0, 10);
  const lista = data.data ?? [];
  const doChat = lista.map((o) => converterModeloOpenRouter(o, hoje)).filter((l): l is LinhaCatalogo => l !== null);
  const deImagem = await listarModelosDeImagemOpenRouter(hoje);
  const porId = new Map(doChat.map((l) => [l.id, l]));
  for (const img of deImagem) {
    const noChat = porId.get(img.id);
    porId.set(img.id, noChat ? juntarCapacidades(noChat, img) : img);
  }
  return { linhas: Array.from(porId.values()), recebidos: lista.length + deImagem.length };
}
