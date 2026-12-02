/**
 * Imagem com legenda no Intermediador (02/12/2026). Desligada por padrão.
 *
 * Aqui ficam as regras: o que a aprovação precisa ter, o que o arquivo precisa ter e como a prova é assinada.
 * Quem lê o banco e o Storage é a porta (PortaDeImagens), para os testes usarem dados sintéticos.
 * Erro de leitura é lançado (passageiro: segura e tenta depois). Regra quebrada volta como motivo (trava de vez).
 */

import type { AuthContext } from '../../_shared/mcp-auth.ts';
import { isCleanClientPath } from '../../_shared/mcp-project-access.ts';

export const CAPACIDADE_DE_IMAGEM = 'imagem_v1';
export const FINALIDADE_DA_IMAGEM = 'intermediador_imagem';
export const TAMANHO_MAXIMO_DA_IMAGEM = 5 * 1024 * 1024;
/** O link dura 60 s; a prova vence antes dele. */
export const VALIDADE_DO_LINK_S = 60;
export const VALIDADE_DA_PROVA_MS = 50_000;
/** Entregue ao processo e sem confirmação neste tempo: incerto, sem reenvio. */
export const ESPERA_DO_ACK_DA_IMAGEM_MS = 10 * 60_000;
/** Aberta e não entregue neste tempo: fecha sem enviar, para não prender o grupo. */
export const ESPERA_DO_DESPACHO_DA_IMAGEM_MS = 30 * 60_000;
/** Tempo total para baixar a imagem (cabeçalho e corpo). */
export const TEMPO_DO_DOWNLOAD_MS = 15_000;
/** Grupos que o processo diz ter folga local para receber imagem agora. */
export const MAXIMO_DE_GRUPOS_DISPONIVEIS = 100;
export const JID_DE_GRUPO = /^\d{10,30}@g\.us$/;
const SEGREDO_MINIMO = 32;
const BUCKETS = new Set(['files', 'mcp-files']);
const SHA256 = /^[0-9a-f]{64}$/;
const CAMPOS_DO_PAYLOAD = ['arquivo_id', 'client_id', 'finalidade', 'group_id', 'idempotency_key', 'legenda', 'sha256'];

/** O mínimo guardado no assunto. Nunca URL, caminho ou prova. */
export interface AnexoDoAssunto { arquivo_id: string; sha256: string; mime: string; tamanho: number; versao: number }

export interface AprovacaoDaImagem {
  id: string; action_kind: string; origin: string; status: string; payload: Record<string, unknown> | null;
  valid_until: string | null; executed_at: string | null; invalidated_at: string | null; regra_permanente: string | null;
  cliente_da_aprovacao: string | null; operador_slug: string | null; operador_ativo: boolean;
  vinculo_confere: boolean; cliente_do_vinculo: string | null; decisor_e_o_dono: boolean; decisao_na_trilha: boolean;
}

export interface ArquivoDaImagem {
  id: string; client_id: string; status: string | null; archived_at: string | null; visibility: string | null; sensitivity: string | null;
  agency_approval_status: string | null; mime_type: string | null; size_bytes: number | null; sha256: string | null; version: number | null;
  storage_bucket: string | null; storage_path: string | null;
  /** Existe revisão mais nova deste arquivo. */
  tem_revisao: boolean;
  /** Linhas de files que apontam para o mesmo objeto (o esperado é uma só). */
  donos_do_objeto: { id: string; client_id: string }[];
}

export interface ConfigDeImagens { ligado: boolean; sujeito: string; segredo: string }

