/**
 * MCP 2.51.0 (02/12/2026): aceleriq_mesa_hype_registrar_oportunidade.
 *
 * Pedido do Radar: registrar no Hype do Mês uma oportunidade que ele achou (assunto, fonte, validade, para
 * quem vai e o gancho). Ela aparece na leitura aceleriq_mesa_hype e na tela (Mês > Radar do nicho > Da semana),
 * inclusive em semana que ainda não tem leitura gerada.
 *
 * O que esta ferramenta faz: UMA chamada à função do banco mesa_hype_registrar_oportunidade, como a PESSOA da
 * credencial (auth.uid() é ela; a função confere equipe e acesso ao cliente e grava criado_por). Nada mais.
 * Não fala com o agente-calendario, não gera leitura, não cria tarefa, não manda mensagem, não agenda, não
 * publica e não vende. A chave de serviço não escreve nada aqui.
 *
 * Quem assina: a credencial. Não existe campo de operador, de autor nem de slug na entrada: não dá para
 * registrar "como o Radar" com a credencial de outro. O `destino` é só para quem vai a sugestão.
 *
 * Idempotência: do banco, por (client_id, fonte, titulo), em qualquer semana e sob chamadas simultâneas.
 * Repetir devolve a oportunidade que já existe (ja_existia=true) e nada nela muda; por isso não há
 * idempotency_key aqui. As regras de entrada moram em _shared/hype-oportunidades.ts (as mesmas da tela).
 */

import { z } from 'https://esm.sh/zod@3.23.8';
import type { ToolDefinition } from '../../_shared/mcp-tools.ts';
import type { AuthContext } from '../../_shared/mcp-auth.ts';
import {
  camposDiferentes,
  conferirOportunidade,
  DESTINOS_DA_OPORTUNIDADE,
  DIA_INICIAL_DA_SEMANA,
  hojeEmSaoPaulo,
  lerOportunidade,
  LIMITES_DA_OPORTUNIDADE,
  oportunidadeVencida,
  ROTULO_DO_DESTINO,
  TIPOS_DA_OPORTUNIDADE,
} from '../../_shared/hype-oportunidades.ts';
import { conferirCliente, rpcComoPessoa } from './mcp-mesas-acoes.ts';
import { feitoPor, type RpcDaPonte } from './mcp-mesas-ponte.ts';
import { ehRpcAusente } from './audio-instagram-regras.ts';
import { ErroDaFerramenta } from './robustez.ts';

export const NOME_REGISTRAR_OPORTUNIDADE = 'aceleriq_mesa_hype_registrar_oportunidade';
const RPC: RpcDaPonte = 'mesa_hype_registrar_oportunidade';

const ESCRITA = { readOnlyHint: false, idempotentHint: true, destructiveHint: false, openWorldHint: false };
const L = LIMITES_DA_OPORTUNIDADE;
const DATA = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'data no formato AAAA-MM-DD');

/** Formato da entrada (tipos e tamanhos). As regras entre campos ficam em conferirOportunidade. */
export const registrarOportunidadeSchema = z.object({
  client_id: z.string().uuid(),
  semana: DATA,
  titulo: z.string().min(1).max(400),
  tipo: z.string().min(1).max(20),
  // Número em texto ("8.5") passa, como nos limites das outras ferramentas; texto que não é número é recusado.
  nota: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : v),
    z.number().min(L.nota.min).max(L.nota.max).nullable().optional(),
  ),
  fonte: z.string().min(1).max(2000),
  data_fonte: DATA,
  validade: DATA,
  destino: z.string().min(1).max(20),
  gancho: z.string().min(1).max(600),
}).strict();

export type EntradaDoRegistro = z.infer<typeof registrarOportunidadeSchema>;

/** O que esta ferramenta nunca faz. Vai em toda resposta, para o agente não supor o contrário. */
export const NADA_DISPARADO = {
  mensagem: 'nenhuma mensagem enviada',
  geracao: 'nenhuma leitura ou conteúdo gerado',
  tarefa: 'nenhuma tarefa criada',
  agendamento: 'nada foi agendado',
  publicacao: 'nada foi publicado',
} as const;

