/**
 * MCP 2.38.0 (20/11/2026): aceleriq_agenda_criar_post_de_arquivo.
 *
 * Cria o post da Agenda a partir de arquivo(s) JÁ subidos em Arquivos: um
 * arquivo (estático ou vídeo) ou um carrossel (raiz com filhos). Mesmo
 * formato do painel e do Estúdio:
 *
 * 1) item editorial = tarefa (tasks) pelo MESMO escritor do MCP e do Estúdio
 *    (createEditorialItem; arte-rapida-na-agenda.ts faz igual), com
 *    due_date = data, delivery_type = formato, status backlog;
 * 2) post = save_editorial_post como a PESSOA conectada (rpcComoPessoa), o
 *    caminho do botão da Agenda (EditorialEditor.handleSave, depois de
 *    selectApprovedMedia) e da entrega do Estúdio (sincronizarPecaNaAgenda):
 *    primary_file_id = raiz, title = nome da raiz, content_type derivado como
 *    inferEditorialMediaContentType (static | carousel | video), objective =
 *    descrição da raiz, default_caption = legenda da raiz, production_status
 *    'ready' (o painel marca ready ao escolher mídia de Arquivos; o Estúdio
 *    também), task_id = o item do passo 1, publications = [] (sem conta, sem
 *    data: a Agenda pede para programar depois);
 * 3) arquivo sem projeto: o painel "adota" a raiz e os filhos no projeto do
 *    post antes de salvar (adotarArquivoNoProjeto, UPDATE ... WHERE
 *    project_id IS NULL). Aqui igual, com a chave de serviço e o mesmo filtro.
 *
 * Não aprova, não agenda, não publica e não envia ao cliente. Arquivo que já
 * é primary_file_id de um post vivo devolve o existente (ja_existia).
 */

import { z } from 'https://esm.sh/zod@3.23.8';
import type { ToolDefinition } from '../../_shared/mcp-tools.ts';
import type { AuthContext } from '../../_shared/mcp-auth.ts';
import { DataScopeError } from '../../_shared/mcp-auth.ts';
import { dataScopeAllowsClient } from '../../_shared/mcp-security.ts';
import { db } from './aceleriq-read-services.ts';
import { rpcComoPessoa, umaVez } from './mcp-mesas-acoes.ts';
import { createEditorialItem, createEditorialItemSchema } from '../../_shared/mcp-write-services.ts';
import { uuidEstavel } from '../../estudio-arte/modulos/entrega-na-agenda.ts';
import { dataDaAgendaValida, hojeEmSaoPaulo } from '../../estudio-arte/arte-rapida-na-agenda.ts';
import {
  type ArquivoDoCarrossel,
  ordenarComoOPainel,
  rotuloDoEnvio,
  tipoDoPostDoArquivo,
  tituloDoArquivo,
} from './carrossel-de-arquivos.ts';
import { baseDoTitulo } from './base-do-titulo.ts';
import { traduzirErroDaCriacao } from './criar-publicacao-de-aprovado.ts';
import {
  aplicarFormato,
  arquivoPublicavel,
  avisosDoStory,
  escolherFormato,
  FORMATOS_DO_POST,
  type FormatoDoPost,
  formatoInferidoDoArquivo,
  textoDoErroDoAjuste,
  versoesDoPost,
} from './formato-do-post.ts';

export const NOME_POST_DE_ARQUIVO = 'aceleriq_agenda_criar_post_de_arquivo';
const ESCRITA = { readOnlyHint: false, idempotentHint: false, destructiveHint: false, openWorldHint: false };
const UUID = z.string().uuid();

