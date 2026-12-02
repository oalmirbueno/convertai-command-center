/**
 * MCP 2.51.0 (02/12/2026): aceleriq_aprovacoes_recentes_por_post. Só leitura.
 *
 * Pedido do Ritmo: saber quais posts o cliente aprovou nas últimas N horas e
 * que ainda esperam agenda, para não varrer o calendário inteiro.
 *
 * Um post entra quando TODAS valem:
 *   1. o arquivo raiz vigente (primary_file_id de um post não arquivado) tem a
 *      aprovação do cliente em vigor: a mesma regra de aprovadoPeloCliente
 *      (raiz, não arquivada, pronta, aprovada pela agência, travada,
 *      approval_status 'approved' com client_decided_at);
 *   2. a ÚLTIMA decisão registrada para esse arquivo dentro da janela é uma
 *      aprovação (file_approval_events.event_type = 'client_approved'). Se depois
 *      dela veio reprovação, retirada ou outra forma de aprovação, não conta:
 *      aprovação antiga não vira aprovação nova;
 *   3. o post não tem publicação agendada, publicada, com falha ou só cancelada,
 *      e o arquivo não está na fila de agendamento automático. Cancelar uma
 *      publicação não devolve o post a esta lista como se fosse aprovação nova.
 *
 * A janela é em horas corridas a partir de agora: instante absoluto, igual em
 * UTC e em Brasília. A resposta traz os dois para ninguém refazer a conta.
 *
 * Só lê (chave de serviço, sempre com client_id no filtro). Não grava evento,
 * não notifica, não agenda. Não devolve nome ou caminho de arquivo, legenda,
 * anexo, link, feedback do cliente nem nota interna: esses campos nem são lidos.
 */

import { z } from 'https://esm.sh/zod@3.23.8';
import type { ToolDefinition } from '../../_shared/mcp-tools.ts';
import { assertClientAccess, type AuthContext } from '../../_shared/mcp-auth.ts';
import { partesNoFuso } from '../../estudio-arte/modulos/entrega-na-agenda.ts';
import { compactPublication, db, pageMeta, type CompactPublication } from './aceleriq-read-services.ts';
import { aprovadoPeloCliente, type ArquivoDaAprovacao } from './criar-publicacao-de-aprovado.ts';
import { ErroDaFerramenta } from './robustez.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LEITURA = { readOnlyHint: true, idempotentHint: true, destructiveHint: false, openWorldHint: false };

export const HORAS_PADRAO = 24;
export const HORAS_MAXIMAS = 168;
export const LIMITE_PADRAO = 25;
export const LIMITE_MAXIMO = 100;
/** Acima disto a janela é grande demais para uma leitura só. */
export const TETO_DE_EVENTOS = 2000;

/** A aprovação que conta por padrão: a do cliente, no painel. */
export const EVENTO_DO_CLIENTE = 'client_approved';
/** A aprovação registrada pela equipe (combinada fora do painel). Só entra quando pedida. */
export const EVENTO_REGISTRADO_PELA_EQUIPE = 'client_approved_offline';
/** Toda decisão que muda a situação da aprovação: a última delas é a que vale. */
export const EVENTOS_DE_DECISAO = [EVENTO_DO_CLIENTE, EVENTO_REGISTRADO_PELA_EQUIPE, 'client_rejected', 'approval_withdrawn'] as const;

export const ORDEM = 'approved_at desc, post_id asc';

const schema = z.object({
  client_id: z.string().regex(UUID),
  project_id: z.string().regex(UUID).optional(),
  horas: z.number().int().min(1).max(HORAS_MAXIMAS).optional(),
  incluir_registradas_pela_equipe: z.boolean().optional(),
  limit: z.number().int().min(1).max(LIMITE_MAXIMO).optional(),
  offset: z.number().int().min(0).optional(),
}).strict();

// ------------------------------------------------------------------ tipos lidos

export type EventoDeDecisao = { file_id: string; event_type: string; created_at: string };
export type ArquivoRaiz = ArquivoDaAprovacao & { client_id: string };
export type PostDaAprovacao = {
  id: string;
  project_id: string | null;
  primary_file_id: string | null;
  title: string | null;
  content_type: string | null;
  production_status: string | null;
};
export type PublicacaoDoPost = { id: string; post_id: string; status: string; scheduled_at: string | null; published_at: string | null };

