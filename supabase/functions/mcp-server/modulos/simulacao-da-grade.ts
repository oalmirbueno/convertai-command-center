/**
 * MCP 2.51.0 (02/12/2026): aceleriq_simulacao_grade, os próximos 12 posts de
 * Mesa > Redes > Instagram > Simulação. Só leitura.
 *
 * A regra mora na mesa: a função mesa-instagram monta a grade planejada
 * (gradePlanejada, a mesma do painel) e aplica a ordem da tela
 * (mesa-instagram/modulos/ordem-da-simulacao.ts). O MCP só:
 *   1. confere a fronteira do cliente antes de sair (assertClientAccess);
 *   2. chama a ação simulacao_grade da mesa com a sessão da pessoa conectada,
 *      para a mesa conferir equipe, acesso ao cliente, conta e marca como na tela;
 *   3. devolve uma lista FECHADA de campos (id, título, data, formato, cor de fundo).
 *      Qualquer outro campo que a mesa passe a devolver fica de fora: caminho de
 *      arquivo, legenda, link e token não têm como sair por aqui.
 *
 * A ação da mesa não grava nada, não chama a Meta e não chama IA. A cor de
 * fundo é medida nos pixels da capa; sem como afirmar, vem null com o motivo.
 */

import { z } from 'https://esm.sh/zod@3.23.8';
import type { ToolDefinition } from '../../_shared/mcp-tools.ts';
import type { AuthContext } from '../../_shared/mcp-auth.ts';
import { chamarMesa, conferirCliente } from './mcp-mesas-acoes.ts';
import { ErroDaFerramenta } from './robustez.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LEITURA = { readOnlyHint: true, idempotentHint: true, destructiveHint: false, openWorldHint: false };
const HEX = /^#[0-9a-f]{6}$/i;

/** Quantos posts a leitura devolve (o mesmo teto da mesa). */
export const PROXIMOS_DA_SIMULACAO = 12;

const FONTES_DA_COR = ['pixels_da_capa'] as const;
const MOTIVOS_SEM_COR = ['fundo_nao_solido', 'capa_transparente', 'capa_nao_lida', 'limite_de_leitura', 'nao_medida'] as const;
const FORMATOS = ['carrossel', 'estatico', 'foto', 'reel', 'outro'] as const;

const schema = z.object({
  client_id: z.string().regex(UUID),
  conta_id: z.string().regex(UUID).optional(),
  marca_id: z.string().regex(UUID).optional(),
  medir_cor: z.boolean().optional(),
}).strict();

type Objeto = Record<string, unknown>;
const obj = (v: unknown): Objeto => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Objeto) : {});
const lista = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const texto = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const dataIso = (v: unknown): string | null => (typeof v === 'string' && Number.isFinite(Date.parse(v)) ? new Date(Date.parse(v)).toISOString() : null);
const umDe = <T extends string>(v: unknown, aceitos: readonly T[]): T | null => (aceitos.includes(v as T) ? (v as T) : null);

export type ItemDaSimulacao = {
  posicao: number;
  id: string;
  titulo: string;
  data: string | null;
  data_confirmada: boolean;
  formato: string;
  cor_de_fundo: string | null;
  cor_de_fundo_fonte: string | null;
  cor_de_fundo_motivo: string | null;
};

/**
 * Um item da mesa reduzido à lista fechada de campos. Item sem id válido cai
 * fora; cor que não é "#RRGGBB" com fonte conhecida vira null (nunca se repassa
 * uma cor que a mesa não tenha medido).
 */
export function itemDaSimulacao(bruto: unknown, posicao: number): ItemDaSimulacao | null {
  const i = obj(bruto);
  const id = typeof i.id === 'string' && UUID.test(i.id) ? i.id : null;
  if (!id) return null;
  const fonte = umDe(i.cor_de_fundo_fonte, FONTES_DA_COR);
  const cor = fonte && typeof i.cor_de_fundo === 'string' && HEX.test(i.cor_de_fundo) ? i.cor_de_fundo.toUpperCase() : null;
  return {
    posicao,
    id,
    titulo: texto(i.titulo, 120),
    data: dataIso(i.data),
    data_confirmada: i.data_confirmada === true,
    formato: umDe(i.formato, FORMATOS) ?? 'outro',
    cor_de_fundo: cor,
    cor_de_fundo_fonte: cor ? fonte : null,
    cor_de_fundo_motivo: cor ? null : (umDe(i.cor_de_fundo_motivo, MOTIVOS_SEM_COR) ?? 'capa_nao_lida'),
  };
}

