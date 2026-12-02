/**
 * MCP 2.52.0 (02/12/2026): aceleriq_editar_rascunho_editorial.
 *
 * Caso real: um post avulso de Arquivos (sem trabalho do Estúdio e sem
 * publicação) aparece na Simulação da aba Redes sem data, e a equipe precisa
 * revisar título, legenda e a data planejada do MESMO post antes de mostrar a
 * alguém. editorial_posts.default_caption e editorial_publications (mesmo
 * planned) são lidos pelo cliente no portal; então o rascunho NÃO mora neles.
 *
 * Onde mora: colunas privadas de editorial_post_internal (só a equipe lê),
 * migration 20261202170302. Quem escreve é a RPC editar_rascunho_editorial,
 * como a PESSOA conectada (auth.uid(), equipe com o cliente na carteira),
 * com as travas e as recusas dentro da mesma transação.
 *
 * O que esta tool NÃO faz, nunca: criar post (o id é o mesmo), criar
 * publicação (nem planned), inventar trabalho do Estúdio, mexer em
 * editorial_posts, pedir aprovação, agendar, publicar ou avisar o cliente.
 * A grade de Redes projeta o rascunho por cima (mesa-instagram, com as regras
 * de _shared/rascunho-editorial.ts) só enquanto o post ainda é interno.
 */

import { z } from 'https://esm.sh/zod@3.23.8';
import type { ToolDefinition } from '../../_shared/mcp-tools.ts';
import type { AuthContext } from '../../_shared/mcp-auth.ts';
import { DataScopeError } from '../../_shared/mcp-auth.ts';
import { dataScopeAllowsClient } from '../../_shared/mcp-security.ts';
import {
  type ArquivoDoRascunho,
  type FatosDoPost,
  motivoDoFechamento,
  type RascunhoLido,
} from '../../_shared/rascunho-editorial.ts';
import { instanteComFuso, LIMITE_DA_LEGENDA_DO_RASCUNHO, LIMITE_DO_TITULO } from './rascunho-editorial-entrada.ts';
import { db } from './aceleriq-read-services.ts';
import { rpcComoPessoa, umaVez } from './mcp-mesas-acoes.ts';
import { ehRpcAusente } from './audio-instagram-regras.ts';
import { ErroDaFerramenta } from './robustez.ts';

export const NOME_RASCUNHO = 'aceleriq_editar_rascunho_editorial';
const ESCRITA = { readOnlyHint: false, idempotentHint: false, destructiveHint: false, openWorldHint: false };
const UUID = z.string().uuid();

const CAMPOS = ['titulo', 'legenda', 'planejado_em'] as const;
type Campo = (typeof CAMPOS)[number];

export const editarRascunhoSchema = z.object({
  post_id: UUID,
  titulo: z.string().trim().min(1).max(LIMITE_DO_TITULO).refine((v) => !/[\r\n]/.test(v), 'o título fica em uma linha').nullable().optional(),
  legenda: z.string().trim().min(1).max(LIMITE_DA_LEGENDA_DO_RASCUNHO).nullable().optional(),
  planejado_em: z.string().trim().refine((v) => instanteComFuso(v) !== null, 'ISO 8601 com fuso explícito (ex.: 2026-12-10T09:30:00-03:00)').nullable().optional(),
  expected_version: z.number().int().min(0).optional(),
  confirmar: z.boolean().optional(),
  idempotency_key: z.string().trim().min(8).max(120).optional(),
}).strict().refine((v) => CAMPOS.some((c) => v[c] !== undefined), {
  message: 'mande ao menos um de titulo, legenda ou planejado_em (null limpa o campo)',
  path: ['titulo'],
}).refine((v) => v.confirmar !== true || !!v.idempotency_key, {
  message: 'idempotency_key (8 a 120 caracteres) é obrigatória com confirmar=true',
  path: ['idempotency_key'],
}).refine((v) => v.confirmar !== true || v.expected_version !== undefined, {
  message: 'expected_version (rascunho.versao da simulação) é obrigatória com confirmar=true',
  path: ['expected_version'],
});

export type PedidoDeRascunho = z.infer<typeof editarRascunhoSchema>;

