import { chamarFuncao, ErroDaMesa } from "@/lib/mesa/api";

/**
 * Ferramentas profissionais de imagem (26/09): Ampliar (upscale fiel ou
 * criativo, 2x ou 4x) e Tirar fundo (pro), pela função mesa-foto
 * (ferramentas-pro.ts), que chama a fal.ai no servidor. O navegador nunca vê
 * chave: só manda a ordem, recebe a estimativa, o andamento e a derivada.
 *
 * Pedido que passa do prazo de uma chamada volta com uma ficha; aqui ele é
 * retomado sozinho (sem cobrar de novo) até ficar pronto ou até o limite.
 */

export type ModoDoUpscale = "fiel" | "criativo";
export type ConteudoDaImagem = "foto" | "texto" | "arte";
export type ChaveDaOpcao = "upscale_2x_fiel" | "upscale_4x_fiel" | "upscale_2x_criativo" | "upscale_4x_criativo" | "remover_fundo";

export interface OpcaoDaFerramenta {
  chave: ChaveDaOpcao;
  tarefa: "upscale" | "remover_fundo";
  rotuloDoMotor: string;
  fator: number | null;
  fatorEfetivo: number | null;
  modo: ModoDoUpscale | null;
  saida: { largura: number; altura: number } | null;
  estimativaUsd: number | null;
  avisos: string[];
  impedimento: { codigo: string; mensagem: string } | null;
  jaExiste: string | null;
}

export interface EstimativaDasFerramentas {
  configurada: boolean;
  segredo: string;
  provedor: string;
  aviso: string | null;
  imagem: { id: string; largura: number; altura: number } | null;
  saldoUsd: number | null;
  opcoes: OpcaoDaFerramenta[];
}

export interface ResultadoDaFerramenta {
  situacao: "pronto";
  /** Linha do acervo (cliente_imagens) com url assinada. */
  imagem: { id: string; storage_bucket: string; storage_path: string; nome: string; tags: string[]; largura: number | null; altura: number | null; url: string | null; [k: string]: unknown };
  url: string | null;
  custoUsd: number;
  saldoUsd: number | null;
  jaExistia: boolean;
  cobrado: boolean;
  avisos: string[];
  /** Tirar fundo (pro): o servidor ainda pode refazer a borda pelo código (passo à parte, sem custo). */
  bordaLimpaPendente?: boolean;
  /** A imagem devolvida já é a versão com a borda refeita pelo código (sem halo). */
  bordaLimpa?: boolean;
}

export type EstadoDoAndamento = { etapa: "enviando" | "na_fila" | "processando" | "retomando" | "limpando_borda"; posicao: number | null; tentativa: number };

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const textos = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);
const dim = (v: any): { largura: number; altura: number } | null =>
  v && num(v.largura) !== null && num(v.altura) !== null ? { largura: Number(v.largura), altura: Number(v.altura) } : null;

export function normalizarOpcao(o: any): OpcaoDaFerramenta | null {
  if (!o || typeof o !== "object" || typeof o.chave !== "string") return null;
  const chave = o.chave as ChaveDaOpcao;
  return {
    chave,
    tarefa: chave === "remover_fundo" ? "remover_fundo" : "upscale",
    rotuloDoMotor: o.motor && typeof o.motor.rotulo === "string" ? o.motor.rotulo : "",
    fator: num(o.fator),
    fatorEfetivo: num(o.fator_efetivo),
    modo: o.modo === "fiel" || o.modo === "criativo" ? o.modo : null,
    saida: dim(o.saida),
    estimativaUsd: num(o.estimativa_usd),
    avisos: textos(o.avisos),
    impedimento: o.impedimento && typeof o.impedimento === "object"
      ? { codigo: String(o.impedimento.codigo || "indisponivel"), mensagem: String(o.impedimento.mensagem || "Indisponível para esta foto.") }
      : null,
    jaExiste: typeof o.ja_existe === "string" ? o.ja_existe : null,
  };
}