export type PortaDaSimulacao = {
  /** Confere a fronteira do cliente (escopo da credencial e cliente existente). Lança quando está fora. */
  conferir(clientId: string, ctx: AuthContext): Promise<void>;
  /** Chama a ação só leitura da mesa como a pessoa conectada. */
  ler(corpo: Objeto, ctx: AuthContext): Promise<Objeto>;
};

export function portaDaMesa(): PortaDaSimulacao {
  return {
    conferir: (clientId, ctx) => conferirCliente(clientId, ctx),
    ler: (corpo, ctx) => chamarMesa('mesa-instagram', 'simulacao_grade', corpo, ctx),
  };
}

const LIMITES = [
  'Mostra a simulação como ela abre num navegador limpo: rascunho de datas ainda não confirmado, post tirado da simulação e arte do acervo posta na simulação ficam só no navegador de quem mexeu e não aparecem aqui.',
  'Só entram posts da Agenda com arte ou foto (a grade é visual), não arquivados, em produção ou prontos e ainda não publicados no Instagram; a mesa lê os 80 posts mais recentes do cliente.',
  'Não lê o Instagram: a grade já publicada do perfil não vem nesta leitura.',
  'Só leitura: não reordena, não muda data, não agenda e não publica.',
];

export async function simulacaoDaGrade(input: unknown, ctx: AuthContext, porta: PortaDaSimulacao = portaDaMesa()) {
  const p = schema.safeParse(input ?? {});
  if (!p.success) {
    throw new ErroDaFerramenta(
      'entrada_invalida',
      p.error.issues.map((i) => `${i.path.join('.') || 'entrada'}: ${i.message}`).join('; '),
      'Campos: client_id (obrigatório), conta_id, marca_id, medir_cor.',
    );
  }
  const d = p.data;
  // Fronteira do cliente antes de qualquer chamada à mesa.
  await porta.conferir(d.client_id, ctx);
  const corpo: Objeto = { client_id: d.client_id };
  if (d.conta_id) corpo.conta_id = d.conta_id;
  if (d.marca_id) corpo.marca_id = d.marca_id;
  if (d.medir_cor === false) corpo.sem_cor = true;
  let bruto: Objeto;
  try {
    bruto = obj(await porta.ler(corpo, ctx));
  } catch (e) {
    // O MCP e a função da mesa são publicados em separado: MCP novo com a mesa antiga dá "ação desconhecida".
    if (e instanceof Error && e.message.startsWith('mesa:acao_desconhecida ')) {
      throw new ErroDaFerramenta(
        'simulacao_indisponivel',
        'A leitura da simulação ainda não está publicada neste ambiente: a função mesa-instagram precisa ser publicada com a ação simulacao_grade.',
        'Não é erro do pedido e repetir não resolve: avise o Almir. Enquanto isso, a agenda do cliente sai por aceleriq_list_editorial_calendar.',
      );
    }
    throw e;
  }

  const itens = lista(bruto.itens)
    .slice(0, PROXIMOS_DA_SIMULACAO)
    .map((i, k) => itemDaSimulacao(i, k + 1))
    .filter((i): i is ItemDaSimulacao => i !== null)
    .map((i, k) => ({ ...i, posicao: k + 1 }));
  const conta = obj(bruto.conta);
  const marca = obj(bruto.marca);
  const total = typeof bruto.total_na_simulacao === 'number' && Number.isFinite(bruto.total_na_simulacao) ? bruto.total_na_simulacao : itens.length;
  const explicacao = obj(bruto.cor_de_fundo);
  const motivos = obj(explicacao.motivos);

  return {
    ok: true,
    client_id: d.client_id,
    conta: typeof conta.id === 'string' && UUID.test(conta.id) ? { id: conta.id, username: texto(conta.username, 40) } : null,
    marca: typeof marca.id === 'string' && UUID.test(marca.id) ? { id: marca.id, nome: texto(marca.nome, 120), principal: marca.principal === true } : null,
    limite: PROXIMOS_DA_SIMULACAO,
    total_na_simulacao: total,
    devolvidos: itens.length,
    ...(total > itens.length ? { ha_mais: `A simulação tem ${total} posts; vieram os ${itens.length} próximos a ir ao ar.` } : {}),
    ordem: texto(bruto.ordem, 400) || 'Ordem de ir ao ar: por data crescente; post sem data no fim. A posição 1 é o próximo a sair.',
    itens,
    cor_de_fundo: {
      como: texto(explicacao.como, 500) || 'cor_de_fundo é medida nos pixels da capa, sem IA; quando não dá para afirmar, vem null com cor_de_fundo_motivo.',
      motivos: Object.fromEntries(MOTIVOS_SEM_COR.map((m): [string, string] => [m, texto(motivos[m], 300)]).filter(([, frase]) => frase)),
    },
    limites: LIMITES,
    escrita: 'nenhuma',
  };
}

