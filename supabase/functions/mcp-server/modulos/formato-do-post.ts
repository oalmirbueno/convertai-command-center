/**
 * INF-14 (03/12/2026): formato do post (Story/Reel) e versões devolvidas.
 *
 * Caso real (cliente interno, Lume): o post nascia sempre static/video/carousel
 * pelo arquivo, e trocar para Story exigia aceleriq_ajustar_formato_publicacao
 * com expected_version, que nenhuma tool devolvia (ela chutou 2; o post estava
 * em 1). Aqui ficam as regras puras e o ajuste com a versão RELIDA do banco,
 * para o agente nunca precisar saber a versão:
 *
 * - formatoDoArquivo: file_type 'story' ou 'reel' do arquivo raiz é o pedido
 *   (sem coluna nova: o formato pendente sai do próprio arquivo);
 * - formatosDaMidia: imagem única → static|story; vídeo → video|reel|story;
 *   carrossel → carousel (mesma regra de ajustar_formato_publicacao_aprovada);
 * - aplicarFormato: lê post.version e chama ajustar_formato_publicacao_aprovada
 *   como a pessoa conectada; mesmo formato não chama nada;
 * - avisosDoStory: 9:16 (pelo extracted_metadata ou pelo nome, ex. 1080x1920)
 *   e JPEG para imagem (a Content Publishing API da Meta só aceita JPEG);
 * - versoesDoPost: post_version (editorial_posts.version) e, havendo,
 *   publication_version (editorial_publications.version), sempre relidas.
 *
 * Stickers (enquete, pergunta, link, local) não existem na API: "Publishing
 * stickers (i.e., link, poll, location) is not supported" (IG User Media).
 */

import type { AuthContext } from '../../_shared/mcp-auth.ts';
import { tipoDaMidia, tipoDoPostDoArquivo } from './carrossel-de-arquivos.ts';

export const FORMATOS_DO_POST = ['static', 'carousel', 'video', 'reel', 'story'] as const;
export type FormatoDoPost = typeof FORMATOS_DO_POST[number];

export const AVISO_STICKERS =
  'Stickers de enquete, pergunta, link ou local não são publicados pela API da Meta (só marcação de pessoas): se o Story precisa de sticker, poste pelo app.';

/** file_type 'story' ou 'reel' (qualquer caixa) é o formato pedido no arquivo. */
export function formatoDoArquivo(fileType: string | null | undefined): 'story' | 'reel' | null {
  const t = String(fileType ?? '').trim().toLowerCase();
  return t === 'story' || t === 'reel' ? t : null;
}

/** Formatos que a mídia aceita, a partir do formato canônico do arquivo. */
export function formatosDaMidia(canonico: 'static' | 'carousel' | 'video'): readonly FormatoDoPost[] {
  if (canonico === 'carousel') return ['carousel'];
  if (canonico === 'video') return ['video', 'reel', 'story'];
  return ['static', 'story'];
}

export function rotuloDoFormato(f: string): string {
  return ({ static: 'post estático', carousel: 'carrossel', video: 'vídeo', reel: 'Reel', story: 'Story' } as Record<string, string>)[f] ?? f;
}

/**
 * Formato final do post: o pedido explícito (tem que caber na mídia), senão o
 * file_type story/reel do arquivo (se não couber, fica o canônico com aviso),
 * senão o canônico.
 */
export function escolherFormato(
  canonico: 'static' | 'carousel' | 'video',
  pedido: FormatoDoPost | null | undefined,
  fileType: string | null | undefined,
): { formato: FormatoDoPost; aviso: string | null } {
  const possiveis = formatosDaMidia(canonico);
  if (pedido) {
    if (!possiveis.includes(pedido)) {
      throw new Error(`Invalid input: formato ${pedido} não serve para este arquivo (${rotuloDoFormato(canonico)}). Use ${possiveis.join(', ')}.`);
    }
    return { formato: pedido, aviso: null };
  }
  const doArquivo = formatoDoArquivo(fileType);
  if (doArquivo && !possiveis.includes(doArquivo)) {
    return { formato: canonico, aviso: `O arquivo está marcado como ${doArquivo}, mas é ${rotuloDoFormato(canonico)}: o post fica como ${canonico}.` };
  }
  return { formato: doArquivo ?? canonico, aviso: null };
}