export const postDeArquivoSchema = z.object({
  file_id: UUID,
  data: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'data no formato AAAA-MM-DD'),
  confirmar: z.boolean().optional(),
  idempotency_key: z.string().trim().min(8).max(120).optional(),
  titulo: z.string().trim().min(1).max(200).optional(),
  legenda: z.string().trim().min(1).max(2200).optional(),
  project_id: UUID.optional(),
  substitui_post_id: UUID.optional(),
  criar_outro: z.boolean().optional(),
  // INF-14: formato do post. Ausente: file_type story/reel do arquivo ou o derivado da mídia.
  formato: z.enum(FORMATOS_DO_POST).optional(),
}).strict().refine((v) => v.confirmar !== true || !!v.idempotency_key, {
  message: 'idempotency_key (8 a 120 caracteres) é obrigatória com confirmar=true',
  path: ['idempotency_key'],
});

export type PedidoDePostDeArquivo = z.infer<typeof postDeArquivoSchema>;

type ArquivoLido = ArquivoDoCarrossel & { description?: string | null; extracted_metadata?: Record<string, unknown> | null };

const COLUNAS =
  'id, client_id, project_id, parent_file_id, file_name, file_type, folder, caption, description, mime_type, extension, storage_bucket, storage_path, file_url, status, archived_at, visibility, agency_approval_status, approval_status, locked_at, created_at, extracted_metadata';

// deno-lint-ignore no-explicit-any
type Consulta = any;
type Resultado = { data: unknown; error: { message: string } | null };

export interface DependenciasDoPost {
  /** Chave de serviço: leitura e a adoção do arquivo no projeto. */
  banco: { from(tabela: string): Consulta };
  /** Escrita do post (e o ajuste de formato, INF-14) como a pessoa (auth.uid() = ela). */
  rpc: (nome: 'save_editorial_post' | 'ajustar_formato_publicacao_aprovada', args: Record<string, unknown>, ctx: AuthContext) => Promise<unknown>;
  /** Cria (ou reencontra) o item editorial (tarefa). */
  criarItem: (entrada: Record<string, unknown>, ctx: AuthContext) => Promise<{ id: string; replayed: boolean }>;
  umaVez: typeof umaVez;
  hoje: () => string;
}

async function criarItemPadrao(entrada: Record<string, unknown>, ctx: AuthContext) {
  const parsed = createEditorialItemSchema.parse(entrada);
  const r = await createEditorialItem(parsed, {
    keyId: ctx.keyId,
    origin: ctx.origin,
    correlationId: ctx.correlationId ?? crypto.randomUUID(),
    dataScope: ctx.dataScope,
  });
  return { id: String((r.record as Record<string, unknown>).id), replayed: !!r.replayed };
}

function dependenciasPadrao(): DependenciasDoPost {
  return { banco: db(), rpc: rpcComoPessoa, criarItem: criarItemPadrao, umaVez, hoje: () => hojeEmSaoPaulo() };
}

function lido<T>(r: Resultado, oque: string): T {
  if (r.error) throw new Error(`Não foi possível ler ${oque} agora. Tente de novo.`);
  return r.data as T;
}

const ativo = (f: Pick<ArquivoLido, 'archived_at' | 'status'>) => !f.archived_at && (f.status || 'ready') === 'ready';

/** Sementes estáveis: o mesmo arquivo + item gera sempre a mesma chave do post e da mutação. */
export function sementesDoPost(rootId: string, taskId: string) {
  return { post: `mcp-post-de-arquivo:${rootId}:${taskId}`, mutacao: `mcp-post-de-arquivo-mutacao:${rootId}:${taskId}` };
}

/** Chave do item editorial: arquivo + projeto + data + título (a mesma chamada reencontra o mesmo item). */
export function chaveDoItem(rootId: string, projectId: string, data: string, titulo: string): string {
  let h = 5381;
  const s = `${projectId}|${data}|${titulo}`;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return `mcp-post-de-arquivo:${rootId}:${(h >>> 0).toString(16)}`;
}

type PostVivo = { id: string; title: string; content_type: string; project_id: string };