export type MotivoFora =
  | 'aprovacao_nao_vigente'
  | 'decisao_posterior'
  | 'sem_post_ativo'
  | 'publicada'
  | 'agendada'
  | 'em_processamento'
  | 'com_falha'
  | 'so_cancelada'
  | 'estado_desconhecido';

export const EXPLICACAO_DOS_MOTIVOS: Record<MotivoFora, string> = {
  aprovacao_nao_vigente: 'O arquivo teve aprovação na janela, mas hoje não está aprovado pelo cliente (arquivado, destravado ou fora da regra de aprovação).',
  decisao_posterior: 'Depois da aprovação veio outra decisão para o mesmo arquivo (reprovação, retirada ou aprovação de outro tipo).',
  sem_post_ativo: 'O arquivo aprovado não é o arquivo principal de um post ativo da Agenda (documento, ou post arquivado).',
  publicada: 'O post já tem publicação publicada.',
  agendada: 'O post já tem publicação agendada.',
  em_processamento: 'O arquivo está na fila de agendamento automático.',
  com_falha: 'O post tem publicação que falhou: precisa de gente, não de agenda nova.',
  so_cancelada: 'O post só tem publicação cancelada: reabrir é ação humana na Agenda.',
  estado_desconhecido: 'O post tem publicação num estado que esta leitura não conhece; ficou de fora por segurança.',
};

export type AprovacaoRecente = {
  post_id: string;
  title: string;
  content_type: string | null;
  production_status: string | null;
  project_id: string | null;
  root_file_id: string;
  approval_status: 'approved';
  approval_event: string;
  approved_at: string;
  approved_at_brt: string;
  publications: CompactPublication[];
};

// ------------------------------------------------------------------ regras puras

const doisDigitos = (n: number) => String(n).padStart(2, '0');

/** O instante no fuso da Agenda (Brasília), com o deslocamento escrito: "2026-12-02T10:00:00-03:00". */
export function instanteEmBrasilia(ms: number): string {
  const p = partesNoFuso(new Date(ms));
  const [a, m, d] = p.dia.split('-').map(Number);
  const [hh, mm] = p.hora.split(':').map(Number);
  const minutoUtc = Math.floor(ms / 60_000) * 60_000;
  const desloc = Math.round((Date.UTC(a, m - 1, d, hh, mm) - minutoUtc) / 60_000);
  const abs = Math.abs(desloc);
  const segundos = doisDigitos(new Date(ms).getUTCSeconds());
  return `${p.dia}T${p.hora}:${segundos}${desloc < 0 ? '-' : '+'}${doisDigitos(Math.floor(abs / 60))}:${doisDigitos(abs % 60)}`;
}

/** A janela das últimas N horas: instantes absolutos, escritos em UTC e em Brasília. */
export function janelaDasUltimasHoras(agoraMs: number, horas: number) {
  const desdeMs = agoraMs - horas * 3_600_000;
  return {
    horas,
    desde_utc: new Date(desdeMs).toISOString(),
    ate_utc: new Date(agoraMs).toISOString(),
    desde_brt: instanteEmBrasilia(desdeMs),
    ate_brt: instanteEmBrasilia(agoraMs),
    fuso: 'America/Sao_Paulo',
  };
}

/** Por que o post fica de fora pelas publicações (null = pode entrar). A ordem é do mais definitivo ao menos. */
export function bloqueioDasPublicacoes(pubs: PublicacaoDoPost[], naFila: boolean): MotivoFora | null {
  if (pubs.some((p) => p.status === 'published' || !!p.published_at)) return 'publicada';
  if (pubs.some((p) => p.status === 'scheduled')) return 'agendada';
  if (naFila) return 'em_processamento';
  if (pubs.some((p) => p.status === 'failed')) return 'com_falha';
  if (pubs.some((p) => p.status !== 'planned' && p.status !== 'cancelled')) return 'estado_desconhecido';
  if (pubs.length > 0 && pubs.every((p) => p.status === 'cancelled')) return 'so_cancelada';
  return null;
}