export interface PortaDeImagens {
  config(): ConfigDeImagens;
  aprovacao(id: string): Promise<AprovacaoDaImagem | null>;
  arquivo(id: string): Promise<ArquivoDaImagem | null>;
  bytes(bucket: string, caminho: string): Promise<Uint8Array<ArrayBuffer>>;
  assinar(bucket: string, caminho: string, segundos: number): Promise<string>;
  /** Marca o envio como entregue ao processo. Só a primeira chamada recebe true. */
  reivindicar(envioId: string, em: string): Promise<boolean>;
  /** Fecha a ordem no fluxo de sempre (operator_ordem_executada). */
  marcarExecutada(p: { operador: string; aprovacaoId: string; envioId: string; messageId: string }): Promise<void>;
}

export interface EsperadoDaImagem {
  aprovacao_id: string; operador: string; client_id: string; group_id: string; arquivo_id: string; legenda: string; idempotency_key: string;
  /** No despacho: o que foi conferido quando o pedido abriu. */
  anexo?: AnexoDoAssunto;
}

export function configDoAmbiente(): ConfigDeImagens {
  return {
    ligado: Deno.env.get('INTERMEDIADOR_IMAGENS_ENABLED') === '1',
    sujeito: Deno.env.get('INTERMEDIADOR_IMAGENS_PROCESS_SUBJECT') ?? '',
    segredo: Deno.env.get('INTERMEDIADOR_IMAGENS_HMAC') ?? '',
  };
}

export const imagensConfiguradas = (p: PortaDeImagens | undefined): p is PortaDeImagens => {
  if (!p) return false;
  const c = p.config();
  return c.ligado && c.sujeito.length > 0 && c.segredo.length >= SEGREDO_MINIMO;
};

/** A via de imagem só abre para a credencial dedicada, em modo grupos e com a capacidade declarada. */
export function imagemElegivel(p: PortaDeImagens | undefined, ctx: AuthContext, d: { modo: string; capacidades?: string[] }): boolean {
  return imagensConfiguradas(p) && d.modo === 'grupos' && !!d.capacidades?.includes(CAPACIDADE_DE_IMAGEM)
    && ctx.dataScope.source === 'api_key' && !ctx.projectGrant && p.config().sujeito === ctx.keyId;
}