// deno-lint-ignore no-explicit-any
type Consulta = any;
type Resultado = { data: unknown; error: { message: string; code?: string } | null };

export interface DependenciasDoRascunho {
  /** Chave de serviço: só LEITURA (a escrita é a RPC, como a pessoa). */
  banco: { from(tabela: string): Consulta };
  rpc: (nome: 'editar_rascunho_editorial', args: Record<string, unknown>, ctx: AuthContext) => Promise<unknown>;
  umaVez: typeof umaVez;
  agora: () => number;
}

function dependenciasPadrao(): DependenciasDoRascunho {
  return { banco: db(), rpc: rpcComoPessoa, umaVez, agora: () => Date.now() };
}

const aguardandoMigracao = () =>
  new ErroDaFerramenta(
    'aguardando_migracao',
    'O rascunho editorial privado ainda não existe neste banco (migration 20261202170302 pendente).',
    'Não repita até o Almir aplicar a migração; nada foi gravado.',
    false,
  );

const semColuna = (e: { message?: string; code?: string } | null) =>
  !!e && (e.code === '42703' || e.code === 'PGRST204' || /rascunho_[a-z_]+|column .* does not exist/i.test(String(e.message || '')));

function lido<T>(r: Resultado, oque: string): T {
  if (r.error) throw new Error(`Não foi possível ler ${oque} agora. Tente de novo.`);
  return r.data as T;
}

type PostLido = {
  id: string; client_id: string; project_id: string; title: string; default_caption: string | null;
  content_type: string; production_status: string; version: number; archived_at: string | null; primary_file_id: string | null;
};

const COLUNAS_DO_ARQUIVO = 'id, client_id, parent_file_id, archived_at, visibility, agency_approval_status, approval_status, locked_at';

/** O patch que vai à RPC: só as chaves que vieram (null limpa). */
export function patchDoRascunho(input: PedidoDeRascunho): Partial<Record<Campo, string | null>> {
  const patch: Partial<Record<Campo, string | null>> = {};
  for (const c of CAMPOS) if (input[c] !== undefined) patch[c] = input[c] as string | null;
  return patch;
}

function traduzir(e: unknown): string {
  const m = String((e as { message?: string })?.message || e || '').replace(/^mesa:rpc_recusada\s+/, '').replace(/^editar_rascunho_editorial:\s*/, '');
  return m ? m.slice(0, 300) : 'O painel não respondeu. Tente de novo.';
}