export type DadosDasAprovacoes = {
  /** Decisões da janela, de qualquer tipo de EVENTOS_DE_DECISAO. */
  eventos: EventoDeDecisao[];
  arquivos: ArquivoRaiz[];
  posts: PostDaAprovacao[];
  publicacoes: PublicacaoDoPost[];
  /** Arquivos com linha pendente na fila de agendamento automático. */
  arquivosNaFila: string[];
  /** Tipos de evento que contam como aprovação nesta chamada. */
  aceitos: readonly string[];
};

const zeroFora = (): Record<MotivoFora, number> => ({
  aprovacao_nao_vigente: 0, decisao_posterior: 0, sem_post_ativo: 0, publicada: 0, agendada: 0,
  em_processamento: 0, com_falha: 0, so_cancelada: 0, estado_desconhecido: 0,
});

/** A última decisão de cada arquivo na janela (a mais nova ganha; empate, a ordem de chegada). */
export function ultimaDecisaoPorArquivo(eventos: EventoDeDecisao[]): Map<string, EventoDeDecisao> {
  const saida = new Map<string, EventoDeDecisao>();
  for (const e of eventos) {
    if (!e || !e.file_id || !Number.isFinite(Date.parse(e.created_at))) continue;
    const atual = saida.get(e.file_id);
    if (!atual || Date.parse(e.created_at) > Date.parse(atual.created_at)) saida.set(e.file_id, e);
  }
  return saida;
}

/**
 * Do que foi lido para a lista final, já na ordem (aprovação mais nova primeiro,
 * depois post_id), com a conta do que ficou de fora e por quê. Não pagina.
 */
export function selecionarAprovacoes(d: DadosDasAprovacoes): { itens: AprovacaoRecente[]; fora: Record<MotivoFora, number> } {
  const fora = zeroFora();
  const arquivoPorId = new Map(d.arquivos.map((f) => [String(f.id), f]));
  const postsPorArquivo = new Map<string, PostDaAprovacao[]>();
  for (const p of d.posts) {
    if (!p.primary_file_id) continue;
    const k = String(p.primary_file_id);
    postsPorArquivo.set(k, [...(postsPorArquivo.get(k) ?? []), p]);
  }
  const pubsPorPost = new Map<string, PublicacaoDoPost[]>();
  for (const pub of d.publicacoes) {
    const k = String(pub.post_id);
    pubsPorPost.set(k, [...(pubsPorPost.get(k) ?? []), pub]);
  }
  const naFila = new Set(d.arquivosNaFila.map(String));

  const itens: AprovacaoRecente[] = [];
  for (const [fileId, evento] of ultimaDecisaoPorArquivo(d.eventos)) {
    const teveAprovacaoAceita = d.eventos.some((e) => e.file_id === fileId && d.aceitos.includes(e.event_type));
    if (!d.aceitos.includes(evento.event_type)) {
      // Só conta como "ficou de fora" quem chegou a ter uma aprovação aceita na janela.
      if (teveAprovacaoAceita) fora.decisao_posterior++;
      continue;
    }
    const arquivo = arquivoPorId.get(fileId) ?? null;
    if (!aprovadoPeloCliente(arquivo)) {
      fora.aprovacao_nao_vigente++;
      continue;
    }
    const posts = postsPorArquivo.get(fileId) ?? [];
    if (!posts.length) {
      fora.sem_post_ativo++;
      continue;
    }
    const aprovadoMs = Date.parse(evento.created_at);
    for (const post of posts) {
      const pubs = pubsPorPost.get(String(post.id)) ?? [];
      const bloqueio = bloqueioDasPublicacoes(pubs, naFila.has(fileId));
      if (bloqueio) {
        fora[bloqueio]++;
        continue;
      }
      itens.push({
        post_id: String(post.id),
        title: String(post.title ?? ''),
        content_type: post.content_type ?? null,
        production_status: post.production_status ?? null,
        project_id: post.project_id ?? null,
        root_file_id: fileId,
        approval_status: 'approved',
        approval_event: evento.event_type,
        approved_at: new Date(aprovadoMs).toISOString(),
        approved_at_brt: instanteEmBrasilia(aprovadoMs),
        // Cancelada não aparece: sobram só as planejadas (sem agenda confirmada).
        publications: pubs.filter((p) => p.status === 'planned').map(compactPublication),
      });
    }
  }
  itens.sort((a, b) => Date.parse(b.approved_at) - Date.parse(a.approved_at) || a.post_id.localeCompare(b.post_id));
  return { itens, fora };
}