/** O post que este arquivo substitui: existe, é do mesmo cliente, projeto e formato, e não está agendado. */
async function lerSubstituido(banco: DependenciasDoPost['banco'], postId: string, clientId: string, projectId: string, formatos: readonly string[]) {
  const post = lido<(PostVivo & { client_id: string; archived_at: string | null }) | null>(
    await banco.from('editorial_posts').select('id, title, content_type, project_id, client_id, archived_at').eq('id', postId).maybeSingle(),
    'o post que será substituído',
  );
  if (!post || post.archived_at || post.client_id !== clientId) throw new Error('substitui_post_id: post não encontrado na Agenda deste cliente.');
  if (post.project_id !== projectId || !formatos.includes(post.content_type)) {
    throw new Error('substitui_post_id: o post precisa ser do mesmo projeto e do mesmo formato do arquivo novo.');
  }
  const pubs = lido<Array<{ status: string }> | null>(
    await banco.from('editorial_publications').select('status').eq('post_id', postId),
    'as publicações do post',
  ) ?? [];
  if (pubs.some((p) => p.status !== 'cancelled' && p.status !== 'failed')) {
    throw new Error('O post que será substituído tem publicação planejada, agendada ou publicada. Cancele a publicação antiga antes com aceleriq_cancelar_publicacao e voltar_para_planejado=false (publication_id e expected_version = publication_version; não apaga nada), para os dois não saírem; post já publicado não é substituído.');
  }
  const interno = lido<{ task_id: string | null } | null>(
    await banco.from('editorial_post_internal').select('task_id').eq('post_id', postId).maybeSingle(),
    'a tarefa do post',
  );
  if (!interno) throw new Error('substitui_post_id: este post não tem os dados internos da Agenda.');
  return { post, taskId: interno.task_id };
}

export interface PlanoDoPost {
  root: ArquivoLido;
  cards: ArquivoLido[];
  content_type: FormatoDoPost;
  project_id: string;
  adotar_no_projeto: string[];
  titulo: string;
  legenda: string | null;
  objetivo: string | null;
}

export async function payloadDoPost(plano: PlanoDoPost, taskId: string | null, substitui: string | null = null) {
  const s = sementesDoPost(plano.root.id, taskId ?? `rev:${substitui}`);
  const n = plano.cards.length;
  return {
    id: null,
    idempotency_key: await uuidEstavel(s.post),
    mutation_id: await uuidEstavel(s.mutacao),
    client_id: plano.root.client_id,
    project_id: plano.project_id,
    primary_file_id: plano.root.id,
    title: plano.titulo,
    content_type: plano.content_type,
    objective: plano.objetivo,
    default_caption: plano.legenda,
    production_status: 'ready',
    task_id: taskId,
    responsible_id: null,
    internal_notes: `Criado pelo MCP a partir de Arquivos (${rotuloDoEnvio(n)}). Aprovação, data e publicação seguem pela Agenda.`,
    revision_of_post_id: substitui,
    publications: [],
  };
}