/**
 * Revisão Codex (03/12/2026): o file_type story/reel do arquivo só ajusta o post que ainda está no
 * formato canônico da mídia (static para imagem única, video para vídeo). Post já salvo em outro
 * formato (ex.: story pedido explicitamente num MP4 com file_type reel) é escolha explícita e fica.
 * Devolve o formato a aplicar ou null (nada a fazer). Carrossel e mídia desconhecida: null.
 */
export function formatoInferidoDoArquivo(
  arquivo: { file_type?: string | null; file_name?: string | null; mime_type?: string | null; extension?: string | null } | null | undefined,
  atual: string | null | undefined,
): 'story' | 'reel' | null {
  const doArquivo = formatoDoArquivo(arquivo?.file_type);
  if (!arquivo || !doArquivo || !atual) return null;
  const canonico = tipoDoPostDoArquivo({ file_name: arquivo.file_name ?? '', mime_type: arquivo.mime_type, extension: arquivo.extension, file_type: arquivo.file_type }, []);
  if (!canonico || canonico === 'carousel' || atual !== canonico) return null;
  return formatosDaMidia(canonico).includes(doArquivo) ? doArquivo : null;
}

/** Mesma regra de editorial_file_is_publishable: com ela verdadeira o banco usa o caminho de mídia aprovada. */
export function arquivoPublicavel(f: {
  parent_file_id?: string | null;
  archived_at?: string | null;
  status?: string | null;
  agency_approval_status?: string | null;
  locked_at?: string | null;
  visibility?: string | null;
  approval_status?: string | null;
}): boolean {
  if (f.parent_file_id || f.archived_at || (f.status || 'ready') !== 'ready') return false;
  if (f.agency_approval_status !== 'approved' || !f.locked_at) return false;
  return (f.visibility === 'approval' && f.approval_status === 'approved') || f.visibility === 'client_shared';
}

// ------------------------------------------------------------------ Story: 9:16 e JPEG

export interface MidiaDoStory {
  file_name: string;
  mime_type?: string | null;
  extension?: string | null;
  file_type?: string | null;
  file_url?: string | null;
  extracted_metadata?: Record<string, unknown> | null;
}

/** Largura e altura: extracted_metadata.width/height se houver; senão do nome (ex.: story_1080x1920.jpg). */
export function dimensoesDaMidia(f: MidiaDoStory): { largura: number; altura: number; fonte: 'metadados' | 'nome' } | null {
  const m = f.extracted_metadata ?? {};
  const l = Number((m as Record<string, unknown>).width);
  const a = Number((m as Record<string, unknown>).height);
  if (Number.isFinite(l) && Number.isFinite(a) && l > 0 && a > 0) return { largura: l, altura: a, fonte: 'metadados' };
  const nome = /(\d{3,5})\s*[x×X]\s*(\d{3,5})/.exec(String(f.file_name ?? ''));
  if (nome) return { largura: Number(nome[1]), altura: Number(nome[2]), fonte: 'nome' };
  return null;
}