export function normalizarEstimativa(d: any): EstimativaDasFerramentas {
  const opcoes: OpcaoDaFerramenta[] = [];
  const brutas = d && Array.isArray(d.opcoes) ? d.opcoes : [];
  for (const o of brutas) {
    const n = normalizarOpcao(o);
    if (n) opcoes.push(n);
  }
  return {
    configurada: !!(d && d.configurada),
    segredo: d && typeof d.segredo === "string" ? d.segredo : "FAL_KEY",
    provedor: d && typeof d.provedor === "string" ? d.provedor : "fal.ai",
    aviso: d && typeof d.aviso === "string" ? d.aviso : null,
    imagem: d && d.imagem && typeof d.imagem.id === "string" && dim(d.imagem) ? { id: d.imagem.id, largura: Number(d.imagem.largura), altura: Number(d.imagem.altura) } : null,
    saldoUsd: d ? num(d.saldo_usd) : null,
    opcoes,
  };
}

export function normalizarResultado(d: any): ResultadoDaFerramenta {
  const img = d && d.imagem && typeof d.imagem === "object" ? d.imagem : null;
  if (!img || typeof img.id !== "string") throw new Error("A imagem pronta não voltou. Tente de novo.");
  return {
    situacao: "pronto",
    imagem: { ...img, tags: textos(img.tags), url: typeof img.url === "string" ? img.url : null },
    url: typeof d.url === "string" ? d.url : null,
    custoUsd: num(d.custo_usd) || 0,
    saldoUsd: num(d.saldo_usd),
    jaExistia: !!d.ja_existia,
    cobrado: !!d.cobrado,
    avisos: textos(d.avisos),
    ...(d.borda_limpa_pendente ? { bordaLimpaPendente: true } : {}),
    ...(d.borda_limpa ? { bordaLimpa: true } : {}),
  };
}

/**
 * Borda limpa do recorte pro (revisão IDR, 01/10): passo à parte e sem custo,
 * DEPOIS do resultado pago estar no acervo. Falhou ou não coube: fica o
 * recorte do provedor, com o motivo nos avisos (nunca vira erro do pedido).
 */
export async function limparBordaDoRecorte(clientId: string, r: ResultadoDaFerramenta): Promise<ResultadoDaFerramenta> {
  if (!r.bordaLimpaPendente) return r;
  try {
    const d = await chamarFuncao("mesa-foto", { acao: "ferramenta_borda_limpa", client_id: clientId, imagem_id: r.imagem.id });
    if (d && d.situacao === "pronto") {
      const limpa = normalizarResultado(d);
      return { ...r, imagem: limpa.imagem, url: limpa.url, bordaLimpa: true, bordaLimpaPendente: false };
    }
    const motivo = d && typeof d.motivo === "string" ? d.motivo : "A borda limpa não ficou pronta: fica o recorte do provedor.";
    return { ...r, bordaLimpaPendente: false, avisos: r.avisos.concat(motivo) };
  } catch (e) {
    const motivo = e instanceof Error && e.message ? e.message : "erro desconhecido";
    return { ...r, bordaLimpaPendente: false, avisos: r.avisos.concat(`A borda limpa não ficou pronta (${motivo}): o recorte do provedor está no acervo.`) };
  }
}

/** Sem a chave da fal.ai no servidor: a tela mostra o aviso em vez de erro genérico. */
export const ehSemChave = (err: unknown) => err instanceof ErroDaMesa && err.codigo === "ferramenta_sem_chave";

/** Erros depois do envio que podem ser retomados pela ficha sem cobrar de novo. */
export const ERROS_RETOMAVEIS = ["resultado_indisponivel", "provedor_inalcancavel", "uso_nao_registrado", "gravacao_falhou", "carteira_indisponivel", "provedor_ocupado"];

/** Quantas vezes a tela retoma um pedido lento (cada retomada espera até ~200 s no servidor). */
export const MAX_RETOMADAS = 3;

export async function estimarFerramentas(clientId: string, imagemId: string): Promise<EstimativaDasFerramentas> {
  return normalizarEstimativa(await chamarFuncao("mesa-foto", { acao: "ferramentas_estimar", client_id: clientId, imagem_id: imagemId }));
}

export function retomarFerramenta(clientId: string, ficha: string): Promise<any> {
  return chamarFuncao("mesa-foto", { acao: "ferramenta_retomar", client_id: clientId, ficha });
}