export async function criarPostDeArquivo(
  input: PedidoDePostDeArquivo,
  ctx: AuthContext,
  deps: DependenciasDoPost = dependenciasPadrao(),
): Promise<Record<string, unknown>> {
  const { banco } = deps;
  const root = lido<ArquivoLido | null>(
    await banco.from('files').select(COLUNAS).eq('id', input.file_id).maybeSingle(),
    'o arquivo',
  );
  if (!root) throw new Error('Arquivo não encontrado.');
  if (!dataScopeAllowsClient(ctx.dataScope, root.client_id)) {
    throw new DataScopeError('resource is outside this MCP principal data scope');
  }
  if (root.parent_file_id) {
    throw new Error(`Este arquivo é um card de carrossel. O post nasce da raiz: chame de novo com file_id ${root.parent_file_id}.`);
  }
  if (!ativo(root)) throw new Error('O arquivo está arquivado ou ainda não está pronto. Restaure ou finalize o upload antes.');
  if (!dataDaAgendaValida(input.data, deps.hoje())) throw new Error('Escolha uma data de hoje em diante (AAAA-MM-DD, horário de São Paulo).');

  // Post vivo com esta raiz: devolve o existente, sem duplicar.
  const existentes = lido<Array<{ id: string; version: number; title: string; content_type: string; production_status: string; project_id: string }> | null>(
    await banco.from('editorial_posts')
      .select('id, version, title, content_type, production_status, project_id')
      .eq('primary_file_id', root.id)
      .eq('client_id', root.client_id)
      .is('archived_at', null),
    'os posts da Agenda',
  ) ?? [];
  if (existentes.length) {
    const p = existentes[0];
    // Revisão Codex: file_type só sugere ajuste se o post existente ainda está no formato canônico da mídia.
    const pedido = input.formato ?? formatoInferidoDoArquivo(root, p.content_type);
    return {
      ok: true,
      ja_existia: true,
      simulacao: input.confirmar !== true,
      post: { id: p.id, version: p.version, title: p.title, content_type: p.content_type, production_status: p.production_status },
      post_version: p.version,
      ...(pedido && pedido !== p.content_type
        ? { formato_pendente: pedido, aviso_formato: `O post existente está como ${p.content_type}. aceleriq_criar_publicacao_de_aprovado com content_type ${pedido} ajusta sozinha depois da aprovação.` }
        : {}),
      client_id: root.client_id,
      aviso: 'Este arquivo já é o arquivo principal de um post da Agenda. Nada foi criado.',
      proximo_passo: 'Para mandar ao cliente, use aceleriq_arquivos_enviar_para_aprovacao com a raiz. A data e a publicação seguem pela Agenda.',
    };
  }

  const filhosLidos = lido<ArquivoLido[] | null>(
    await banco.from('files').select(COLUNAS).eq('parent_file_id', root.id),
    'os cards do carrossel',
  ) ?? [];
  // Mesma seleção de buildApprovedMediaAssets: filhos ativos, mesmo cliente/projeto e imagem.
  const filhos = filhosLidos.filter((f) =>
    ativo(f) && f.client_id === root.client_id && (root.project_id == null || f.project_id == null || f.project_id === root.project_id)
  );
  const canonico = tipoDoPostDoArquivo(root, filhos);
  if (!canonico) throw new Error('A Agenda só monta post de imagem (estático ou carrossel) ou de vídeo. Este arquivo não é nenhum dos dois.');
  // INF-14: formato pedido (ou o file_type story/reel do arquivo), se couber na mídia.
  const escolha = escolherFormato(canonico, input.formato, root.file_type);
  const formato = escolha.formato;
  const cards = canonico === 'carousel' ? ordenarComoOPainel(root, filhos.filter((f) => tipoDoPostDoArquivo(f, []) === 'static')) : [root];

  // Projeto: o do arquivo; sem projeto, o pedido (adoção como o painel).
  if (root.project_id && input.project_id && input.project_id !== root.project_id) {
    throw new Error('O arquivo está em outro projeto. A Agenda exige o post no mesmo projeto do arquivo: omita project_id ou mova o arquivo antes.');
  }
  const projectId = root.project_id ?? input.project_id ?? null;
  if (!projectId) throw new Error('O arquivo não tem projeto. Mande project_id (um projeto do mesmo cliente) para o post nascer nele.');
  const projeto = lido<{ id: string; client_id: string; deleted_at: string | null } | null>(
    await banco.from('projects').select('id, client_id, deleted_at').eq('id', projectId).maybeSingle(),
    'o projeto',
  );
  if (!projeto || projeto.deleted_at || projeto.client_id !== root.client_id) {
    throw new Error('Projeto não encontrado para o cliente deste arquivo.');
  }
  const adotar = root.project_id ? [] : [root, ...filhos].filter((f) => !f.project_id).map((f) => f.id);
  // Arquivo já aprovado: o banco usa o caminho de mídia aprovada, que (sem a migração 20261203210100)
  // força o formato pelo arquivo. Então o post nasce no canônico e o ajuste vem na mesma chamada.
  // Arquivo ainda não aprovado: o caminho comum grava o formato pedido direto.
  const ajustaDepois = arquivoPublicavel({ ...root, project_id: projectId } as typeof root) && formato !== canonico;
  const formatoNoSave: FormatoDoPost = ajustaDepois ? canonico : formato;
  const avisosStory = formato === 'story' ? avisosDoStory(root) : [];
  const avisos = [...(escolha.aviso ? [escolha.aviso] : []), ...avisosStory];

  const plano: PlanoDoPost = {
    root,
    cards,
    content_type: formatoNoSave,
    project_id: projectId,
    adotar_no_projeto: adotar,
    titulo: input.titulo || tituloDoArquivo(root.file_name),
    legenda: input.legenda ?? (root.caption?.trim() || null),
    objetivo: root.description?.trim() || null,
  };
  // 03/12/2026: versão nova de post que já existe não vira um segundo post (o cliente recebia tudo de novo).
  const substituido = input.substitui_post_id
    ? await lerSubstituido(banco, input.substitui_post_id, root.client_id, projectId, [canonico, formato])
    : null;
  if (!substituido && input.criar_outro !== true) {
    const vivos = lido<PostVivo[] | null>(
      await banco.from('editorial_posts').select('id, title, content_type, project_id').eq('client_id', root.client_id).is('archived_at', null)
        .order('created_at', { ascending: false }).limit(500),
      'os posts da Agenda',
    ) ?? [];
    const base = baseDoTitulo(plano.titulo);
    const igual = base.length >= 8 ? vivos.find((p) => baseDoTitulo(p.title) === base) : undefined;
    if (igual) {
      throw new Error(`Já existe na Agenda o post "${igual.title}" (${igual.id}). Se este arquivo é a versão nova dele, chame de novo com substitui_post_id="${igual.id}": o post novo toma o lugar do antigo na mesma tarefa. Só use criar_outro=true se for mesmo outro conteúdo.`);
    }
  }
  const resumo = {
    file_id: root.id,
    client_id: root.client_id,
    project_id: projectId,
    data: input.data,
    content_type: formato,
    cards: cards.length,
    rotulo: rotuloDoEnvio(cards.length),
    titulo: plano.titulo,
    legenda: plano.legenda,
    production_status: 'ready',
    ...(substituido ? { substitui_post_id: substituido.post.id } : {}),
    ...(adotar.length ? { adota_no_projeto: adotar } : {}),
    ...(avisos.length ? { avisos } : {}),
  };

  if (input.confirmar !== true) {
    return {
      ok: true,
      simulacao: true,
      ja_existia: false,
      plano: {
        ...resumo,
        passos: [
          ...(adotar.length ? ['Arquivos sem projeto entram no projeto do post (como o painel faz ao escolher a mídia).'] : []),
          substituido
            ? `Post novo como revisão de "${substituido.post.title}", na mesma tarefa e na data dela.`
            : `Item editorial (tarefa) na data ${input.data}, formato ${formatoNoSave}.`,
          'Post da Agenda pronto (production_status ready) com este arquivo como principal, sem publicação e sem data.',
          ...(ajustaDepois ? [`Arquivo já aprovado: o post nasce como ${canonico} e é ajustado para ${formato} na mesma chamada (versão lida do banco).`] : []),
        ],
      },
      aviso: 'Simulação: nada foi escrito. Para criar, chame de novo com confirmar=true e uma idempotency_key. Não aprova, não agenda e não publica.',
    };
  }

  // Replay só de chamada confirmada (escopo com confirmar: true): a simulação também é auditada com a chave.
  return await deps.umaVez(NOME_POST_DE_ARQUIVO, ctx, input.idempotency_key!, async () => {
    if (ctx.resultRefHolder) ctx.resultRefHolder.value = `files:${root.id}`;
    if (adotar.length) {
      const r: Resultado = await banco.from('files').update({ project_id: projectId }).in('id', adotar).is('project_id', null)
        .eq('client_id', root.client_id).select('id');
      if (r.error) {
        throw new Error(`O arquivo não pôde entrar no projeto (${r.error.message.slice(0, 160)}). Se ele já está em aprovação, retire antes com aceleriq_workspace_retirar_aprovacao ou vincule o projeto em Arquivos.`);
      }
    }
    const item = substituido ? { id: substituido.taskId, replayed: true } : await deps.criarItem({
      client_id: root.client_id,
      project_id: projectId,
      title: plano.titulo,
      description: `Post de Arquivos (${rotuloDoEnvio(cards.length)}): ${root.file_name}. Criado pelo MCP; a aprovação, a data e a publicação seguem pela Agenda.`.slice(0, 3500),
      format: formatoNoSave,
      due_date: input.data,
      priority: 'medium',
      idempotency_key: chaveDoItem(root.id, projectId, input.data, plano.titulo),
    }, ctx);
    const payload = await payloadDoPost(plano, item.id, substituido ? substituido.post.id : null);
    let salvo: unknown;
    try {
      salvo = await deps.rpc('save_editorial_post', { p_payload: payload, p_expected_version: null }, ctx);
    } catch (e) {
      if (e instanceof Error && /^mesa:(dono_da_chave|exige_oauth|configuracao)\s/.test(e.message)) throw e;
      throw new Error(`mesa:rpc_recusada ${traduzirErroDaCriacao(e)} ${substituido ? '' : `O item editorial ${item.id} ficou criado; repetir com a mesma entrada reaproveita o item.`}`);
    }
    const postId = String((salvo as { post_id?: string } | null)?.post_id || '');
    // INF-14: versão e formato relidos; formato diferente do pedido em post aprovado é ajustado agora.
    let versoes = postId ? await versoesDoPost(banco, postId) : null;
    let formatoPendente: FormatoDoPost | null = null;
    let avisoFormato: string | null = null;
    let ajuste: Record<string, unknown> | null = null;
    if (postId && versoes?.content_type && versoes.content_type !== formato) {
      if (ajustaDepois) {
        try {
          const a = await aplicarFormato(banco, deps.rpc as never, ctx, postId, formato);
          ajuste = { formato_antes: a.formato_antes, formato: a.formato };
          versoes = await versoesDoPost(banco, postId);
        } catch (e) {
          if (e instanceof Error && /^mesa:(dono_da_chave|exige_oauth|configuracao)\s/.test(e.message)) throw e;
          formatoPendente = formato;
          avisoFormato = `O post foi criado como ${versoes.content_type}, mas o ajuste para ${formato} não passou agora (${textoDoErroDoAjuste(e)}). aceleriq_criar_publicacao_de_aprovado com content_type ${formato} ajusta antes de criar a publicação.`;
        }
      } else {
        formatoPendente = formato;
        avisoFormato = `O post ficou como ${versoes.content_type}. Depois da aprovação, aceleriq_criar_publicacao_de_aprovado com content_type ${formato} ajusta antes de criar a publicação.`;
      }
    }
    return {
      ref: postId ? `editorial_posts:${postId}` : `tasks:${item.id}`,
      resultado: {
        ja_existia: false,
        simulacao: false,
        post_id: postId || null,
        task_id: item.id,
        item_reaproveitado: item.replayed,
        ...resumo,
        post_version: versoes?.post_version ?? (salvo as { version?: number } | null)?.version ?? null,
        ...(ajuste ? { formato_ajustado: ajuste } : {}),
        ...(formatoPendente ? { formato_pendente: formatoPendente, aviso_formato: avisoFormato } : {}),
        observacao: 'Nada foi aprovado, agendado, publicado ou enviado ao cliente.',
        proximo_passo: `Para o cliente aprovar, chame aceleriq_arquivos_enviar_para_aprovacao com file_id ${root.id}. A data de publicação é programada pela Agenda depois da aprovação.`,
      },
    };
  }, { file_id: root.id, confirmar: true });
}