// ------------------------------------------------------------------ banco (o teste troca a porta)

export type PortaDasAprovacoes = {
  agora(): number;
  /** O projeto é deste cliente e está ativo? */
  projetoDoCliente(clientId: string, projectId: string): Promise<boolean>;
  eventos(a: { clientId: string; desdeIso: string; ateIso: string; tipos: readonly string[]; teto: number }): Promise<EventoDeDecisao[]>;
  arquivos(clientId: string, ids: string[]): Promise<ArquivoRaiz[]>;
  posts(clientId: string, fileIds: string[], projectId: string | null): Promise<PostDaAprovacao[]>;
  publicacoes(clientId: string, postIds: string[]): Promise<PublicacaoDoPost[]>;
  arquivosNaFila(clientId: string, fileIds: string[]): Promise<string[]>;
};

type Resposta = { data: unknown; error: { message?: string } | null };

function indisponivel(oQue: string): ErroDaFerramenta {
  return new ErroDaFerramenta('leitura_indisponivel', `Não foi possível ler ${oQue} agora.`, 'Tente de novo em instantes.', true);
}

async function linhas<T>(consulta: PromiseLike<Resposta>, oQue: string): Promise<T[]> {
  const r = await consulta;
  if (r.error) throw indisponivel(oQue);
  return (r.data ?? []) as T[];
}

const LOTE = 100;
const PAGINA = 1000;

/** Lê por lotes de ids e por páginas dentro de cada lote (nenhum teto silencioso de linhas). */
async function porLotes<T>(ids: string[], oQue: string, consultar: (lote: string[], de: number, ate: number) => PromiseLike<Resposta>): Promise<T[]> {
  const saida: T[] = [];
  for (let i = 0; i < ids.length; i += LOTE) {
    const lote = ids.slice(i, i + LOTE);
    for (let de = 0; ; de += PAGINA) {
      const pagina = await linhas<T>(consultar(lote, de, de + PAGINA - 1), oQue);
      saida.push(...pagina);
      if (pagina.length < PAGINA) break;
    }
  }
  return saida;
}

export function portaDoBanco(): PortaDasAprovacoes {
  return {
    agora: () => Date.now(),
    async projetoDoCliente(clientId, projectId) {
      const achados = await linhas<{ id: string }>(
        db().from('projects').select('id').eq('id', projectId).eq('client_id', clientId).is('deleted_at', null).limit(1),
        'o projeto',
      );
      return achados.length > 0;
    },
    async eventos({ clientId, desdeIso, ateIso, tipos, teto }) {
      const saida: EventoDeDecisao[] = [];
      for (let de = 0; ; de += PAGINA) {
        const pagina = await linhas<EventoDeDecisao>(
          db().from('file_approval_events')
            .select('file_id, event_type, created_at')
            .eq('client_id', clientId)
            .in('event_type', [...tipos])
            .gte('created_at', desdeIso)
            .lte('created_at', ateIso)
            .order('created_at', { ascending: false })
            .order('id', { ascending: false })
            .range(de, de + PAGINA - 1),
          'as aprovações',
        );
        saida.push(...pagina);
        if (saida.length > teto) {
          throw new ErroDaFerramenta('janela_grande', `Há mais de ${teto} decisões de aprovação nesta janela.`, 'Peça menos horas.');
        }
        if (pagina.length < PAGINA) break;
      }
      return saida;
    },
    arquivos: (clientId, ids) => porLotes<ArquivoRaiz>(ids, 'os arquivos aprovados', (lote, de, ate) =>
      db().from('files')
        .select('id, client_id, parent_file_id, archived_at, status, agency_approval_status, locked_at, visibility, approval_status, client_decided_at')
        .in('id', lote).eq('client_id', clientId)
        .order('id', { ascending: true }).range(de, ate)),
    posts: (clientId, fileIds, projectId) => porLotes<PostDaAprovacao>(fileIds, 'os posts da Agenda', (lote, de, ate) => {
      let q = db().from('editorial_posts')
        .select('id, project_id, primary_file_id, title, content_type, production_status')
        .eq('client_id', clientId).is('archived_at', null).in('primary_file_id', lote);
      if (projectId) q = q.eq('project_id', projectId);
      return q.order('id', { ascending: true }).range(de, ate);
    }),
    publicacoes: (clientId, postIds) => porLotes<PublicacaoDoPost>(postIds, 'as publicações', (lote, de, ate) =>
      db().from('editorial_publications')
        .select('id, post_id, status, scheduled_at, published_at')
        .eq('client_id', clientId).in('post_id', lote)
        .order('id', { ascending: true }).range(de, ate)),
    async arquivosNaFila(clientId, fileIds) {
      const naFila = await porLotes<{ file_id: string }>(fileIds, 'a fila de agendamento', (lote, de, ate) =>
        db().from('mesa_agendamento_fila')
          .select('file_id')
          .eq('client_id', clientId).in('file_id', lote).is('processado_em', null)
          .order('file_id', { ascending: true }).range(de, ate));
      return naFila.map((l) => String(l.file_id));
    },
  };
}