/** Roda a ação e retoma pela ficha enquanto o provedor ainda trabalha (ou se a gravação falhou depois de pronto). */
async function rodarAteFicarPronto(corpo: Record<string, unknown>, aoAndar?: (e: EstadoDoAndamento) => void): Promise<ResultadoDaFerramenta> {
  const clientId = String(corpo.client_id || "");
  if (aoAndar) aoAndar({ etapa: "enviando", posicao: null, tentativa: 0 });
  let resposta: any;
  let ficha: string | null = null;
  try {
    resposta = await chamarFuncao("mesa-foto", corpo);
  } catch (e) {
    const f = e instanceof ErroDaMesa && typeof e.detalhes.ficha === "string" ? String(e.detalhes.ficha) : null;
    if (!f || ERROS_RETOMAVEIS.indexOf((e as ErroDaMesa).codigo) < 0) throw e;
    ficha = f;
    resposta = { situacao: "em_andamento", ficha: f, andamento: "retomando" };
  }
  for (let tentativa = 1; resposta && resposta.situacao === "em_andamento"; tentativa++) {
    if (tentativa > MAX_RETOMADAS) {
      throw new ErroDaMesa("ferramenta_demorou", "O provedor ainda não terminou. Tente de novo em alguns minutos: o pedido não será cobrado duas vezes.", { ficha: resposta.ficha || ficha });
    }
    ficha = typeof resposta.ficha === "string" ? resposta.ficha : ficha;
    if (!ficha) throw new Error("O pedido ficou sem ficha para acompanhar. Tente de novo.");
    if (aoAndar) {
      const etapa = resposta.andamento === "processando" ? "processando" : resposta.andamento === "retomando" ? "retomando" : "na_fila";
      aoAndar({ etapa, posicao: num(resposta.posicao), tentativa });
    }
    try {
      resposta = await retomarFerramenta(clientId, ficha);
    } catch (e) {
      if (!(e instanceof ErroDaMesa) || ERROS_RETOMAVEIS.indexOf(e.codigo) < 0 || tentativa >= MAX_RETOMADAS) throw e;
      resposta = { situacao: "em_andamento", ficha, andamento: "retomando" };
    }
  }
  return normalizarResultado(resposta);
}

export function ampliarImagem(
  p: { clientId: string; imagemId: string; fator: 2 | 4; modo: ModoDoUpscale; motor?: string; conteudo?: ConteudoDaImagem; refazer?: boolean },
  aoAndar?: (e: EstadoDoAndamento) => void,
): Promise<ResultadoDaFerramenta> {
  const corpo: Record<string, unknown> = { acao: "upscale", client_id: p.clientId, imagem_id: p.imagemId, fator: p.fator, modo: p.modo };
  if (p.motor) corpo.motor = p.motor;
  if (p.conteudo) corpo.conteudo = p.conteudo;
  if (p.refazer) corpo.refazer = true;
  return rodarAteFicarPronto(corpo, aoAndar);
}

export async function tirarFundoPro(
  p: { clientId: string; imagemId: string; motor?: "bria" | "birefnet"; refazer?: boolean },
  aoAndar?: (e: EstadoDoAndamento) => void,
): Promise<ResultadoDaFerramenta> {
  const corpo: Record<string, unknown> = { acao: "remover_fundo", client_id: p.clientId, imagem_id: p.imagemId };
  if (p.motor) corpo.motor = p.motor;
  if (p.refazer) corpo.refazer = true;
  const r = await rodarAteFicarPronto(corpo, aoAndar);
  if (!r.bordaLimpaPendente) return r;
  if (aoAndar) aoAndar({ etapa: "limpando_borda", posicao: null, tentativa: 0 });
  return limparBordaDoRecorte(p.clientId, r);
}

/** Frase do andamento para a tela. */
export function textoDoAndamento(e: EstadoDoAndamento | null, segundos: number): string {
  const s = segundos > 0 ? ` (${segundos} s)` : "";
  if (!e || e.etapa === "enviando") return `Enviando ao provedor${s}`;
  if (e.etapa === "na_fila") return `Na fila do provedor${e.posicao !== null ? `, posição ${e.posicao}` : ""}${s}`;
  if (e.etapa === "retomando") return `Retomando o pedido, sem cobrar de novo${s}`;
  if (e.etapa === "limpando_borda") return `Pronto e no acervo. Limpando a borda, sem custo${s}`;
  return `Processando${s}`;
}