/** Avisos (não bloqueiam) de um Story: proporção 9:16 e JPEG para imagem. Mais o aviso dos stickers. */
export function avisosDoStory(f: MidiaDoStory): string[] {
  const avisos: string[] = [];
  const d = dimensoesDaMidia(f);
  if (!d) {
    avisos.push('Proporção não conferida (o arquivo não traz largura e altura): o Story precisa ser 9:16, ex.: 1080x1920.');
  } else if (Math.abs(d.largura / d.altura - 9 / 16) > 0.02) {
    avisos.push(`O arquivo parece ${d.largura}x${d.altura}${d.fonte === 'nome' ? ' (pelo nome)' : ''}, fora de 9:16: no Story a Meta corta ou põe barras. O ideal é 1080x1920.`);
  }
  if (tipoDaMidia(f) === 'image') {
    const mime = String(f.mime_type ?? '').toLowerCase();
    const ext = String(f.extension ?? '').toLowerCase().replace(/^\./, '');
    const jpeg = mime === 'image/jpeg' || mime === 'image/jpg' || (!mime && (ext === 'jpg' || ext === 'jpeg'));
    if (!jpeg) {
      avisos.push(`Imagem de Story precisa ser JPEG para a Meta (a publicação pela API só aceita JPEG); este arquivo é ${mime || ext || 'de tipo desconhecido'}. Suba a versão .jpg antes de agendar.`);
    }
  }
  avisos.push(AVISO_STICKERS);
  return avisos;
}

// ------------------------------------------------------------------ versões e ajuste

type Resultado = { data: unknown; error: { message: string } | null };
// deno-lint-ignore no-explicit-any
export type BancoDeLeitura = { from(tabela: string): any };
export type RpcComoPessoa = (nome: string, args: Record<string, unknown>, ctx: AuthContext) => Promise<unknown>;

/** editorial_posts.version e, havendo publicação viva (ou a pedida), editorial_publications.version. Relidas agora. */
export async function versoesDoPost(
  banco: BancoDeLeitura,
  postId: string,
  publicationId?: string | null,
): Promise<{ post_version: number | null; publication_version?: number; publication_id?: string; content_type?: string }> {
  const p = await banco.from('editorial_posts').select('id, version, content_type').eq('id', postId).maybeSingle() as Resultado;
  const post = (p.error ? null : p.data) as { version: number; content_type: string } | null;
  const pubs = await banco.from('editorial_publications').select('id, version, status').eq('post_id', postId) as Resultado;
  const lista = ((pubs.error ? null : pubs.data) as Array<{ id: string; version: number; status: string }> | null) ?? [];
  const pub = publicationId ? lista.find((x) => x.id === publicationId) : lista.find((x) => x.status !== 'cancelled');
  return {
    post_version: post ? Number(post.version) : null,
    ...(post ? { content_type: post.content_type } : {}),
    ...(pub ? { publication_version: Number(pub.version), publication_id: pub.id } : {}),
  };
}

/**
 * Ajusta o formato do post aprovado com a versão RELIDA agora (o agente não
 * manda versão). Mesmo formato: nada a fazer. Erro da RPC sobe para quem chamou.
 */
export async function aplicarFormato(
  banco: BancoDeLeitura,
  rpc: RpcComoPessoa,
  ctx: AuthContext,
  postId: string,
  formato: FormatoDoPost,
): Promise<{ mudou: boolean; formato_antes: string; formato: string; post_version: number }> {
  const r = await banco.from('editorial_posts').select('id, version, content_type').eq('id', postId).maybeSingle() as Resultado;
  if (r.error || !r.data) throw new Error('Não foi possível ler o post para ajustar o formato. Tente de novo.');
  const post = r.data as { version: number; content_type: string };
  if (post.content_type === formato) return { mudou: false, formato_antes: post.content_type, formato, post_version: Number(post.version) };
  const resposta = await rpc('ajustar_formato_publicacao_aprovada', {
    p_post_id: postId,
    p_expected_version: Number(post.version),
    p_content_type: formato,
  }, ctx) as { version?: number } | null;
  const relido = await banco.from('editorial_posts').select('id, version, content_type').eq('id', postId).maybeSingle() as Resultado;
  const versao = Number((relido.data as { version?: number } | null)?.version ?? resposta?.version ?? post.version);
  return { mudou: true, formato_antes: post.content_type, formato, post_version: versao };
}

/** Erro do ajuste de formato em frase curta (sem o prefixo mesa:). */
export function textoDoErroDoAjuste(e: unknown): string {
  return String((e as { message?: string })?.message ?? e ?? '').replace(/^mesa:[a-z_0-9]+\s+/, '').replace(/^ajustar_formato_publicacao_aprovada:\s*/, '').slice(0, 240);
}