// ------------------------------------------------------------------ handler

export async function aprovacoesRecentesPorPost(input: unknown, ctx: AuthContext, porta: PortaDasAprovacoes = portaDoBanco()) {
  const p = schema.safeParse(input ?? {});
  if (!p.success) {
    throw new ErroDaFerramenta(
      'entrada_invalida',
      p.error.issues.map((i) => `${i.path.join('.') || 'entrada'}: ${i.message}`).join('; '),
      `Campos: client_id (obrigatório), horas (1 a ${HORAS_MAXIMAS}), project_id, incluir_registradas_pela_equipe, limit (1 a ${LIMITE_MAXIMO}), offset.`,
    );
  }
  const d = p.data;
  // Fronteira do cliente antes de qualquer leitura.
  assertClientAccess(ctx, d.client_id);
  if (d.project_id && !(await porta.projetoDoCliente(d.client_id, d.project_id))) {
    throw new Error('project_id does not belong to client_id or is unavailable');
  }

  const horas = d.horas ?? HORAS_PADRAO;
  const limit = d.limit ?? LIMITE_PADRAO;
  const offset = d.offset ?? 0;
  const comEquipe = d.incluir_registradas_pela_equipe === true;
  const aceitos = comEquipe ? [EVENTO_DO_CLIENTE, EVENTO_REGISTRADO_PELA_EQUIPE] : [EVENTO_DO_CLIENTE];
  const agora = porta.agora();
  const janela = janelaDasUltimasHoras(agora, horas);

  // Todas as decisões da janela: a aprovação só vale se for a última do arquivo.
  const eventos = await porta.eventos({ clientId: d.client_id, desdeIso: janela.desde_utc, ateIso: janela.ate_utc, tipos: EVENTOS_DE_DECISAO, teto: TETO_DE_EVENTOS });
  const candidatos = [...ultimaDecisaoPorArquivo(eventos)].filter(([, e]) => aceitos.includes(e.event_type)).map(([fileId]) => fileId);

  const arquivos = candidatos.length ? await porta.arquivos(d.client_id, candidatos) : [];
  const aprovados = arquivos.filter((f) => f.client_id === d.client_id && aprovadoPeloCliente(f)).map((f) => String(f.id));
  const posts = aprovados.length ? await porta.posts(d.client_id, aprovados, d.project_id ?? null) : [];
  const arquivosComPost = [...new Set(posts.map((x) => String(x.primary_file_id)))];
  const [publicacoes, arquivosNaFila] = posts.length
    ? await Promise.all([
      porta.publicacoes(d.client_id, posts.map((x) => String(x.id))),
      porta.arquivosNaFila(d.client_id, arquivosComPost),
    ])
    : [[], []];

  const { itens, fora } = selecionarAprovacoes({
    eventos,
    arquivos: arquivos.filter((f) => f.client_id === d.client_id),
    posts,
    publicacoes,
    arquivosNaFila,
    aceitos,
  });
  const foraComMotivo = Object.fromEntries(
    (Object.keys(fora) as MotivoFora[]).filter((m) => fora[m] > 0).map((m): [string, { quantos: number; por_que: string }] => [m, { quantos: fora[m], por_que: EXPLICACAO_DOS_MOTIVOS[m] }]),
  );

  return {
    items: itens.slice(offset, offset + limit),
    ...pageMeta(itens.length, limit, offset),
    order: ORDEM,
    window: janela,
    filters: {
      client_id: d.client_id,
      project_id: d.project_id ?? null,
      horas,
      incluir_registradas_pela_equipe: comEquipe,
    },
    fora_da_lista: foraComMotivo,
    semantics: {
      approval: 'files.approval_status = approved on the active post root file, and the latest decision event of that file inside the window is an accepted approval',
      accepted_events: aceitos,
      excludes: ['archived_posts', 'scheduled', 'published', 'failed', 'only_cancelled', 'queued_for_auto_scheduling'],
      window: 'last N hours from now; absolute instants, same in UTC and America/Sao_Paulo',
      media: 'none',
      writes: 'none',
    },
  };
}