/** Camada devolvida por "Separar em camadas" (Nano Banana 3): já é uma derivada no acervo. */
export interface CamadaDaImagem {
  ordem: number;
  papel: "fundo" | "camada";
  imagemId: string;
  nome: string;
  url: string | null;
}

export interface ResultadoDasCamadas {
  camadas: CamadaDaImagem[];
  grupo: string;
  custoUsd: number;
  saldoUsd: number | null;
  avisos: string[];
}

/** Estimativa mostrada no botão (medida em 08/12: ~US$ 0,14 numa foto 1K; 2K sai um pouco mais). */
export const ESTIMATIVA_DAS_CAMADAS_USD = 0.15;

/**
 * Separar em camadas (08/12): o Nano Banana 3 devolve o fundo refeito e cada
 * objeto ou texto como PNG transparente; tudo entra no acervo como derivada.
 */
/** Foto do acervo (Mesa Foto) ou arte de uma lâmina do Estúdio da Mesa. */
export type AlvoDasCamadas = { clientId: string; imagemId: string } | { trabalhoId: string; ordem: number; versao?: number | null };

const origemDoAlvo = (alvo: AlvoDasCamadas) =>
  "trabalhoId" in alvo
    ? { trabalho_id: alvo.trabalhoId, ordem: alvo.ordem, ...(alvo.versao ? { versao: alvo.versao } : {}) }
    : { client_id: alvo.clientId, imagem_id: alvo.imagemId };

function normalizarCamadas(d: any): CamadaDaImagem[] {
  const lista = Array.isArray(d?.camadas) ? d.camadas : [];
  return lista.map((c: any) => ({
    ordem: Number(c?.ordem) || 0,
    papel: c?.papel === "fundo" ? "fundo" : "camada",
    imagemId: String(c?.imagem?.id ?? ""),
    nome: String(c?.imagem?.nome ?? ""),
    url: typeof c?.url === "string" ? c.url : null,
  }));
}

/** Camadas já separadas desta imagem ou lâmina (grupo mais novo), sem custo. */
export async function camadasExistentes(alvo: AlvoDasCamadas): Promise<{ camadas: CamadaDaImagem[]; origemUrl: string | null }> {
  const d = await chamarFuncao("mesa-foto", { acao: "camadas_listar", ...origemDoAlvo(alvo) });
  return { camadas: normalizarCamadas(d), origemUrl: typeof d?.origem_url === "string" ? d.origem_url : null };
}

/**
 * Grava a composição do editor de camadas: na lâmina do Estúdio vira a versão
 * seguinte (mesa-foto camadas_versao_da_lamina); na Mesa Foto, imagem nova no acervo.
 */
export async function salvarComposicaoDasCamadas(alvo: AlvoDasCamadas, imagemDataUrl: string): Promise<{ versao: number | null; url: string | null }> {
  if ("trabalhoId" in alvo) {
    const d = await chamarFuncao("mesa-foto", { acao: "camadas_versao_da_lamina", trabalho_id: alvo.trabalhoId, ordem: alvo.ordem, imagem: imagemDataUrl });
    return { versao: num(d?.versao), url: typeof d?.url === "string" ? d.url : null };
  }
  const d = await chamarFuncao("mesa-foto", { acao: "camadas_salvar", client_id: alvo.clientId, imagem_id: alvo.imagemId, imagem: imagemDataUrl });
  return { versao: null, url: typeof d?.url === "string" ? d.url : null };
}

export async function separarEmCamadas(alvo: AlvoDasCamadas, resolucao: "1K" | "2K" = "1K"): Promise<ResultadoDasCamadas> {
  const d = await chamarFuncao("mesa-foto", { acao: "camadas_separar", ...origemDoAlvo(alvo), resolucao });
  return {
    camadas: normalizarCamadas(d),
    grupo: String(d?.grupo ?? ""),
    custoUsd: num(d?.custo_usd) ?? 0,
    saldoUsd: num(d?.saldo_usd),
    avisos: Array.isArray(d?.avisos) ? d.avisos.filter((a: unknown) => typeof a === "string") : [],
  };
}