/** As portas do registro, trocadas nos testes: conferência do cliente, a RPC como a pessoa e o relógio. */
export interface PortaDoRegistro {
  conferirCliente: (clientId: string, ctx: AuthContext) => Promise<void>;
  rpc: (nome: RpcDaPonte, args: Record<string, unknown>, ctx: AuthContext) => Promise<unknown>;
  hoje: () => string;
}

const PORTA: PortaDoRegistro = { conferirCliente, rpc: rpcComoPessoa, hoje: () => hojeEmSaoPaulo() };

const AGUARDANDO_MIGRACAO =
  'O registro de oportunidades do Hype ainda não foi ligado neste banco (a tabela e a função esperam a migração aprovada pelo dono). Nada foi gravado.';

export async function registrarOportunidadeDoHype(
  input: EntradaDoRegistro,
  ctx: AuthContext,
  porta: PortaDoRegistro = PORTA,
) {
  const hoje = porta.hoje();
  const conferida = conferirOportunidade(input, hoje);
  if (conferida.ok === false) throw new Error(`Invalid input: ${conferida.problemas.join(' ')}`);
  const pedido = conferida.valor;

  // A fronteira do cliente antes de qualquer saída: credencial restrita a clientes nunca chega ao banco de outro.
  await porta.conferirCliente(input.client_id, ctx);

  let resposta: unknown;
  try {
    resposta = await porta.rpc(RPC, {
      p_client_id: input.client_id,
      p_semana: pedido.semana,
      p_titulo: pedido.titulo,
      p_tipo: pedido.tipo,
      p_fonte: pedido.fonte,
      p_data_fonte: pedido.data_fonte,
      p_validade: pedido.validade,
      p_destino: pedido.destino,
      p_gancho: pedido.gancho,
      p_nota: pedido.nota,
    }, ctx);
  } catch (e) {
    if (ehRpcAusente(e)) {
      throw new ErroDaFerramenta('aguardando_migracao', AGUARDANDO_MIGRACAO, 'Não repita até o dono aplicar a migração.', false);
    }
    throw e;
  }

  const corpo = (resposta && typeof resposta === 'object' && !Array.isArray(resposta) ? resposta : {}) as Record<string, unknown>;
  const oportunidade = lerOportunidade(corpo.oportunidade);
  if (!oportunidade) throw new Error('mesa:resposta_invalida A função do banco não devolveu a oportunidade. Confira com aceleriq_mesa_hype antes de repetir.');

  const criada = corpo.criada === true;
  const diferentes = criada ? [] : camposDiferentes(pedido, oportunidade);
  const ref = `mesa_hype_oportunidade:${oportunidade.id}`;
  if (ctx.resultRefHolder) ctx.resultRefHolder.value = ref;

  return {
    ok: true,
    criada,
    ja_existia: !criada,
    ref,
    oportunidade: {
      ...oportunidade,
      destino_rotulo: ROTULO_DO_DESTINO[oportunidade.destino],
      vencida: oportunidadeVencida(oportunidade, hoje),
    },
    ...(criada ? {} : {
      aviso: diferentes.length
        ? `Esta oportunidade já estava registrada (mesma fonte e mesmo título para este cliente) e NÃO foi alterada. O que você mandou diferente e não entrou: ${diferentes.join(', ')}.`
        : 'Esta oportunidade já estava registrada (mesma fonte e mesmo título para este cliente): nada foi refeito.',
      campos_diferentes: diferentes,
    }),
    semana_comeca_em: DIA_INICIAL_DA_SEMANA,
    ...NADA_DISPARADO,
    proximo_passo: 'Leia com aceleriq_mesa_hype (a oportunidade vem em `oportunidades` da semana dela) ou veja na tela em Mês > Radar do nicho > Da semana. Virar conteúdo ou campanha é decisão da equipe, na tela ou pelas ferramentas da Mesa.',
    feito_por: feitoPor(ctx),
  };
}