export async function editarRascunhoEditorial(
  input: PedidoDeRascunho,
  ctx: AuthContext,
  deps: DependenciasDoRascunho = dependenciasPadrao(),
): Promise<Record<string, unknown>> {
  const { banco } = deps;
  const post = lido<PostLido | null>(
    await banco.from('editorial_posts')
      .select('id, client_id, project_id, title, default_caption, content_type, production_status, version, archived_at, primary_file_id')
      .eq('id', input.post_id)
      .maybeSingle(),
    'o conteúdo',
  );
  if (!post) throw new Error('Conteúdo não encontrado.');
  // Fronteira do cliente antes de qualquer detalhe.
  if (!dataScopeAllowsClient(ctx.dataScope, post.client_id)) {
    throw new DataScopeError('resource is outside this MCP principal data scope');
  }

  const internoRes: Resultado = await banco.from('editorial_post_internal')
    .select('post_id, rascunho_titulo, rascunho_legenda, rascunho_planejado_em, rascunho_versao, rascunho_post_versao')
    .eq('post_id', post.id)
    .maybeSingle();
  if (internoRes.error && semColuna(internoRes.error)) throw aguardandoMigracao();
  const interno = lido<(RascunhoLido & { post_id: string }) | null>(internoRes, 'o registro interno do conteúdo');

  const [arquivo, cards, publicacoes, trabalhos] = await Promise.all([
    post.primary_file_id
      ? banco.from('files').select(COLUNAS_DO_ARQUIVO).eq('id', post.primary_file_id).eq('client_id', post.client_id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    post.primary_file_id
      ? banco.from('files').select(COLUNAS_DO_ARQUIVO).eq('parent_file_id', post.primary_file_id)
      : Promise.resolve({ data: [], error: null }),
    banco.from('editorial_publications').select('id, status').eq('post_id', post.id),
    banco.from('estudio_trabalhos').select('id, entrega_status, aprovado_em').eq('post_id', post.id).eq('client_id', post.client_id),
  ]);
  const trabalhosLidos = lido<Array<{ entrega_status: string | null; aprovado_em: string | null }> | null>(trabalhos, 'o trabalho do Estúdio') ?? [];
  const fatos: FatosDoPost = {
    production_status: post.production_status,
    archived_at: post.archived_at,
    version: post.version,
    arquivo: lido<ArquivoDoRascunho | null>(arquivo, 'o arquivo do conteúdo'),
    cards: lido<ArquivoDoRascunho[] | null>(cards, 'os cards do conteúdo') ?? [],
    publicacoes: (lido<Array<{ status: string }> | null>(publicacoes, 'as publicações do conteúdo') ?? []).map((p) => String(p.status)),
    trabalho: trabalhosLidos.find((t) => t.entrega_status || t.aprovado_em) ?? null,
  };
  const fechado = motivoDoFechamento(interno, fatos);

  if (input.planejado_em) {
    const t = instanteComFuso(input.planejado_em)!;
    const agora = deps.agora();
    if (t < agora) throw new Error('planejado_em já passou. Escolha uma data e hora de agora em diante.');
  }

  const versaoAtual = Number(interno?.rascunho_versao ?? 0);
  const atual = {
    titulo: interno?.rascunho_titulo ?? null,
    legenda: interno?.rascunho_legenda ?? null,
    planejado_em: interno?.rascunho_planejado_em ?? null,
    versao: versaoAtual,
    obsoleto: !!interno && interno.rascunho_post_versao != null && interno.rascunho_post_versao !== post.version,
  };
  const patch = patchDoRascunho(input);
  const resumo = {
    post_id: post.id,
    client_id: post.client_id,
    post: { title: post.title, default_caption: post.default_caption, content_type: post.content_type, production_status: post.production_status, version: post.version },
    rascunho: atual,
  };

  if (input.confirmar !== true) {
    return {
      ok: true,
      simulacao: true,
      pode_editar: fechado === null,
      ...(fechado ? { motivo: fechado } : {}),
      ...resumo,
      mudaria: patch,
      expected_version: versaoAtual,
      aviso: fechado
        ? 'Simulação: nada foi escrito, e este conteúdo está fechado para o rascunho privado.'
        : `Simulação: nada foi escrito. Para gravar, chame de novo com confirmar=true, expected_version=${versaoAtual} e uma idempotency_key.`,
    };
  }

  // Replay só de chamada confirmada, presa ao post: a simulação também é auditada com a chave.
  // As recusas ficam DENTRO: repetir a mesma chave depois de gravar devolve o replay, não
  // "a versão mudou" (a versão mudou justamente por causa da primeira chamada).
  return await deps.umaVez(NOME_RASCUNHO, ctx, input.idempotency_key!, async () => {
    if (fechado) throw new Error(`Não dá para editar o rascunho: ${fechado}`);
    if (input.expected_version !== versaoAtual) {
      throw new Error(`O rascunho mudou desde a leitura (versão atual ${versaoAtual}). Leia de novo (sem confirmar) e repita com a versão atual.`);
    }
    if (ctx.resultRefHolder) ctx.resultRefHolder.value = `editorial_posts:${post.id}`;
    let gravado: unknown;
    try {
      gravado = await deps.rpc('editar_rascunho_editorial', {
        p_post_id: post.id,
        p_expected_version: input.expected_version,
        p_patch: patch,
      }, ctx);
    } catch (e) {
      if (ehRpcAusente(e)) throw aguardandoMigracao();
      // Falha de infraestrutura (sessão do dono, OAuth, configuração) sobe intacta.
      if (e instanceof Error && /^mesa:(dono_da_chave|exige_oauth|configuracao)\s/.test(e.message)) throw e;
      throw new Error(`mesa:rpc_recusada ${traduzir(e)}`);
    }
    const g = (gravado && typeof gravado === 'object' ? gravado : {}) as Record<string, unknown>;
    return {
      ref: `editorial_posts:${post.id}`,
      resultado: {
        simulacao: false,
        post_id: post.id,
        client_id: post.client_id,
        mudou: g.changed === true,
        rascunho: {
          titulo: g.titulo ?? null,
          legenda: g.legenda ?? null,
          planejado_em: g.planejado_em ?? null,
          versao: Number(g.rascunho_versao ?? versaoAtual),
        },
        observacao:
          'Só o rascunho privado da equipe mudou. O post é o mesmo (mesmo id); título e legenda do post, publicações, aprovação e o portal do cliente ficaram como estavam. Nada foi agendado nem publicado.',
        proximo_passo:
          'A Simulação da aba Redes mostra o rascunho enquanto o post seguir interno. Quando o conteúdo for liberado, ganhar publicação ou mudar na Agenda, o rascunho deixa de aparecer: os dados reais valem.',
      },
    };
  }, { post_id: post.id, confirmar: true });
}

function erroDeEntrada(e: z.ZodError): Error {
  return new Error(`Invalid input: ${e.issues.map((i) => `${i.path.join('.') || 'entrada'}: ${i.message}`).join('; ')}`);
}

const tool: ToolDefinition = {
  name: NOME_RASCUNHO,
  title: 'Agenda: editar rascunho privado do post',
  description:
    'Edita o rascunho PRIVADO da equipe de um post da Agenda que ainda é interno: título, legenda (multilinha) e data/hora planejada, em qualquer combinação, no MESMO post (não duplica; vale para post avulso de Arquivos). O rascunho fica só no registro interno do post (o cliente não lê) e aparece na Simulação da aba Redes. Não mexe no título nem na legenda do post, não cria publicação (nem planejada), não cria trabalho do Estúdio, não pede aprovação, não agenda e não publica. planejado_em: ISO 8601 com fuso explícito (ex.: 2026-12-10T09:30:00-03:00), de agora em diante; null limpa o campo. Sem confirmar é simulação e devolve rascunho.versao; confirmar=true grava e exige expected_version (essa versão) e idempotency_key. Recusa, sem gravar, post já liberado para aprovação, com a imagem fora do interno, com publicação (planejada, agendada ou publicada) ou com trabalho do Estúdio já encaminhado: aí valem os dados reais da Agenda. Exige editorial:write, sessão de pessoa da equipe com o cliente na carteira e o cliente no escopo.',
  scopes: ['editorial:write'],
  annotations: ESCRITA,
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['post_id'],
    properties: {
      post_id: { type: 'string', format: 'uuid', description: 'Id do conteúdo (editorial_posts.id).' },
      titulo: { type: ['string', 'null'], maxLength: LIMITE_DO_TITULO, description: 'Título revisado, em uma linha. null limpa.' },
      legenda: { type: ['string', 'null'], maxLength: LIMITE_DA_LEGENDA_DO_RASCUNHO, description: 'Legenda revisada, até 2.200 caracteres; as quebras de linha ficam. null limpa.' },
      planejado_em: { type: ['string', 'null'], description: 'Data e hora planejadas, ISO 8601 com fuso explícito (Z ou +hh:mm/-hh:mm). null limpa. Não agenda.' },
      expected_version: { type: 'integer', minimum: 0, description: 'rascunho.versao devolvida pela simulação (0 = nunca editado). Obrigatória com confirmar=true.' },
      confirmar: { type: 'boolean', description: 'true grava; ausente ou false só simula.' },
      idempotency_key: { type: 'string', minLength: 8, maxLength: 120, description: 'Obrigatória com confirmar=true. Repetir não grava de novo.' },
    },
  },
  handler: async (input, ctx) => {
    const parsed = editarRascunhoSchema.safeParse(input ?? {});
    if (!parsed.success) throw erroDeEntrada(parsed.error);
    return await editarRascunhoEditorial(parsed.data, ctx);
  },
};

export const FERRAMENTA_DE_RASCUNHO_EDITORIAL: readonly ToolDefinition[] = [tool];