export const FERRAMENTA_DA_SIMULACAO_DA_GRADE: readonly ToolDefinition[] = [
  {
    name: 'aceleriq_simulacao_grade',
    title: 'Redes: simulação da grade do Instagram',
    description:
      'Só leitura. Os próximos 12 posts de Mesa > Redes > Instagram > Simulação de um cliente (client_id), na ordem de ir ao ar da tela: por data crescente, sem data no fim; a posição 1 é o próximo a sair. A grade é a mesma do painel (posts da Agenda com arte ou foto, não arquivados, em produção ou prontos, ainda não publicados no Instagram). conta_id escolhe a conta do Instagram e marca_id a marca (cliente com mais de uma marca só vê os posts dos projetos da marca aberta); conta ou marca que não é do cliente é recusada. Cada item traz id (o post da Agenda), titulo, data (ISO em UTC, ou null), data_confirmada (false quando a data vem do rascunho privado da equipe), formato (carrossel, estatico, foto, reel ou outro) e cor_de_fundo: "#RRGGBB" medido nos pixels da capa (cor da borda, sólida em pelo menos 80% do perímetro), com cor_de_fundo_fonte "pixels_da_capa"; quando a capa é foto ou degradê, não abre ou passa do limite de leitura, cor_de_fundo vem null com cor_de_fundo_motivo, e a frase de cada motivo vem em cor_de_fundo.motivos. Nada é inventado e nenhuma IA é usada; medir_cor=false pula a medição. Não devolve imagem, link, caminho de arquivo, legenda nem token. Limites: mostra a simulação de um navegador limpo (rascunho de datas, post tirado da simulação e arte do acervo ficam só no navegador de quem mexeu) e não lê a grade já publicada no Instagram. Roda com a sessão de uma pessoa (OAuth, ou chave de dono admin ou gestor), que a mesa confere de novo. Não reordena, não agenda e não publica.',
    scopes: ['editorial:read'],
    annotations: LEITURA,
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['client_id'],
      properties: {
        client_id: { type: 'string', format: 'uuid', description: 'Cliente obrigatório (aceleriq_list_clients). O servidor aplica o escopo de dados da credencial.' },
        conta_id: { type: 'string', format: 'uuid', description: 'Conta do Instagram do cliente (external_accounts.id). Sem ela, a conta principal da marca.' },
        marca_id: { type: 'string', format: 'uuid', description: 'Marca do cliente, para quem tem mais de uma. Sem ela, a marca principal.' },
        medir_cor: { type: 'boolean', description: 'Padrão true. Falso pula a leitura das capas: cor_de_fundo vem null com motivo nao_medida.' },
      },
    },
    handler: (input, ctx) => simulacaoDaGrade(input, ctx),
  },
];