const ferramentaDeRegistrar: ToolDefinition = {
  name: NOME_REGISTRAR_OPORTUNIDADE,
  title: 'Mês: registrar oportunidade no Hype',
  description:
    'Registra no Hype do Mês uma oportunidade achada para o cliente: título, tipo (hype ou nicho), fonte (URL https), data da fonte, validade, para quem vai (destino) e o gancho. Aparece em aceleriq_mesa_hype e na tela (Mês > Radar do nicho > Da semana), mesmo em semana sem leitura gerada; a leitura gerada não muda. `semana` é a segunda-feira da semana (segunda a domingo, fuso de São Paulo); datas em AAAA-MM-DD. Idempotente no banco por cliente, fonte e título, em qualquer semana: repetir devolve a que já existe (ja_existia=true) e nada é sobrescrito. Só registra: não envia mensagem, não gera conteúdo, não cria tarefa, não agenda e não publica. Quem assina é a pessoa da credencial (não há campo de operador); `destino` é só o destinatário da sugestão. Exige OAuth ou chave de dono admin/gestor, mesas:write e acesso ao cliente.',
  scopes: ['mesas:write'],
  annotations: ESCRITA,
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['client_id', 'semana', 'titulo', 'tipo', 'fonte', 'data_fonte', 'validade', 'destino', 'gancho'],
    properties: {
      client_id: { type: 'string', format: 'uuid', description: 'Cliente (aceleriq_list_clients).' },
      semana: { type: 'string', description: 'AAAA-MM-DD da SEGUNDA-FEIRA da semana (segunda a domingo, fuso America/Sao_Paulo). Outro dia é recusado, com a segunda certa na mensagem.' },
      titulo: { type: 'string', minLength: L.titulo.min, maxLength: L.titulo.max, description: 'O assunto, curto. Com a fonte, identifica a oportunidade (repetir os dois não cria outra).' },
      tipo: { type: 'string', enum: [...TIPOS_DA_OPORTUNIDADE], description: 'hype (data, notícia, evento do momento) ou nicho (o que está em alta no nicho do cliente).' },
      nota: { type: 'number', minimum: L.nota.min, maximum: L.nota.max, description: 'Opcional. Quanto serve a este cliente, de 0 a 10 (a mesma escala da nota dos itens gerados).' },
      fonte: { type: 'string', maxLength: L.fonte.max, description: 'URL https da fonte (página pública, sem usuário e senha). O #trecho é descartado.' },
      data_fonte: { type: 'string', description: 'AAAA-MM-DD em que a fonte saiu. Não pode estar no futuro.' },
      validade: { type: 'string', description: 'AAAA-MM-DD do último dia em que a oportunidade ainda vale. Não pode ser antes da data da fonte, da semana nem de hoje.' },
      // O nome como a casa escreve (Orion) e o slug (orion) entram; o banco guarda o slug.
      destino: { type: 'string', enum: [...DESTINOS_DA_OPORTUNIDADE.map((d) => ROTULO_DO_DESTINO[d]), ...DESTINOS_DA_OPORTUNIDADE], description: 'Para quem vai a sugestão: Orion, Vega, Corte, Gancho, Trafe ou Prisma. Só rótulo: nada é enviado a ninguém.' },
      gancho: { type: 'string', minLength: L.gancho.min, maxLength: L.gancho.max, description: 'A frase que abre o conteúdo (a ideia de capa), em uma linha.' },
    },
  },
  handler: async (input, ctx) => {
    const parsed = registrarOportunidadeSchema.safeParse(input ?? {});
    if (!parsed.success) {
      throw new Error(`Invalid input: ${parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`);
    }
    return await registrarOportunidadeDoHype(parsed.data, ctx);
  },
};

export const FERRAMENTAS_DO_HYPE: readonly ToolDefinition[] = [ferramentaDeRegistrar];