export const FERRAMENTA_DAS_APROVACOES_RECENTES: readonly ToolDefinition[] = [
  {
    name: 'aceleriq_aprovacoes_recentes_por_post',
    title: 'Agenda: aprovações recentes do cliente, por post',
    description:
      `Só leitura. Os posts da Agenda de um cliente (client_id) que o cliente aprovou nas últimas horas (horas, 1 a ${HORAS_MAXIMAS}, padrão ${HORAS_PADRAO}) e que ainda esperam agenda. Entra o post ativo cujo arquivo raiz está hoje aprovado pelo cliente e cuja última decisão na janela é a aprovação no painel (evento client_approved); incluir_registradas_pela_equipe=true aceita também a aprovação registrada pela equipe (client_approved_offline). Fica de fora o post com publicação agendada, publicada, com falha ou só cancelada, e o arquivo que está na fila de agendamento automático. Aprovação antiga não volta: se depois dela veio reprovação ou retirada, ou se a publicação foi cancelada, o post não reaparece como aprovação nova. A janela são horas corridas até agora (instante absoluto), devolvida em UTC e em Brasília (window). Cada item: post_id, title, content_type, production_status, project_id, root_file_id, approval_status, approval_event, approved_at (UTC), approved_at_brt e publications (só as planejadas: id, status, scheduled_at, published_at). Ordem fixa: aprovação mais nova primeiro, depois post_id. Paginação por limit (até ${LIMITE_MAXIMO}, padrão ${LIMITE_PADRAO}) e offset, com total, has_more e next_offset. fora_da_lista diz quantos ficaram de fora e por quê. Não devolve arquivo, anexo, link, legenda, feedback nem nota interna. Não grava evento, não notifica, não agenda: para agendar, aceleriq_criar_publicacao_de_aprovado e depois aceleriq_reagendar_publicacao.`,
    scopes: ['editorial:read'],
    annotations: LEITURA,
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['client_id'],
      properties: {
        client_id: { type: 'string', format: 'uuid', description: 'Cliente obrigatório. O servidor aplica o escopo de dados da credencial.' },
        horas: { type: 'integer', minimum: 1, maximum: HORAS_MAXIMAS, default: HORAS_PADRAO, description: 'Tamanho da janela, em horas corridas até agora.' },
        project_id: { type: 'string', format: 'uuid', description: 'Só os posts deste projeto do cliente.' },
        incluir_registradas_pela_equipe: { type: 'boolean', description: 'Padrão false. True aceita também a aprovação registrada pela equipe (client_approved_offline).' },
        limit: { type: 'integer', minimum: 1, maximum: LIMITE_MAXIMO, default: LIMITE_PADRAO },
        offset: { type: 'integer', minimum: 0, default: 0 },
      },
    },
    handler: (input, ctx) => aprovacoesRecentesPorPost(input, ctx),
  },
];