function erroDeEntrada(e: z.ZodError): Error {
  return new Error(`Invalid input: ${e.issues.map((i) => `${i.path.join('.') || 'entrada'}: ${i.message}`).join('; ')}`);
}

const tool: ToolDefinition = {
  name: NOME_POST_DE_ARQUIVO,
  title: 'Agenda: criar post a partir de arquivo',
  description:
    'Cria o post da Agenda a partir de arquivo já subido em Arquivos: um arquivo (estático ou vídeo) ou um carrossel (a raiz com os cards; agrupe antes com aceleriq_arquivos_agrupar_carrossel). Igual ao painel: item editorial (tarefa) na data pedida e post pronto com o arquivo como principal, formato derivado do arquivo (static, carousel ou video), título e legenda da raiz (ou os pedidos), sem publicação e sem data de postagem. file_id tem que ser a raiz (card de carrossel é recusado apontando a raiz). data AAAA-MM-DD, de hoje em diante. Arquivo sem projeto precisa de project_id do mesmo cliente. Se o arquivo já é o principal de um post vivo, devolve o existente (ja_existia true). VERSÃO NOVA de um post que já existe: mande substitui_post_id (o novo toma o lugar do antigo, na mesma tarefa); sem isso, título igual fora o (v2) é recusado. criar_outro=true só quando é mesmo outro conteúdo. Peça que o cliente já aprovou só volta para aprovação quando houve pedido de mudança. Sem confirmar é simulação; confirmar=true cria e exige idempotency_key. Não aprova, não agenda, não publica e não envia ao cliente. Exige editorial:write e o cliente no escopo. STORY/REEL (2.53.0): formato opcional (static, carousel, video, reel, story); sem ele, file_type story ou reel do arquivo vale como pedido. Imagem única aceita static ou story; vídeo aceita video, reel ou story; carrossel só carousel. Arquivo ainda não aprovado nasce no formato pedido; arquivo já aprovado nasce no formato da mídia e é ajustado na mesma chamada. Se o ajuste não couber agora, volta formato_pendente e aceleriq_criar_publicacao_de_aprovado (content_type) ajusta antes de criar a publicação: você nunca precisa chamar aceleriq_ajustar_formato_publicacao nem saber versão. Devolve post_version (editorial_posts.version). Story: avisos de 9:16 (1080x1920) e de imagem que não é JPEG (a Meta só publica JPEG). Stickers de enquete, pergunta, link ou local NÃO são publicados pela API da Meta ("Publishing stickers (i.e., link, poll, location) is not supported"; só marcação de pessoas): sticker só pelo app.',
  scopes: ['editorial:write'],
  annotations: ESCRITA,
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['file_id', 'data'],
    properties: {
      file_id: { type: 'string', format: 'uuid', description: 'Raiz em public.files (arquivo único ou capa do carrossel).' },
      data: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', description: 'Data do item editorial (AAAA-MM-DD), de hoje em diante.' },
      confirmar: { type: 'boolean', description: 'true cria; ausente ou false só simula.' },
      idempotency_key: { type: 'string', minLength: 8, maxLength: 120, description: 'Obrigatória com confirmar=true. Repetir não cria de novo.' },
      titulo: { type: 'string', maxLength: 200, description: 'Opcional. Padrão: nome da raiz sem sufixo e sem extensão.' },
      legenda: { type: 'string', maxLength: 2200, description: 'Opcional. Padrão: a legenda (caption) da raiz.' },
      substitui_post_id: { type: 'string', format: 'uuid', description: 'O post antigo que este arquivo substitui (mesmo cliente, projeto e formato, sem publicação ativa).' },
      criar_outro: { type: 'boolean', description: 'true só quando é outro conteúdo, apesar do título parecido.' },
      project_id: { type: 'string', format: 'uuid', description: 'Opcional. Padrão: o projeto do arquivo; obrigatório se o arquivo não tem projeto.' },
      formato: { type: 'string', enum: [...FORMATOS_DO_POST], description: 'Opcional. static, carousel, video, reel ou story. Ausente: file_type story/reel do arquivo, senão o da mídia.' },
    },
  },
  handler: async (input, ctx) => {
    const parsed = postDeArquivoSchema.safeParse(input ?? {});
    if (!parsed.success) throw erroDeEntrada(parsed.error);
    return await criarPostDeArquivo(parsed.data, ctx);
  },
};

export const FERRAMENTA_DE_POST_DE_ARQUIVO: readonly ToolDefinition[] = [tool];
