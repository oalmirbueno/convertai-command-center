/**
 * MCP 2.55.0 (04/12/2026): dois modos opcionais do Intermediador, que complementam o fluxo de perguntar e esperar
 * sem mudar nada nele (pedido do Almir: "não é pra mudar o que funciona, e sim complementar").
 *
 * - continuar: um agente da casa repassa um pedido do dono e o assistente continua a conversa no grupo sem esperar o
 *   cliente: lê as últimas mensagens, manda só o que falta, no tom da conversa, e só marca alguém se o pedido mandar.
 * - integral: o conteúdo pedido (ex.: roteiro completo, com falas e passo a passo) sai como está, sem o escritor
 *   resumir; o código só divide em partes legíveis e tira o que já saiu igual no grupo.
 *
 * Aqui ficam só as funções puras (divisão, conferência do que já saiu, blocos de envio); a porta e a rodada ficam em
 * intermediador.ts.
 */

import { PARTE } from './intermediador-escrita.ts';

/** Cada mensagem do conteúdo integral (cabe folgado no limite de 4096 da ponte). */
export const LIMITE_DA_PARTE_INTEGRAL = 700;
/** Um envio leva até 3 mensagens e até 1500 caracteres (limites do envio e do processo do VPS). */
export const PARTES_POR_ENVIO = 3;
export const LIMITE_DO_ENVIO = 1500;

const semAcento = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
/** Texto para comparar: sem acento, sem pontuação nem espaço repetido (aspas e quebras não contam). */
export const normalizar = (s: string) => semAcento(String(s ?? '')).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/**
 * Deixa um bloco legível sem mexer nas palavras: cada passo numerado ("1. ", "2. ") começa numa linha, e o título
 * "Vídeo N. Nome." fica na primeira linha. Travessão vira vírgula (regra da casa para tudo que sai no grupo).
 */
export function arrumarBloco(bloco: string): string {
  let t = String(bloco ?? '').replace(/\s*[—–]\s*/g, ', ').replace(/[ \t]+/g, ' ').trim();
  // Passo numerado depois de fim de frase (ou de aspas que fecham uma fala) vai para a linha de baixo.
  t = t.replace(/([.!?:”"])\s+(\d{1,2})\.\s+(?=\p{L})/gu, '$1\n$2. ');
  return t.replace(/\n{3,}/g, '\n\n').trim();
}

/** Corta um texto longo em pedaços de até `limite`, sem quebrar frase (quebra em linha, depois em fim de frase). */
function cortar(texto: string, limite: number): string[] {
  if (texto.length <= limite) return [texto];
  const unidades = texto.split('\n').flatMap((linha) => linha.length <= limite ? [linha] : linha.split(/(?<=[.!?])\s+/u));
  const saida: string[] = [];
  let atual = '';
  for (const u of unidades) {
    const junto = atual ? `${atual}\n${u}` : u;
    if (junto.length <= limite) { atual = junto; continue; }
    if (atual) saida.push(atual);
    // Frase sozinha maior que o limite (raro): vai inteira, a ponte aceita até 4096.
    atual = u;
  }
  if (atual) saida.push(atual);
  return saida;
}

/**
 * Divide o conteúdo integral em mensagens: uma por parágrafo, e "Vídeo N." / "Parte N." / "Passo a passo" começam
 * mensagem nova mesmo sem linha em branco. Nada é resumido nem reescrito.
 */
export function partesDoIntegral(texto: string): string[] {
  const bruto = String(texto ?? '').replace(/\r\n?/g, '\n').trim();
  if (!bruto) return [];
  const comQuebras = bruto.replace(/\s+(?=(?:V[íi]deo|Parte|Roteiro)\s+\d{1,2}[.:)])/gu, '\n\n');
  return comQuebras.split(/\n\s*\n/).map(arrumarBloco).filter(Boolean).flatMap((b) => cortar(b, LIMITE_DA_PARTE_INTEGRAL));
}

/** A parte já saiu no grupo (mesmo texto, ignorando acento, pontuação e quebras)? Mensagem curta nunca conta. */
export function jaSaiu(parte: string, mensagens: string[]): boolean {
  const p = normalizar(parte);
  if (p.length < 20) return false;
  return mensagens.some((m) => normalizar(m).includes(p));
}

/** Junta as partes em envios (até 3 mensagens e 1500 caracteres cada), na ordem. */
export function blocosDeEnvio(partes: string[]): string[] {
  const blocos: string[][] = [];
  for (const parte of partes) {
    const ultimo = blocos[blocos.length - 1];
    if (ultimo && ultimo.length < PARTES_POR_ENVIO && [...ultimo, parte].join(PARTE).length <= LIMITE_DO_ENVIO) ultimo.push(parte);
    else blocos.push([parte]);
  }
  return blocos.map((b) => b.join(PARTE));
}

/** Registro de quem pediu de verdade (ex.: "Atlas, via Fred, a pedido do Almir"). */
export interface Origem {
  quem_pediu: string;
  a_pedido_do_dono: string | null;
}