/** Menção escrita, marcador do escritor, quebra em partes ou caractere invisível: a legenda não sai assim. */
export function legendaComTruque(legenda: string): boolean {
  // deno-lint-ignore no-control-regex
  return /@\s*[\d{+]|\{pessoa\}|\/\/\/|[\u0000-\u0009\u000b-\u001f\u007f-\u009f​‌‎‏‪-‮⁠-⁩﻿]/iu.test(legenda);
}

/** null = a aprovação vale. Caso contrário, o código do motivo. */
export function problemaDaAprovacao(a: AprovacaoDaImagem | null, e: EsperadoDaImagem, agora: number): string | null {
  if (!a || a.id !== e.aprovacao_id) return 'aprovacao_nao_encontrada';
  if (a.origin !== 'operator' || a.action_kind !== 'contatar_cliente') return 'aprovacao_de_outro_tipo';
  if (a.status !== 'aprovado') return 'aprovacao_nao_aprovada';
  if (a.regra_permanente) return 'aprovacao_automatica';
  if (a.invalidated_at) return 'aprovacao_revogada';
  if (a.executed_at) return 'aprovacao_ja_executada';
  if (a.valid_until && !(Date.parse(a.valid_until) > agora)) return 'aprovacao_expirada';
  if (!a.decisor_e_o_dono || !a.decisao_na_trilha) return 'aprovacao_sem_decisao_do_dono';
  if (!a.operador_ativo || a.operador_slug !== e.operador) return 'aprovacao_de_outro_operador';
  if (!a.vinculo_confere || a.cliente_do_vinculo !== e.client_id) return 'aprovacao_de_outro_cliente';
  if (a.cliente_da_aprovacao && a.cliente_da_aprovacao !== e.client_id) return 'aprovacao_de_outro_cliente';
  const p = a.payload;
  if (!p || typeof p !== 'object' || Array.isArray(p)) return 'payload_diferente';
  const campos = Object.keys(p).sort();
  if (campos.length !== CAMPOS_DO_PAYLOAD.length || campos.some((c, i) => c !== CAMPOS_DO_PAYLOAD[i])) return 'payload_diferente';
  const iguais = p.finalidade === FINALIDADE_DA_IMAGEM && p.client_id === e.client_id && p.group_id === e.group_id && p.arquivo_id === e.arquivo_id
    && p.legenda === e.legenda && p.idempotency_key === e.idempotency_key && typeof p.sha256 === 'string' && SHA256.test(p.sha256)
    && (!e.anexo || p.sha256 === e.anexo.sha256);
  return iguais ? null : 'payload_diferente';
}

/** null = o registro do arquivo serve. Os bytes são conferidos depois. */
export function problemaDoArquivo(f: ArquivoDaImagem | null, e: EsperadoDaImagem): string | null {
  if (!f || f.id !== e.arquivo_id || f.client_id !== e.client_id) return 'arquivo_de_outro_cliente';
  if (f.status !== 'ready' || f.archived_at) return 'arquivo_nao_pronto';
  if (f.tem_revisao || (e.anexo && (f.version ?? 1) !== e.anexo.versao)) return 'arquivo_com_outra_versao';
  if (f.sensitivity && f.sensitivity !== 'normal') return 'arquivo_sensivel';
  if (f.visibility !== 'client_shared' && !(f.visibility === 'approval' && f.agency_approval_status === 'approved')) return 'arquivo_interno';
  if (f.mime_type !== 'image/jpeg' && f.mime_type !== 'image/png') return 'arquivo_nao_e_imagem';
  if (f.size_bytes !== null && (f.size_bytes < 1 || f.size_bytes > TAMANHO_MAXIMO_DA_IMAGEM)) return 'arquivo_grande_demais';
  if (!f.storage_bucket || !BUCKETS.has(f.storage_bucket) || !isCleanClientPath(f.storage_path ?? '', e.client_id)) return 'arquivo_fora_do_cliente';
  const donos = f.donos_do_objeto;
  if (donos.length !== 1 || donos[0].id !== f.id || donos[0].client_id !== e.client_id) return 'arquivo_fora_do_cliente';
  return null;
}

/** O objeto passou do teto: regra quebrada, não falha passageira. */
export class ImagemGrandeDemais extends Error {}

/** Baixa sem redirecionar, com tempo limite, e corta a leitura assim que passa do teto. */
export async function baixarComTeto(url: string, teto = TAMANHO_MAXIMO_DA_IMAGEM, tempoMs = TEMPO_DO_DOWNLOAD_MS, buscar: (url: string, opcoes: RequestInit) => Promise<Response> = (u, o) => fetch(u, o)): Promise<Uint8Array<ArrayBuffer>> {
  const corte = new AbortController();
  const relogio = setTimeout(() => corte.abort(), tempoMs);
  try {
    const r = await buscar(url, { redirect: 'error', signal: corte.signal });
    if (!r.ok || !r.body) {
      await r.body?.cancel().catch(() => {});
      throw new Error('download recusado');
    }
    const leitor = r.body.getReader();
    // Se o corpo parar no meio, cancelar destrava a leitura; o sinal abortado é conferido a cada pedaço.
    const parar = () => { leitor.cancel().catch(() => {}); };
    corte.signal.addEventListener('abort', parar, { once: true });
    try {
      if (Number(r.headers.get('content-length') ?? 0) > teto) throw new ImagemGrandeDemais('acima do teto');
      const pedacos: Uint8Array[] = [];
      let total = 0;
      while (true) {
        const { done, value } = await leitor.read();
        if (corte.signal.aborted) throw new Error('tempo esgotado');
        if (done) break;
        total += value.byteLength;
        if (total > teto) throw new ImagemGrandeDemais('acima do teto');
        pedacos.push(value);
      }
      const bytes = new Uint8Array(total);
      let pos = 0;
      for (const p of pedacos) { bytes.set(p, pos); pos += p.byteLength; }
      return bytes;
    } catch (err) {
      parar();
      throw err;
    } finally {
      corte.signal.removeEventListener('abort', parar);
    }
  } finally {
    clearTimeout(relogio);
  }
}

/** O formato pelos primeiros bytes (o nome e o cadastro podem mentir). */
export function mimeDosBytes(b: Uint8Array): string | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  return b.length > 8 && png.every((x, i) => b[i] === x) ? 'image/png' : null;
}

async function sha256Hex(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (x) => x.toString(16).padStart(2, '0')).join('');
}

export type Conferencia =
  | { ok: true; anexo: AnexoDoAssunto; aprovacao: AprovacaoDaImagem; bucket: string; caminho: string }
  | { ok: false; motivo: string };

/** Confere aprovação, arquivo e bytes. Lança se não deu para ler (passageiro). */
export async function conferirImagem(p: PortaDeImagens, e: EsperadoDaImagem, agora: number): Promise<Conferencia> {
  const aprovacao = await p.aprovacao(e.aprovacao_id);
  const problema = problemaDaAprovacao(aprovacao, e, agora);
  if (problema || !aprovacao) return { ok: false, motivo: problema ?? 'aprovacao_nao_encontrada' };
  const f = await p.arquivo(e.arquivo_id);
  const problemaArquivo = problemaDoArquivo(f, e);
  if (problemaArquivo || !f) return { ok: false, motivo: problemaArquivo ?? 'arquivo_de_outro_cliente' };
  const sha = String(aprovacao.payload?.sha256);
  if (f.sha256 && f.sha256.toLowerCase() !== sha) return { ok: false, motivo: 'arquivo_com_outro_conteudo' };
  const bucket = String(f.storage_bucket), caminho = String(f.storage_path), mime = String(f.mime_type);
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    bytes = await p.bytes(bucket, caminho);
  } catch (err) {
    if (err instanceof ImagemGrandeDemais) return { ok: false, motivo: 'arquivo_grande_demais' };
    throw err;
  }
  if (bytes.byteLength < 1 || bytes.byteLength > TAMANHO_MAXIMO_DA_IMAGEM) return { ok: false, motivo: 'arquivo_grande_demais' };
  if ((f.size_bytes !== null && f.size_bytes !== bytes.byteLength) || (e.anexo && e.anexo.tamanho !== bytes.byteLength)) return { ok: false, motivo: 'arquivo_com_outro_conteudo' };
  if (mimeDosBytes(bytes) !== mime || (e.anexo && e.anexo.mime !== mime)) return { ok: false, motivo: 'arquivo_nao_e_imagem' };
  if (await sha256Hex(bytes) !== sha) return { ok: false, motivo: 'arquivo_com_outro_conteudo' };
  return { ok: true, aprovacao, bucket, caminho, anexo: { arquivo_id: f.id, sha256: sha, mime, tamanho: bytes.byteLength, versao: f.version ?? 1 } };
}

export interface ClaimsDaProva {
  v: 1; envio_id: string; assunto_id: string; aprovacao_id: string; client_id: string; group_id: string; grupo_nome: string;
  arquivo_id: string; sha256: string; mime: string; tamanho: number; legenda: string; url: string; exp: number;
}

const base64url = (b: Uint8Array) => btoa(Array.from(b, (x) => String.fromCharCode(x)).join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** base64url(JSON) + "." + base64url(HMAC-SHA256 da primeira parte). */
export async function assinarProva(claims: ClaimsDaProva, segredo: string): Promise<string> {
  const enc = new TextEncoder();
  const corpo = base64url(enc.encode(JSON.stringify(claims)));
  const chave = await crypto.subtle.importKey('raw', enc.encode(segredo), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return `${corpo}.${base64url(new Uint8Array(await crypto.subtle.sign('HMAC', chave, enc.encode(corpo))))}`;
}
