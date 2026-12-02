/**
 * MCP 2.39.0 (25/11/2026): Intermediador dos grupos de cliente.
 *
 * Qualquer agente, de qualquer plataforma, pede com aceleriq_intermediador_pedir: cliente, tema, pergunta,
 * quem marcar, o que conta como resposta. O processo do VPS (/opt/aceleriq-intermediador) chama
 * aceleriq_intermediador_rodada a cada minuto: o servidor escuta só a pessoa marcada (ou quem citou a
 * pergunta) nas mensagens que o leitor dos grupos já grava, julga com o Jev, decide pelo código e devolve
 * os textos a enviar; o VPS envia pela ponte do 3429 (ou, em prévia, ao dono) e confirma com
 * aceleriq_intermediador_envio_feito. Ao fechar, a resposta estruturada volta ao agente pelo Escritório.
 *
 * Travas que não dependem do agente: um assunto aberto por grupo; no máximo 3 mensagens ao cliente por
 * assunto; pergunta e lembrete só em dia útil, 8h às 19h; texto escrito na hora no contexto do cliente e conferido
 * pelo Jev antes de sair (2.39.1, intermediador-escrita.ts); pergunta com
 * termo interno, cobrança, link ou segredo é recusada; o número de quem é marcado nunca sai do servidor.
 */

import { z } from 'https://esm.sh/zod@3.23.8';
import type { ToolDefinition } from '../../_shared/mcp-tools.ts';
import { assertClientAccess, type AuthContext, canAccessClient } from '../../_shared/mcp-auth.ts';
import { db } from './aceleriq-read-services.ts';
import { jevPerguntar, type PerguntaJev, probabilidadeNoul, type ResultadoJev } from '../../_shared/jev.ts';
import { ErroDaFerramenta } from './robustez.ts';
import { portaDoBanco as portaDoEscritorio, quemChama as quemChamaNoEscritorio } from './escritorio.ts';
import { DONO, pareceTerSegredo, grauDe } from './escritorio-regras.ts';
import {
  ASSUNTOS_POR_CLIENTE_POR_DIA,
  combinarNotas,
  conteudoDe,
  CORTE,
  CORTE_DA_PECA_DA_AGENCIA,
  decidir,
  emHorario,
  escolherPessoas,
  ESTADOS_ABERTOS,
  INTERVALO_ENTRE_ASSUNTOS_MIN,
  lerNotas,
  MAXIMO_AO_CLIENTE,
  type Notas,
  ouvida,
  perguntaProibida,
  perguntasAoJev,
  perguntaSobrePecaDaAgencia,
  precisaDeMediana,
} from './intermediador-regras.ts';
import { comPessoa, corrido, limparTexto, MARCA, PARTE, pedidoAoEscritor, perguntasDoTexto, problemaDoTexto, type TipoDeTexto } from './intermediador-escrita.ts';
import { escolhaDoModelo, escreverComModeloDaCentral } from '../../_shared/modelo-da-central.ts';
import { lerDossie } from '../../_shared/contexto-cliente.ts';
import { lerCerebro, registrarAprendizado } from '../../_shared/cerebro-do-cliente.ts';
import {
  conferirResultado, JANELA_DA_SEMANA_MS, lerMesmoAssunto, lerResultado, MEMORIA_DO_RESULTADO_MS, pedidoDoResultado, perguntaEhResultado,
  perguntasDoMesmoAssunto, perguntasDoResultado, semanaAnterior, textoDoResultado,
} from './intermediador-semana.ts';
import {
  CORTE_DO_FATO, ESPERA_DEPOIS_DA_MARCACAO_MS, intencaoEfetiva, JANELA_DE_ANOTAR_MS, JANELA_DE_RESPOSTA_MS, lerIntencao, lerPlano, MARCAS_DO_ASSISTENTE,
  pedidoAoPlanejador, perguntasDaMencao, perguntasDosFatos, semMarca,
} from './intermediador-mencoes.ts';
import {
  type AnexoDoAssunto, type AprovacaoDaImagem, type ArquivoDaImagem, assinarProva, baixarComTeto, type Conferencia, conferirImagem, configDoAmbiente,
  ESPERA_DO_ACK_DA_IMAGEM_MS, ESPERA_DO_DESPACHO_DA_IMAGEM_MS, imagemElegivel, ImagemGrandeDemais, imagensConfiguradas, JID_DE_GRUPO, legendaComTruque,
  MAXIMO_DE_GRUPOS_DISPONIVEIS, type PortaDeImagens,
  problemaDaAprovacao, VALIDADE_DA_PROVA_MS, VALIDADE_DO_LINK_S,
} from './intermediador-imagem.ts';

export const SLUG_DO_INTERMEDIADOR = 'intermediador';
export const ESPERA_O_CLIENTE_TERMINAR_MS = 90_000;
/** Quanto da conversa antes da pergunta o Jev e o escritor leem (imagens e respostas que já vieram). */
export const CONTEXTO_ANTES_DA_PERGUNTA_MS = 6 * 3_600_000;
/** Quanto a reserva do escritor tem para devolver um pedido antes de contar como falha. */
export const ESPERA_DA_RESERVA_MS = 10 * 60_000;
/**
 * 2.47 (pedido do Almir, 27/11): dúvida do cliente que o assistente não sabe responder vai primeiro ao agente que pediu
 * (o Fred lê a caixa a cada 15 min). Sem resposta neste tempo, vai ao Almir: o cliente nunca fica no vácuo.
 */
export const ESPERA_DA_CONSULTA_MS = 25 * 60_000;

async function hashDoPedido(sistema: string, usuario: string) {
  const bytes = new TextEncoder().encode(`${sistema}\u0000${usuario}`);
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(d, (x) => x.toString(16).padStart(2, '0')).join('');
}
const QUEM_RODA = new Set([SLUG_DO_INTERMEDIADOR, 'default']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const LEITURA = { readOnlyHint: true, idempotentHint: true, destructiveHint: false, openWorldHint: false };
const ESCRITA = { readOnlyHint: false, idempotentHint: true, destructiveHint: false, openWorldHint: false };
const ENVIA = { readOnlyHint: false, idempotentHint: false, destructiveHint: false, openWorldHint: true };

// ─── Tipos ──────────────────────────────────────────────────────

export interface Ouvida { id: string; quem: string; como: 'marcada' | 'citou' | 'outra_pessoa' | 'agencia'; tipo: string; texto: string; em: string; /** número de quem falou (nunca sai para o agente) */ de?: string | null; /** id da mensagem citada */ cita?: string | null }
/** 2.47: dúvida do cliente que o assistente não soube responder e levou ao agente que pediu, antes do Almir. */
export interface Consulta {
  para: string; pergunta: string; perguntou_em: string; mensagem_id: string | null;
  resposta?: string | null; nao_sabe?: boolean; respondida_em?: string | null; usada_em?: string | null;
}
export interface Assunto {
  id: string; client_id: string; group_id: string; grupo_nome: string; tema: string; pergunta: string; para_que: string | null; contexto?: string | null;
  marcar_numero: string; marcar_nome: string | null; marcar_numeros: string[]; marcar_nomes: string[]; o_que_conta: string[]; pode_perguntar_de_volta: boolean;
  prazo_horas: number; pedido_por: string; responder_para: string; idempotency_key: string; estado: string;
  pergunta_msg_id: string | null; perguntado_em: string | null; vence_em: string | null; lido_ate: string | null;
  envios_ao_cliente: number; perguntou_de_volta: boolean; itens: Record<string, unknown>; ouvidas: Ouvida[];
  resposta: Record<string, unknown> | null; motivo: string | null; devolvido_em: string | null; fechado_em: string | null;
  criado_em: string;
  consulta?: Consulta | null;
  /** Imagem com legenda (a legenda é a própria pergunta, exata). Nulo em pedido de texto. */
  anexo?: AnexoDoAssunto | null;
  anexo_aprovacao_id?: string | null;
}
export interface Envio {
  id: string; assunto_id: string | null; tipo: string; destino: 'grupo' | 'dono'; texto: string; texto_previa: string;
  mencoes: string[]; estado: string; message_id: string | null; criado_em: string; feito_em: string | null;
  /** 2.43: envio de uma menção ao assistente (sem assunto) leva o próprio grupo. */
  mencao_id?: string | null; client_id?: string | null; group_id?: string | null; grupo_nome?: string | null;
  /** Ids de cada parte de uma mensagem picada. */
  message_ids?: string[];
  /** Imagem: quando foi entregue ao processo (uma vez só). */
  despachado_em?: string | null;
}
/** O que a rodada entrega ao VPS. `anexo` só existe em envio de imagem já autorizado. */
export interface EnvioParaOVps {
  envio_id: string; tipo: string; destino: 'grupo' | 'dono'; client_id: string | null; chat_id: string | null; grupo_nome: string;
  texto: string; texto_previa: string; mencoes: string[]; criado_em: string; anexo?: { prova: string };
}
export interface MsgMencao extends MsgGrupo { client_id: string; group_id: string; rotulo: string }
export interface Mencao {
  id: string; provider_message_id: string; client_id: string; group_id: string; grupo_nome: string; autor_papel: string;
  autor_numero: string | null; autor_nome: string | null; texto: string | null; ocorreu_em: string; estado: string; tentativas?: number;
}
export interface Pessoa { numero: string; nome: string | null; mensagens: number }
export interface MsgGrupo {
  id: string; remetente: string | null; remetente_nome: string | null; papel: string | null; tipo: string | null;
  texto: string | null; transcricao: string | null; transcricao_status: string | null; descricao_midia: string | null;
  resposta_a: string | null; occurred_at: string; received_at: string;
}
type NovoAssunto = Pick<Assunto, 'client_id' | 'group_id' | 'grupo_nome' | 'tema' | 'pergunta' | 'para_que' | 'contexto' | 'marcar_numero' | 'marcar_nome' | 'marcar_numeros' | 'marcar_nomes' | 'o_que_conta' | 'pode_perguntar_de_volta' | 'prazo_horas' | 'pedido_por' | 'responder_para' | 'idempotency_key'>
  & Partial<Pick<Assunto, 'anexo' | 'anexo_aprovacao_id'>>;

export interface PortaDoIntermediador {
  /** Imagem com legenda. Sem esta porta, o recurso não existe. */
  imagens?: PortaDeImagens;
  agora(): number;
  quemChama(ctx: AuthContext, operator?: string): Promise<{ slug: string; grau: string }>;
  operadorExiste(slug: string): Promise<boolean>;
  grupoDoCliente(clientId: string): Promise<{ group_id: string; rotulo: string } | null>;
  pessoasDoGrupo(clientId: string): Promise<Pessoa[]>;
  mensagens(groupId: string, desde: string): Promise<MsgGrupo[]>;
  assunto(id: string): Promise<Assunto | null>;
  assuntoPorChave(chave: string): Promise<Assunto | null>;
  /** `desde`: só os criados a partir daí (2.49: a semana do cliente). */
  assuntos(f: { estados?: readonly string[]; client_id?: string; de?: string; limite?: number; desde?: string }): Promise<Assunto[]>;
  /** 2.49: o que o cérebro do cliente já sabe (textos curtos, mais recentes primeiro). */
  memoriaDoCliente(clientId: string): Promise<string[]>;
  criarAssunto(a: NovoAssunto): Promise<Assunto>;
  /** Muda só se o estado atual estiver em `seEstado` (evita duas rodadas pisarem uma na outra). */
  atualizarAssunto(id: string, patch: Partial<Assunto>, seEstado?: readonly string[]): Promise<Assunto | null>;
  envios(f: { assunto_id?: string; estado?: string }): Promise<Envio[]>;
  envio(id: string): Promise<Envio | null>;
  criarEnvio(e: Pick<Envio, 'assunto_id' | 'tipo' | 'destino' | 'texto' | 'texto_previa' | 'mencoes'> & Partial<Pick<Envio, 'mencao_id' | 'client_id' | 'group_id' | 'grupo_nome'>>): Promise<Envio | null>;
  atualizarEnvio(id: string, patch: Partial<Envio>, seEstado?: string): Promise<Envio | null>;
  ultimoEnvioNoGrupo(groupId: string): Promise<string | null>;
  evento(assuntoId: string | null, tipo: string, dados?: Record<string, unknown>): Promise<void>;
  devolver(a: Assunto, texto: string): Promise<string | null>;
  /** 2.47: leva a dúvida do cliente à caixa do Escritório do agente que pediu. */
  consultarAgente(a: Assunto, para: string, texto: string): Promise<string | null>;
  jev(state: unknown, questions: Record<string, PerguntaJev>): Promise<ResultadoJev>;
  /** Nome e dossiê do cliente para o escritor. */
  contextoDoCliente(clientId: string): Promise<{ nome: string; dossie: string | null }>;
  /** O motor de escrita do painel. null = nenhum modelo respondeu. */
  /**
   * O motor de escrita do painel. Se ele não responder, o pedido vai para a fila da reserva (Codex no VPS) e volta
   * { pendente: true }; na rodada seguinte o texto da reserva chega por aqui. null = nem o painel nem a reserva.
   */
  escrever(p: { clientId: string; sistema: string; usuario: string; assuntoId: string }): Promise<string | null | { pendente: true }>;
  /** 2.44: pedidos de escrita que a reserva do VPS precisa fazer, e a volta deles. */
  escritasPendentes(limite: number): Promise<{ id: string; sistema: string; usuario: string }[]>;
  concluirEscrita(id: string, r: { texto?: string; motivo?: string; quem?: string }): Promise<boolean>;
  ultimoEvento(assuntoId: string, tipo: string): Promise<string | null>;
  /** 2.43: marcações do assistente nos grupos lidos, ainda não tratadas. */
  mencoesNovas(desde: string): Promise<MsgMencao[]>;
  registrarMencao(m: Omit<Mencao, 'id' | 'estado'> & { estado: string }): Promise<Mencao | null>;
  atualizarMencao(id: string, patch: Record<string, unknown>): Promise<void>;
  registrarNoCerebro(f: { client_id: string; area: string; categoria: string; texto: string; evidencia: string }): Promise<{ id: string | null; acao: string }>;
  avisarSala(sala: string, texto: string, clientId: string, chave: string): Promise<string | null>;
  /** Quando foi o último evento deste tipo (de qualquer assunto) e se o escritor falhou desde um momento. */
  ultimoEventoGeral(tipo: string): Promise<string | null>;
  escritorFalhouDesde(desde: string): Promise<boolean>;
}

// ─── A porta para o banco ───────────────────────────────────────

const COL_ASSUNTO = 'id, client_id, group_id, grupo_nome, tema, pergunta, para_que, contexto, marcar_numero, marcar_nome, marcar_numeros, marcar_nomes, o_que_conta, pode_perguntar_de_volta, prazo_horas, pedido_por, responder_para, idempotency_key, estado, pergunta_msg_id, perguntado_em, vence_em, lido_ate, envios_ao_cliente, perguntou_de_volta, itens, ouvidas, resposta, motivo, devolvido_em, fechado_em, criado_em, consulta, anexo, anexo_aprovacao_id';
const COL_ENVIO = 'id, assunto_id, tipo, destino, texto, texto_previa, mencoes, estado, message_id, criado_em, feito_em, mencao_id, client_id, group_id, grupo_nome, message_ids, despachado_em';
const COL_ARQUIVO = 'id, client_id, status, archived_at, visibility, sensitivity, agency_approval_status, mime_type, size_bytes, sha256, version, storage_bucket, storage_path';

function falhou(onde: string, error: { code?: string; message?: string } | null): never {
  console.error('[mcp intermediador]', onde, { code: error?.code });
  if (error?.code === '42P01' || error?.code === 'PGRST205' || error?.code === 'PGRST202') {
    throw new ErroDaFerramenta('intermediador_nao_instalado', 'O Intermediador ainda não foi instalado neste banco.', 'Falta aplicar a migration 20261125120000_intermediador_dos_grupos.', false);
  }
  throw new ErroDaFerramenta('falha_no_banco', `O Intermediador não respondeu agora (${onde}).`, 'Tente de novo em instantes.', true);
}

/** Leituras da imagem no banco e no Storage. Toda falha de leitura é lançada (passageira), sem detalhe do Storage. */
function portaDeImagensDoBanco(b: ReturnType<typeof db>): PortaDeImagens {
  return {
    config: configDoAmbiente,
    async aprovacao(id) {
      const { data, error } = await b.rpc('intermediador_aprovacao_da_imagem', { p_aprovacao_id: id });
      if (error) falhou('aprovação da imagem', error);
      return (data as AprovacaoDaImagem | null) ?? null;
    },
    async arquivo(id) {
      const { data, error } = await b.from('files').select(COL_ARQUIVO).eq('id', id).maybeSingle();
      if (error) falhou('arquivo da imagem', error);
      if (!data) return null;
      const f = data as unknown as Omit<ArquivoDaImagem, 'tem_revisao' | 'donos_do_objeto'>;
      const [revisao, donos] = await Promise.all([
        b.from('files').select('id').eq('revision_of_file_id', id).is('archived_at', null).limit(1),
        b.from('files').select('id, client_id').eq('storage_bucket', f.storage_bucket ?? '').eq('storage_path', f.storage_path ?? '').limit(2),
      ]);
      if (revisao.error) falhou('versão da imagem', revisao.error);
      if (donos.error) falhou('objeto da imagem', donos.error);
      return {
        ...f, size_bytes: f.size_bytes === null ? null : Number(f.size_bytes),
        tem_revisao: (revisao.data ?? []).length > 0, donos_do_objeto: (donos.data ?? []) as { id: string; client_id: string }[],
      };
    },
    async bytes(bucket, caminho) {
      // Nunca .download(): a leitura tem teto e tempo limite, e o link só vive aqui dentro.
      const { data, error } = await b.storage.from(bucket).createSignedUrl(caminho, VALIDADE_DO_LINK_S);
      if (error || !data?.signedUrl) falhou('bytes da imagem', null);
      try {
        return await baixarComTeto(data.signedUrl);
      } catch (err) {
        if (err instanceof ImagemGrandeDemais) throw err;
        return falhou('bytes da imagem', null);
      }
    },
    async assinar(bucket, caminho, segundos) {
      const { data, error } = await b.storage.from(bucket).createSignedUrl(caminho, segundos);
      if (error || !data?.signedUrl) falhou('link da imagem', null);
      return data.signedUrl;
    },
    async reivindicar(envioId, em) {
      const { data, error } = await b.from('intermediador_envios').update({ despachado_em: em })
        .eq('id', envioId).eq('estado', 'pendente').is('despachado_em', null).select('id').maybeSingle();
      if (error) falhou('despacho da imagem', error);
      return !!data;
    },
    async marcarExecutada(p) {
      const { error } = await b.rpc('operator_ordem_executada', {
        _operator_slug: p.operador, _approval_id: p.aprovacaoId, _evidence: `Imagem enviada no grupo do cliente (mensagem ${p.messageId}).`, _run_key: `intermediador:${p.envioId}`,
      });
      if (error) falhou('fechar a ordem', error);
    },
  };
}

export function portaDoBanco(): PortaDoIntermediador {
  const b = db();
  const esc = portaDoEscritorio();
  return {
    imagens: portaDeImagensDoBanco(b),
    agora: () => Date.now(),
    async quemChama(ctx, operator) {
      const eu = await quemChamaNoEscritorio(ctx, operator, esc);
      return { slug: eu.slug, grau: grauDe(eu) };
    },
    async operadorExiste(slug) {
      if (slug === DONO) return true;
      return (await esc.operadores()).some((o) => o.slug === slug && o.status !== 'archived' && o.status !== 'retired');
    },
    async grupoDoCliente(clientId) {
      const { data, error } = await b.rpc('intermediador_grupo_do_cliente', { p_client_id: clientId });
      if (error) falhou('grupo do cliente', error);
      const g = (data ?? [])[0] as { group_id: string; rotulo: string } | undefined;
      return g ?? null;
    },
    async pessoasDoGrupo(clientId) {
      const { data, error } = await b.rpc('intermediador_pessoas_do_grupo', { p_client_id: clientId });
      if (error) falhou('pessoas do grupo', error);
      return ((data ?? []) as { numero: string; nome: string | null; mensagens: number }[]).map((p) => ({ numero: p.numero, nome: p.nome, mensagens: Number(p.mensagens) }));
    },
    async mensagens(groupId, desde) {
      const { data, error } = await b.rpc('intermediador_mensagens', { p_group_id: groupId, p_desde: desde });
      if (error) falhou('mensagens do grupo', error);
      return (data ?? []) as MsgGrupo[];
    },
    async assunto(id) {
      const { data, error } = await b.from('intermediador_assuntos').select(COL_ASSUNTO).eq('id', id).maybeSingle();
      if (error) falhou('assunto', error);
      return (data as Assunto) ?? null;
    },
    async assuntoPorChave(chave) {
      const { data, error } = await b.from('intermediador_assuntos').select(COL_ASSUNTO).eq('idempotency_key', chave).maybeSingle();
      if (error) falhou('assunto', error);
      return (data as Assunto) ?? null;
    },
    async assuntos(f) {
      let q = b.from('intermediador_assuntos').select(COL_ASSUNTO).order('criado_em', { ascending: true }).limit(f.limite ?? 100);
      if (f.estados) q = q.in('estado', [...f.estados]);
      if (f.client_id) q = q.eq('client_id', f.client_id);
      if (f.de) q = q.or(`pedido_por.eq.${f.de},responder_para.eq.${f.de}`);
      if (f.desde) q = q.gte('criado_em', f.desde);
      const { data, error } = await q;
      if (error) falhou('assuntos', error);
      return (data ?? []) as Assunto[];
    },
    async criarAssunto(a) {
      const { data, error } = await b.from('intermediador_assuntos').insert(a).select(COL_ASSUNTO).single();
      // Com imagem, a repetição é a chave do pedido ou a aprovação (índice único): quem chama separa as duas.
      if (error?.code === '23505' && a.anexo) throw aprovacaoJaUsada();
      if (error) falhou('criar assunto', error);
      return data as Assunto;
    },
    async atualizarAssunto(id, patch, seEstado) {
      let q = b.from('intermediador_assuntos').update({ ...patch, atualizado_em: new Date().toISOString() }).eq('id', id);
      if (seEstado) q = q.in('estado', [...seEstado]);
      const { data, error } = await q.select(COL_ASSUNTO).maybeSingle();
      if (error?.code === '23505') return null; // outro assunto já abriu no grupo
      if (error) falhou('atualizar assunto', error);
      return (data as Assunto) ?? null;
    },
    async envios(f) {
      let q = b.from('intermediador_envios').select(COL_ENVIO).order('criado_em', { ascending: true }).limit(50);
      if (f.assunto_id) q = q.eq('assunto_id', f.assunto_id);
      if (f.estado) q = q.eq('estado', f.estado);
      const { data, error } = await q;
      if (error) falhou('envios', error);
      return (data ?? []) as Envio[];
    },
    async envio(id) {
      const { data, error } = await b.from('intermediador_envios').select(COL_ENVIO).eq('id', id).maybeSingle();
      if (error) falhou('envio', error);
      return (data as Envio) ?? null;
    },
    async criarEnvio(e) {
      const { data, error } = await b.from('intermediador_envios').insert(e).select(COL_ENVIO).single();
      if (error?.code === '23505') return null; // esse tipo já saiu neste assunto
      if (error) falhou('criar envio', error);
      return data as Envio;
    },
    async atualizarEnvio(id, patch, seEstado) {
      let q = b.from('intermediador_envios').update(patch).eq('id', id);
      if (seEstado) q = q.eq('estado', seEstado);
      const { data, error } = await q.select(COL_ENVIO).maybeSingle();
      if (error) falhou('atualizar envio', error);
      return (data as Envio) ?? null;
    },
    async ultimoEnvioNoGrupo(groupId) {
      const { data: ids, error: e1 } = await b.from('intermediador_assuntos').select('id').eq('group_id', groupId).order('criado_em', { ascending: false }).limit(20);
      if (e1) falhou('último envio', e1);
      const lista = (ids ?? []).map((x: { id: string }) => x.id);
      if (!lista.length) return null;
      const { data, error } = await b.from('intermediador_envios').select('criado_em').in('assunto_id', lista).eq('destino', 'grupo')
        .not('estado', 'in', '(cancelado,previa)').order('criado_em', { ascending: false }).limit(1);
      if (error) falhou('último envio', error);
      return (data?.[0] as { criado_em: string } | undefined)?.criado_em ?? null;
    },
    async evento(assuntoId, tipo, dados = {}) {
      const { error } = await b.from('intermediador_eventos').insert({ assunto_id: assuntoId, tipo, dados });
      if (error) console.error('[mcp intermediador] evento', { code: error.code });
    },
    async devolver(a, texto) {
      const chave = `intermediador:${a.id}:${a.estado}`;
      const ja = await esc.mensagemPorChave(SLUG_DO_INTERMEDIADOR, chave);
      if (ja) return ja.id;
      const conversa = await esc.criarConversa({
        tipo: 'direta', grupo_id: null, assunto: `Cliente: ${a.tema}`.slice(0, 160), client_id: a.client_id, task_id: null, criada_por: SLUG_DO_INTERMEDIADOR,
      });
      const m = await esc.gravarMensagem({
        conversa_id: conversa.id, de_slug: SLUG_DO_INTERMEDIADOR, de_tipo: 'operador', para_slug: a.responder_para, grupo_id: null,
        corpo: texto, responde_a: null, client_id: a.client_id, task_id: null, idempotency_key: chave,
      });
      return m.id;
    },
    async consultarAgente(a, para, texto) {
      const chave = `intermediador:${a.id}:consulta`;
      const ja = await esc.mensagemPorChave(SLUG_DO_INTERMEDIADOR, chave);
      if (ja) return ja.id;
      const conversa = await esc.criarConversa({
        tipo: 'direta', grupo_id: null, assunto: `Dúvida do cliente: ${a.tema}`.slice(0, 160), client_id: a.client_id, task_id: null, criada_por: SLUG_DO_INTERMEDIADOR,
      });
      const m = await esc.gravarMensagem({
        conversa_id: conversa.id, de_slug: SLUG_DO_INTERMEDIADOR, de_tipo: 'operador', para_slug: para, grupo_id: null,
        corpo: texto, responde_a: null, client_id: a.client_id, task_id: null, idempotency_key: chave,
      });
      return m.id;
    },
    jev: (state, questions) => jevPerguntar({ state, questions }),
    async memoriaDoCliente(clientId) {
      try {
        const l = await lerCerebro(b as unknown as Parameters<typeof lerCerebro>[0], clientId);
        return [...l.fatos].sort((x, y) => String(y.criado_em ?? '').localeCompare(String(x.criado_em ?? ''))).slice(0, 15).map((f) => f.texto.slice(0, 240));
      } catch {
        return [];
      }
    },
    async contextoDoCliente(clientId) {
      const [{ data }, dossie] = await Promise.all([
        b.from('profiles').select('company_name, full_name').eq('id', clientId).maybeSingle(),
        lerDossie(b as unknown as Parameters<typeof lerDossie>[0], clientId, 2500).catch(() => null),
      ]);
      const p = data as { company_name: string | null; full_name: string | null } | null;
      return { nome: p?.company_name || p?.full_name || 'cliente', dossie };
    },
    async escrever(p) {
      const chave = await hashDoPedido(p.sistema, p.usuario);
      // A reserva já escreveu este mesmo pedido? Usa (não gasta o motor de novo).
      const { data: ja } = await b.from('intermediador_escritas').select('id, estado, texto, criado_em').eq('chave', chave).maybeSingle();
      const escrita = ja as { id: string; estado: string; texto: string | null; criado_em: string } | null;
      if (escrita?.estado === 'feita' && escrita.texto) return escrita.texto;
      if (escrita?.estado === 'falhou') return null;
      if (escrita?.estado === 'pendente') {
        if (Date.now() - Date.parse(escrita.criado_em) < ESPERA_DA_RESERVA_MS) return { pendente: true };
        await b.from('intermediador_escritas').update({ estado: 'falhou', motivo: 'a reserva não respondeu a tempo', feito_em: new Date().toISOString() }).eq('id', escrita.id).eq('estado', 'pendente');
        return null;
      }
      const r = await escreverComModeloDaCentral({
        clientId: p.clientId, sistema: p.sistema, usuario: p.usuario, escolha: escolhaDoModelo(undefined, undefined),
        temperatura: 0.6, maxTokensSaida: 600, criadoPor: null, referencia: { tipo: 'intermediador_assunto', id: p.assuntoId },
      }).catch((e) => {
        console.error('[mcp intermediador] escrever', { erro: e instanceof Error ? e.message.slice(0, 80) : 'erro' });
        return null;
      });
      const texto = r?.texto?.trim();
      if (texto) return texto;
      // Motor do painel fora (ex.: OpenRouter sem crédito): pede à reserva do VPS.
      const { error } = await b.from('intermediador_escritas').insert({ chave, referencia: p.assuntoId, sistema: p.sistema, usuario: p.usuario });
      if (error && error.code !== '23505') return null;
      return { pendente: true };
    },
    async escritasPendentes(limite) {
      const { data, error } = await b.from('intermediador_escritas').select('id, sistema, usuario').eq('estado', 'pendente')
        .gte('criado_em', new Date(Date.now() - ESPERA_DA_RESERVA_MS).toISOString()).order('criado_em', { ascending: true }).limit(limite);
      if (error) return [];
      return (data ?? []) as { id: string; sistema: string; usuario: string }[];
    },
    async concluirEscrita(id, r) {
      const { data, error } = await b.from('intermediador_escritas').update({
        estado: r.texto ? 'feita' : 'falhou', texto: r.texto ?? null, motivo: r.motivo ?? null, quem_escreveu: r.quem ?? null, feito_em: new Date().toISOString(),
      }).eq('id', id).eq('estado', 'pendente').select('id').maybeSingle();
      if (error) falhou('concluir escrita', error);
      return !!data;
    },
    async mencoesNovas(desde) {
      const { data, error } = await b.rpc('intermediador_mencoes_novas', { p_desde: desde, p_marcas: [...MARCAS_DO_ASSISTENTE] });
      if (error) falhou('menções', error);
      return (data ?? []) as MsgMencao[];
    },
    async registrarMencao(m) {
      const COLS = 'id, provider_message_id, client_id, group_id, grupo_nome, autor_papel, autor_numero, autor_nome, texto, ocorreu_em, estado, tentativas';
      const { data, error } = await b.from('intermediador_mencoes').insert(m).select(COLS).maybeSingle();
      if (error?.code === '23505') {
        // Já registrada: só volta se ainda está esperando nova tentativa (o escritor não tinha respondido).
        const { data: ja } = await b.from('intermediador_mencoes').select(COLS).eq('provider_message_id', m.provider_message_id).eq('estado', 'nova').maybeSingle();
        return (ja as Mencao) ?? null;
      }
      if (error) falhou('registrar menção', error);
      return (data as Mencao) ?? null;
    },
    async atualizarMencao(id, patch) {
      const { error } = await b.from('intermediador_mencoes').update({ atualizado_em: new Date().toISOString(), ...patch }).eq('id', id);
      if (error) falhou('atualizar menção', error);
    },
    async registrarNoCerebro(f) {
      const r = await registrarAprendizado(b as unknown as Parameters<typeof registrarAprendizado>[0], {
        client_id: f.client_id, area: f.area as never, categoria: f.categoria as never, texto: f.texto, motivo: null,
        evidencia: f.evidencia, referencia_id: null, valido_dias: undefined, fonte: 'grupo-whatsapp', criado_por: null,
      } as never, { julgar: async (state, questions) => (await jevPerguntar({ state, questions }, { timeoutMs: 12_000 })).answers as never });
      return { id: (r as { id?: string | null }).id ?? null, acao: String((r as { acao?: string }).acao ?? 'gravado') };
    },
    async avisarSala(sala, texto, clientId, chave) {
      const ja = await esc.mensagemPorChave(SLUG_DO_INTERMEDIADOR, chave);
      if (ja) return ja.id;
      const g = (await esc.grupos()).find((x) => x.slug === sala && x.ativo);
      if (!g) return null;
      const conversa = await esc.criarConversa({ tipo: 'grupo', grupo_id: g.id, assunto: 'Pedido do cliente no grupo', client_id: clientId, task_id: null, criada_por: SLUG_DO_INTERMEDIADOR });
      const m = await esc.gravarMensagem({ conversa_id: conversa.id, de_slug: SLUG_DO_INTERMEDIADOR, de_tipo: 'operador', para_slug: null, grupo_id: g.id,
        corpo: texto.slice(0, 3900), responde_a: null, client_id: clientId, task_id: null, idempotency_key: chave });
      return m.id;
    },
    async ultimoEventoGeral(tipo) {
      const { data, error } = await b.from('intermediador_eventos').select('em').eq('tipo', tipo).order('em', { ascending: false }).limit(1);
      if (error) return null;
      return (data?.[0] as { em: string } | undefined)?.em ?? null;
    },
    async escritorFalhouDesde(desde) {
      const { data, error } = await b.from('intermediador_eventos').select('id').eq('tipo', 'texto_segurado').gte('em', desde).ilike('dados->>motivo', '%escritor%').limit(1);
      if (error) return false;
      return (data ?? []).length > 0;
    },
    async ultimoEvento(assuntoId, tipo) {
      const { data, error } = await b.from('intermediador_eventos').select('em').eq('assunto_id', assuntoId).eq('tipo', tipo).order('em', { ascending: false }).limit(1);
      if (error) return null;
      return (data?.[0] as { em: string } | undefined)?.em ?? null;
    },
  };
}

// ─── Auxiliares ─────────────────────────────────────────────────

const erroDeEntrada = (e: z.ZodError) =>
  new ErroDaFerramenta('entrada_invalida', `Entrada inválida: ${e.issues.map((i) => `${i.path.join('.') || '(raiz)'}: ${i.message}`).join('; ')}`, null, false);
const aprovacaoJaUsada = () => new ErroDaFerramenta('aprovacao_ja_usada', 'Esta aprovação já abriu um envio de imagem. Cada aprovação vale uma vez.', 'Peça outra aprovação ao dono.', false);
const iso = (ms: number) => new Date(ms).toISOString();
const ehAdmin = (ctx: AuthContext) => ctx.scopes.includes('admin');
const primeiroNome = (n: string | null) => (n ?? '').trim().split(/\s+/)[0] || 'a pessoa marcada';
const virgula = (x: number) => x.toFixed(2).replace('.', ',');

/** As pessoas marcadas no assunto (as antigas só tinham uma). */
export function marcadosDe(a: Pick<Assunto, 'marcar_numero' | 'marcar_nome' | 'marcar_numeros' | 'marcar_nomes'>) {
  const numeros = a.marcar_numeros?.length ? a.marcar_numeros : [a.marcar_numero];
  return numeros.map((numero, i) => ({ numero, nome: (a.marcar_numeros?.length ? a.marcar_nomes?.[i] : a.marcar_nome) || null }));
}

/** 2.49: o resultado da semana gravado quando um assunto de resultado fecha (null se não houver). */
export function resultadoDe(a: Pick<Assunto, 'resposta'>): Record<string, unknown> | null {
  const r = (a.resposta as Record<string, unknown> | null)?.resultado_da_semana as Record<string, unknown> | undefined;
  return r && typeof r === 'object' && r.resumo ? r : null;
}

/** Os resultados das últimas semanas do cliente, mais recentes primeiro (o agente entende cada semana). */
export async function resultadosDoCliente(porta: PortaDoIntermediador, clientId: string, dias = 60) {
  const desde = iso(porta.agora() - dias * 86_400_000);
  return (await porta.assuntos({ client_id: clientId, estados: ['respondido', 'respondido_em_parte'], desde, limite: 200 }))
    .map((a) => ({ a, r: resultadoDe(a) })).filter((x) => !!x.r)
    .sort((x, y) => String(y.a.fechado_em ?? '').localeCompare(String(x.a.fechado_em ?? '')))
    .map(({ a, r }) => ({ assunto_id: a.id, tema: a.tema, fechado_em: a.fechado_em, ...r }));
}

/** O texto do último resultado (até 21 dias), para o escritor lembrar como gente ("semana passada vocês..."). */
async function ultimoResultado(porta: PortaDoIntermediador, clientId: string, menos?: string): Promise<string | null> {
  const r = (await resultadosDoCliente(porta, clientId, MEMORIA_DO_RESULTADO_MS / 86_400_000)).find((x) => x.assunto_id !== menos);
  if (!r) return null;
  const s = r as Record<string, unknown>;
  return `semana de ${String((s.semana as { rotulo?: string } | undefined)?.rotulo ?? '')}: ${String(s.resumo)}`.slice(0, 400);
}

/** O que o agente vê do assunto: nunca o número de quem foi marcado. */
export function mostrarAssunto(a: Assunto) {
  return {
    assunto_id: a.id, estado: a.estado, client_id: a.client_id, grupo: a.grupo_nome, tema: a.tema, pergunta: a.pergunta,
    ...(a.anexo ? { com_imagem: true } : {}),
    marcado: marcadosDe(a).map((p) => primeiroNome(p.nome)).join(', '), o_que_conta: a.o_que_conta, pedido_por: a.pedido_por, responder_para: a.responder_para,
    perguntado_em: a.perguntado_em, vence_em: a.vence_em, mensagens_ao_cliente: a.envios_ao_cliente,
    ouvidas: a.ouvidas.map((o) => ({ como: o.como, tipo: o.tipo, texto: o.texto, em: o.em })),
    ...(a.resposta ? { resposta: a.resposta } : {}), ...(resultadoDe(a) ? { resultado_da_semana: resultadoDe(a) } : {}), ...(a.motivo ? { motivo: a.motivo } : {}), fechado_em: a.fechado_em,
    ...(a.consulta ? { consulta: { para: a.consulta.para, pergunta_do_cliente: a.consulta.pergunta, perguntou_em: a.consulta.perguntou_em, respondida: !!a.consulta.respondida_em, ...(a.consulta.resposta ? { resposta: a.consulta.resposta } : {}), ...(a.consulta.nao_sabe ? { nao_sabe: true } : {}) } } : {}),
  };
}

function respostaEstruturada(a: Assunto, n: Notas | null, estado: string) {
  return {
    estado,
    tema: a.tema,
    pergunta: a.pergunta,
    quem_respondeu: a.ouvidas.length ? `${primeiroNome(a.ouvidas[a.ouvidas.length - 1].quem)} (cliente)` : null,
    o_que_o_cliente_disse: a.ouvidas.map((o) => ({ mensagem_id: o.id, como: o.como, tipo: o.tipo, texto: o.texto, em: o.em })),
    itens: a.o_que_conta.map((item, i) => ({ item, coberto: n ? n.itens[i] >= CORTE : false, nota: n ? Number(n.itens[i].toFixed(2)) : null })),
    ...(n ? { nota_relacao: n.relacao, nota_precisa_de_humano: Number(n.humano.toFixed(2)) } : {}),
  };
}

function textoDaDevolucao(a: Assunto, r: ReturnType<typeof respostaEstruturada>) {
  const titulo: Record<string, string> = {
    respondido: 'respondeu', respondido_em_parte: 'respondeu em parte', vencido: 'não respondeu no prazo',
    precisa_do_almir: 'pediu algo que é do Almir',
  };
  const linhas = [r.estado === 'previa'
    ? `${a.grupo_nome}: em prévia, a pergunta sobre "${a.tema}" foi só ao WhatsApp do Almir; nada saiu no grupo.`
    : a.anexo && r.estado === 'cancelado' ? `${a.grupo_nome}: a imagem sobre "${a.tema}" não foi enviada.`
    : a.anexo && r.estado === 'vencido' && !a.perguntado_em ? `${a.grupo_nome}: a imagem sobre "${a.tema}" venceu na fila e não foi enviada.`
    : a.anexo && r.estado === 'precisa_do_almir' && !a.perguntado_em ? `${a.grupo_nome}: não deu para confirmar se a imagem sobre "${a.tema}" saiu.`
    : `${a.grupo_nome}: o cliente ${titulo[r.estado] ?? r.estado} sobre "${a.tema}".`];
  if (r.o_que_o_cliente_disse.length) linhas.push('', 'O que disse:', ...r.o_que_o_cliente_disse.map((o) => `- ${o.texto}`));
  if (r.o_que_o_cliente_disse.length) linhas.push('', 'Itens:', ...r.itens.map((i) => `- ${i.item}: ${i.coberto ? 'respondido' : 'faltou'}${i.nota === null ? '' : ` (${virgula(i.nota)})`}`));
  if (a.motivo) linhas.push('', `Motivo: ${a.motivo}`);
  linhas.push('', `Detalhe: aceleriq_intermediador_estado assunto_id="${a.id}".`);
  return linhas.join('\n').slice(0, 3900);
}

// ─── 1) Pedir ───────────────────────────────────────────────────

const pedirSchema = z.object({
  operator: z.string().max(40).optional(),
  client_id: z.string().regex(UUID),
  tema: z.string().trim().min(3).max(120),
  pergunta: z.string().trim().min(8).max(400),
  para_que: z.string().trim().min(3).max(160).optional(),
  contexto: z.string().trim().min(3).max(1000).optional(),
  marcar: z.string().max(80).optional(),
  o_que_conta: z.array(z.string().trim().min(2).max(120)).min(1).max(4),
  pode_perguntar_de_volta: z.boolean().optional(),
  prazo_horas: z.number().int().min(2).max(72).optional(),
  responder_para: z.string().max(40).optional(),
  idempotency_key: z.string().min(8).max(128),
  anexo: z.object({ arquivo_id: z.string().regex(UUID), aprovacao_id: z.string().regex(UUID) }).strict().optional(),
}).strict();

/** A legenda passa pela mesma conferência do texto (código e Jev), sem ser reescrita. */
async function conferirLegenda(porta: PortaDoIntermediador, d: z.infer<typeof pedirSchema>, groupId: string) {
  const recusar = (motivo: string) => new ErroDaFerramenta('legenda_recusada', `A legenda não pode sair assim: ${motivo}.`, 'Ajuste a legenda e peça outra aprovação ao dono.', false);
  if (legendaComTruque(d.pergunta)) throw recusar('tem menção, marcador ou caractere invisível');
  const limpo = limparTexto(d.pergunta, 'pergunta');
  if (limpo.problema) throw recusar(limpo.problema);
  let problema: string | null;
  try {
    const [c, recentes] = await Promise.all([porta.contextoDoCliente(d.client_id), porta.mensagens(groupId, iso(porta.agora() - 3 * 86_400_000))]);
    const conversa = recentes.slice(-14).map((m) => `${m.papel === 'bot' ? 'Aceleriq' : String(m.papel ?? '').startsWith('agencia') ? 'Almir (agência)' : 'cliente'}: ${conteudoDe(m).slice(0, 280)}`);
    const q = perguntasDoTexto('pergunta', d.o_que_conta);
    const r = await porta.jev({
      mensagem: d.pergunta, mensagens_em_sequencia: [d.pergunta], contexto: c.dossie ?? '', conversa_recente: conversa,
      pedido: { tema: d.tema, pergunta: d.pergunta, para_que: d.para_que ?? null, contexto_do_agente: d.contexto ?? null, pontos: d.o_que_conta },
    }, q);
    problema = problemaDoTexto(Object.fromEntries(Object.keys(q).map((k) => [k, probabilidadeNoul(r.answers[k]) ?? (k === 'promete' ? 1 : 0)])));
  } catch {
    throw new ErroDaFerramenta('conferencia_indisponivel', 'Não deu para conferir a legenda agora. Nada foi aberto.', 'Tente de novo em instantes.', true);
  }
  if (problema) throw recusar(problema);
}

/** O que a aprovação precisa dizer para este assunto (usado no despacho). */
const esperadoDoAssunto = (a: Assunto) => ({
  aprovacao_id: a.anexo_aprovacao_id ?? '', operador: a.pedido_por, client_id: a.client_id, group_id: a.group_id,
  arquivo_id: a.anexo?.arquivo_id ?? '', legenda: a.pergunta, idempotency_key: a.idempotency_key, ...(a.anexo ? { anexo: a.anexo } : {}),
});

export async function intermediadorPedir(input: unknown, ctx: AuthContext, porta: PortaDoIntermediador = portaDoBanco()) {
  const p = pedirSchema.safeParse(input ?? {});
  if (!p.success) throw erroDeEntrada(p.error);
  const d = p.data;
  const eu = await porta.quemChama(ctx, d.operator);
  assertClientAccess(ctx, d.client_id);

  const ja = await porta.assuntoPorChave(d.idempotency_key);
  const repetido = (x: Assunto) => ({ ok: true, repetido: true, ...mostrarAssunto(x), aviso: 'Este pedido já existia com a mesma idempotency_key. Nada novo foi aberto.' });
  const mesmaImagem = (x: Assunto) => x.client_id === d.client_id && x.pergunta === d.pergunta && x.anexo_aprovacao_id === d.anexo?.aprovacao_id && x.anexo?.arquivo_id === d.anexo?.arquivo_id;
  if (ja && d.anexo && !mesmaImagem(ja)) throw new ErroDaFerramenta('conflito_de_chave', 'Esta idempotency_key já é de outro pedido. Nada foi aberto.', null, false);
  if (ja) return repetido(ja);

  if (d.anexo && !imagensConfiguradas(porta.imagens)) {
    throw new ErroDaFerramenta('imagem_desligada', 'O envio de imagem pelo Intermediador está desligado. Nada foi aberto.', 'O pedido só de texto continua funcionando, sem anexo.', false);
  }

  if (d.contexto && pareceTerSegredo(d.contexto)) throw new ErroDaFerramenta('tem_segredo', 'O contexto parece ter senha, token ou chave. Nada foi aberto.', null, false);
  for (const t of [d.tema, d.pergunta, d.para_que ?? '', ...d.o_que_conta].filter(Boolean)) {
    if (pareceTerSegredo(t)) throw new ErroDaFerramenta('tem_segredo', 'O pedido parece ter senha, token ou chave. Nada foi aberto.', null, false);
    const motivo = perguntaProibida(t);
    if (motivo) {
      const dica: Record<string, string> = {
        termo_interno: 'Escreva como para o cliente: sem nome de agente, ferramenta ou termo interno.',
        assunto_do_almir: 'Cobrança, contrato, desconto e orçamento são com o Almir: use aceleriq_marcar_precisa_de_voce.',
        travessao: 'Troque o travessão por vírgula ou ponto.',
        link: 'Sem link na pergunta; descreva a peça pelo nome.',
      };
      throw new ErroDaFerramenta(`pergunta_recusada_${motivo}`, `A pergunta não pode sair assim (${motivo}).`, dica[motivo] ?? null, false);
    }
  }

  const responder = (d.responder_para ?? eu.slug).trim().toLowerCase();
  if (!(await porta.operadorExiste(responder))) throw new ErroDaFerramenta('nao_encontrado', `"${responder}" não está no cadastro de agentes.`, 'Confira em aceleriq_escritorio_diretorio.', false);

  const grupo = await porta.grupoDoCliente(d.client_id);
  if (!grupo) throw new ErroDaFerramenta('sem_grupo', 'Este cliente não tem grupo de WhatsApp lido pela Aceleriq.', 'O intermediador só pergunta em grupo que o leitor dos grupos já lê. Peça ao Almir para liberar o grupo.', false);
  const pessoas = await porta.pessoasDoGrupo(d.client_id);
  const escolhidas = escolherPessoas(pessoas, d.marcar);
  const pessoa = escolhidas[0];
  if (!pessoa) {
    const nomes = pessoas.map((x) => primeiroNome(x.nome)).filter((n, i, l) => l.indexOf(n) === i).slice(0, 8);
    throw new ErroDaFerramenta('sem_pessoa', d.marcar ? `Ninguém do cliente chamado "${d.marcar}" falou no grupo nos últimos 60 dias.` : 'Ninguém do cliente falou no grupo nos últimos 60 dias.',
      nomes.length ? `Quem fala no grupo: ${nomes.join(', ')}. Use marcar com um desses nomes, ou "dono".` : 'Sem pessoa conhecida não dá para marcar ninguém.', false);
  }

  // Imagem: a aprovação do dono, o arquivo e os bytes são conferidos antes de abrir (e de novo no despacho).
  let imagem: Extract<Conferencia, { ok: true }> | null = null;
  if (d.anexo && porta.imagens) {
    const c = await conferirImagem(porta.imagens, {
      aprovacao_id: d.anexo.aprovacao_id, operador: eu.slug, client_id: d.client_id, group_id: grupo.group_id,
      arquivo_id: d.anexo.arquivo_id, legenda: d.pergunta, idempotency_key: d.idempotency_key,
    }, porta.agora());
    if (!c.ok) throw new ErroDaFerramenta(c.motivo, `A imagem não pode ser enviada (${c.motivo}). Nada foi aberto.`, 'Confira o arquivo e a aprovação contatar_cliente do dono para este envio exato.', false);
    await conferirLegenda(porta, d, grupo.group_id);
    imagem = c;
  }

  // 2.49.1: autoria de peça da agência não se pergunta ao cliente (muitas são feitas com IA ou banco de imagens).
  let pecaDaAgencia = 0;
  try {
    pecaDaAgencia = probabilidadeNoul((await porta.jev({ pedido: { tema: d.tema, pergunta: d.pergunta, pontos: d.o_que_conta } }, perguntaSobrePecaDaAgencia())).answers.peca_da_agencia) ?? 0;
  } catch {
    await porta.evento(null, 'peca_da_agencia_sem_jev', { tema: d.tema });
  }
  if (pecaDaAgencia >= CORTE_DA_PECA_DA_AGENCIA) {
    throw new ErroDaFerramenta('pergunta_recusada_peca_da_agencia', 'Não pergunto ao cliente se uma peça nossa é dele: muitas imagens e vídeos são feitos pela agência com IA ou banco de imagens.',
      'Veja o que já se sabe em aceleriq_cerebro_do_cliente e nos arquivos do cliente; se a dúvida continuar, pergunte ao Almir pelo Escritório, nunca ao cliente.', false);
  }

  // 2.49 (pedido do Almir, 30/11): a mesma pergunta não vai duas vezes ao cliente na mesma semana.
  const daSemana = await mesmoAssuntoDaSemana(porta, d, eu.slug);
  if (daSemana) return daSemana;
  const semanaAnteriorDoCliente = (await resultadosDoCliente(porta, d.client_id))[0] ?? null;

  let a: Assunto;
  try {
    a = await porta.criarAssunto({
      client_id: d.client_id, group_id: grupo.group_id, grupo_nome: grupo.rotulo, tema: d.tema, pergunta: d.pergunta, para_que: d.para_que ?? null, contexto: d.contexto ?? null,
      marcar_numero: pessoa.numero, marcar_nome: pessoa.nome, marcar_numeros: escolhidas.map((p) => p.numero), marcar_nomes: escolhidas.map((p) => p.nome ?? ''), o_que_conta: d.o_que_conta,
      pode_perguntar_de_volta: d.pode_perguntar_de_volta ?? true, prazo_horas: d.prazo_horas ?? 24,
      pedido_por: eu.slug, responder_para: responder, idempotency_key: d.idempotency_key,
      ...(imagem ? { anexo: imagem.anexo, anexo_aprovacao_id: imagem.aprovacao.id } : {}),
    });
  } catch (err) {
    // Dois pedidos iguais ao mesmo tempo: o segundo recebe o primeiro. Outra chave com a mesma aprovação é recusada.
    const igual = imagem && err instanceof ErroDaFerramenta && err.codigo === 'aprovacao_ja_usada' ? await porta.assuntoPorChave(d.idempotency_key) : null;
    if (igual && mesmaImagem(igual)) return repetido(igual);
    throw err;
  }
  await porta.evento(a.id, 'pedido', { por: eu.slug });
  if (ctx.resultRefHolder) ctx.resultRefHolder.value = `intermediador_assuntos:${a.id}`;
  const fila = (await porta.assuntos({ estados: ['na_fila', ...ESTADOS_ABERTOS] })).filter((x) => x.group_id === a.group_id && x.id !== a.id);
  return {
    ok: true,
    ...mostrarAssunto(a),
    na_frente: fila.length,
    ...(semanaAnteriorDoCliente ? { ultimo_resultado_do_cliente: semanaAnteriorDoCliente } : {}),
    como_acompanhar: 'A resposta chega na sua caixa do Escritório (aceleriq_escritorio_caixa). O estado a qualquer hora: aceleriq_intermediador_estado.',
    quando: 'Pergunta nova sai em dia útil, das 8h às 19h, quando o grupo estiver livre.',
  };
}

const RESPONDIDOS = ['respondido', 'respondido_em_parte'];

/**
 * 2.49: antes de abrir, o Jev olha os pedidos dos últimos 7 dias do mesmo cliente. Mesmo assunto já respondido: o agente
 * recebe a resposta guardada e nada vai ao cliente. Aberto ou na fila: junta ao que existe. Já perguntado e sem
 * resposta (vencido, com o Almir): não pergunta de novo. Jev fora do ar: abre normalmente (o resto das travas segue).
 */
async function mesmoAssuntoDaSemana(porta: PortaDoIntermediador, d: z.infer<typeof pedirSchema>, por: string) {
  const desde = porta.agora() - JANELA_DA_SEMANA_MS;
  const recentes = (await porta.assuntos({ client_id: d.client_id, desde: iso(desde), limite: 200 }))
    .filter((x) => x.estado !== 'cancelado' && x.estado !== 'previa' && Date.parse(x.criado_em) >= desde);
  if (!recentes.length) return null;
  let igual: Assunto | null;
  try {
    const { state, questions } = perguntasDoMesmoAssunto({ tema: d.tema, pergunta: d.pergunta, o_que_conta: d.o_que_conta }, recentes);
    igual = lerMesmoAssunto(await porta.jev(state, questions), recentes);
  } catch {
    await porta.evento(null, 'semana_sem_jev', { por, tema: d.tema });
    return null;
  }
  if (!igual) return null;
  let a = (await porta.assunto(igual.id)) ?? igual;
  await porta.evento(a.id, 'pedido_repetido_na_semana', { por, chave: d.idempotency_key, tema: d.tema });
  if (RESPONDIDOS.includes(a.estado)) {
    return { ok: true, ja_respondido_na_semana: true, ...mostrarAssunto(a), aviso: `O cliente já respondeu isto em ${String(a.fechado_em ?? '').slice(0, 10)}; nada foi perguntado de novo. O que ele disse está em "resposta".` };
  }
  // Imagem não se mistura: a legenda aprovada não ganha pontos, e um pedido de imagem não vira texto de outro assunto.
  if ((d.anexo || a.anexo) && (a.estado === 'na_fila' || (ESTADOS_ABERTOS as readonly string[]).includes(a.estado))) {
    return { ok: true, ja_pedido_na_semana: true, ...mostrarAssunto(a), aviso: `Já há um pedido igual em andamento (de ${a.pedido_por}). Nada novo foi aberto e nada foi juntado a ele.` };
  }
  if (a.estado === 'na_fila') {
    const pontos = [...new Set([...a.o_que_conta, ...d.o_que_conta])].slice(0, 4);
    const contexto = [a.contexto, d.contexto].filter(Boolean).join('\n').slice(0, 1000) || null;
    a = (await porta.atualizarAssunto(a.id, { o_que_conta: pontos, contexto }, ['na_fila'])) ?? a;
  }
  if (a.estado === 'na_fila' || (ESTADOS_ABERTOS as readonly string[]).includes(a.estado)) {
    return { ok: true, juntado: true, ...mostrarAssunto(a), aviso: `Já havia um pedido igual nesta semana (de ${a.pedido_por}); juntei a ele em vez de perguntar de novo. A resposta vai para ${a.responder_para}; acompanhe com aceleriq_intermediador_estado.` };
  }
  return { ok: true, ja_perguntado_na_semana: true, ...mostrarAssunto(a), aviso: `Isto já foi perguntado ao cliente nesta semana (terminou como ${a.estado}); não pergunto de novo. Se for mesmo preciso, fale com o Almir.` };
}

// ─── 2) Estado ──────────────────────────────────────────────────

const estadoSchema = z.object({
  operator: z.string().max(40).optional(),
  assunto_id: z.string().regex(UUID).optional(),
  client_id: z.string().regex(UUID).optional(),
  abertos: z.boolean().optional(),
  limite: z.number().int().min(1).max(50).optional(),
}).strict();

export async function intermediadorEstado(input: unknown, ctx: AuthContext, porta: PortaDoIntermediador = portaDoBanco()) {
  const p = estadoSchema.safeParse(input ?? {});
  if (!p.success) throw erroDeEntrada(p.error);
  const d = p.data;
  const eu = await porta.quemChama(ctx, d.operator);
  const veTudo = ehAdmin(ctx) || eu.grau === 'orquestrador' || QUEM_RODA.has(eu.slug);
  const pode = (a: Assunto) => veTudo || a.pedido_por === eu.slug || a.responder_para === eu.slug;
  if (d.assunto_id) {
    const a = await porta.assunto(d.assunto_id);
    if (!a || !pode(a)) throw new ErroDaFerramenta('nao_encontrado', 'Assunto não encontrado para você.', 'Só quem pediu, quem recebe a resposta e os orquestradores veem o assunto.', false);
    assertClientAccess(ctx, a.client_id);
    return mostrarAssunto(a);
  }
  if (d.client_id) assertClientAccess(ctx, d.client_id);
  const lista = (await porta.assuntos({ estados: d.abertos ? ['na_fila', ...ESTADOS_ABERTOS] : undefined, client_id: d.client_id, de: veTudo ? undefined : eu.slug, limite: 200 }))
    .filter(pode).reverse().slice(0, d.limite ?? 20);
  return { assuntos: lista.map(mostrarAssunto), ...(d.client_id ? { resultados_das_semanas: (await resultadosDoCliente(porta, d.client_id)).slice(0, 8) } : {}) };
}

// ─── 3) Cancelar ────────────────────────────────────────────────

const cancelarSchema = z.object({ operator: z.string().max(40).optional(), assunto_id: z.string().regex(UUID), motivo: z.string().trim().min(3).max(200) }).strict();

export async function intermediadorCancelar(input: unknown, ctx: AuthContext, porta: PortaDoIntermediador = portaDoBanco()) {
  const p = cancelarSchema.safeParse(input ?? {});
  if (!p.success) throw erroDeEntrada(p.error);
  const eu = await porta.quemChama(ctx, p.data.operator);
  const a = await porta.assunto(p.data.assunto_id);
  if (!a) throw new ErroDaFerramenta('nao_encontrado', 'Assunto não encontrado.', null, false);
  if (a.pedido_por !== eu.slug && !ehAdmin(ctx) && eu.grau !== 'orquestrador') throw new ErroDaFerramenta('nao_e_seu', 'Só quem pediu (ou um orquestrador) cancela.', null, false);
  const abertos = ['na_fila', ...ESTADOS_ABERTOS];
  const doAssunto = await porta.envios({ assunto_id: a.id });
  const jaSaiu = doAssunto.some((e) => e.destino === 'grupo' && e.estado === 'enviado');
  const feito = await porta.atualizarAssunto(a.id, { estado: 'cancelado', motivo: p.data.motivo, fechado_em: iso(porta.agora()) }, abertos);
  if (!feito) return { ok: true, ja_fechado: true, estado: a.estado };
  let entregue = false;
  for (const e of await porta.envios({ assunto_id: a.id, estado: 'pendente' })) {
    // Imagem já entregue ao processo pode estar saindo: espera a confirmação (ou vira incerto), nunca "não saiu".
    if (e.despachado_em) { entregue = true; continue; }
    await porta.atualizarEnvio(e.id, { estado: 'cancelado' }, 'pendente');
  }
  await porta.evento(a.id, 'cancelado', { por: eu.slug });
  if (entregue && !jaSaiu) return { ok: true, estado: 'cancelado', aviso: 'A imagem já tinha sido entregue ao processo e pode ter saído no grupo; confira lá.' };
  return { ok: true, estado: 'cancelado', aviso: jaSaiu ? 'A pergunta já tinha saído no grupo; o que o cliente responder agora não será ouvido.' : 'Nada tinha saído no grupo.' };
}

// ─── 4) Rodada (só o processo do VPS) ───────────────────────────

const rodadaSchema = z.object({
  operator: z.string().max(40).optional(),
  modo: z.enum(['previa', 'grupos']),
  capacidades: z.array(z.string().min(1).max(40)).max(8).optional(),
  /** Grupos com folga local para imagem agora. Ausente ou vazio: nenhuma imagem abre nem sai. */
  grupos_imagem_disponiveis: z.array(z.string().regex(JID_DE_GRUPO)).max(MAXIMO_DE_GRUPOS_DISPONIVEIS).optional(),
}).strict();

async function exigirQuemRoda(ctx: AuthContext, operator: string | undefined, porta: PortaDoIntermediador) {
  const eu = await porta.quemChama(ctx, operator);
  if (!QUEM_RODA.has(eu.slug) && !ehAdmin(ctx)) throw new ErroDaFerramenta('so_o_processo', 'Só o processo do intermediador (VPS) roda esta ferramenta.', 'Para pedir algo ao cliente use aceleriq_intermediador_pedir.', false);
  return eu;
}

const NOME_DO_ENVIO: Record<string, string> = { pergunta: 'pergunta', de_volta: 'pergunta de volta', lembrete: 'lembrete', quem_e: 'resposta sobre quem é', humano: 'aviso de que o Almir responde', fechamento: 'agradecimento' };

/** A conversa do assunto em ordem: o que o assistente mandou no grupo e o que o cliente respondeu. */
export function conversaDoAssunto(envios: Envio[], ouvidas: Ouvida[], quantasNovas: number) {
  const nossas = envios.filter((e) => e.destino === 'grupo' && e.estado === 'enviado' && e.feito_em)
    .map((e) => ({ em: e.feito_em as string, quem: 'assistente da agência', o_que: NOME_DO_ENVIO[e.tipo] ?? e.tipo, texto: e.texto_previa, id: e.message_id }));
  const doCliente = ouvidas.map((o, i) => ({
    em: o.em, quem: o.como === 'outra_pessoa' ? 'outra pessoa do cliente' : 'cliente', nova: i >= ouvidas.length - quantasNovas, texto: o.texto,
    ...(o.cita ? { respondendo_a: NOME_DO_ENVIO[envios.find((e) => e.message_id === o.cita)?.tipo ?? 'pergunta'] ?? 'pergunta' } : {}),
  }));
  return [...nossas.map(({ id: _id, ...x }) => x), ...doCliente].sort((x, y) => Date.parse(x.em) - Date.parse(y.em)).map(({ em: _em, ...x }) => x);
}

/** A conversa do grupo em ordem, de antes da pergunta até agora, para o Jev ler como gente lê. */
export function conversaDoGrupo(msgs: MsgGrupo[], novas: Set<string>, nossos: Map<string, string>) {
  return msgs.slice(-40).map((m) => {
    const papel = String(m.papel ?? '');
    const quem = papel === 'bot' ? 'assistente da agência' : papel.startsWith('agencia') ? 'Almir (agência)' : `${String(m.remetente_nome ?? 'cliente').split(/\s+/)[0]} (cliente)`;
    return { quem, ...(novas.has(m.id) ? { nova: true } : {}), ...(m.resposta_a && nossos.has(m.resposta_a) ? { respondendo_a: nossos.get(m.resposta_a) } : {}), texto: conteudoDe(m).slice(0, 700) };
  });
}

async function lerConversaDoGrupo(porta: PortaDoIntermediador, a: Assunto, novas: Set<string>) {
  const envios = await porta.envios({ assunto_id: a.id });
  const nossos = new Map<string, string>();
  for (const e of envios) for (const id of [e.message_id, ...(e.message_ids ?? [])]) if (id) nossos.set(id, NOME_DO_ENVIO[e.tipo] ?? e.tipo);
  const inicio = Date.parse(a.perguntado_em ?? a.criado_em) - CONTEXTO_ANTES_DA_PERGUNTA_MS;
  const msgs = await porta.mensagens(a.group_id, iso(inicio));
  return conversaDoGrupo(msgs.filter((m) => Date.parse(m.occurred_at) >= inicio), novas, nossos);
}

async function julgar(porta: PortaDoIntermediador, a: Assunto, ouvidas: Ouvida[], quantasNovas: number): Promise<Notas> {
  const novasIds = new Set(ouvidas.slice(ouvidas.length - quantasNovas).map((o) => o.id));
  const state = {
    tema: a.tema,
    pergunta_feita: a.pergunta,
    pontos_pedidos: a.o_que_conta,
    ...(a.contexto ? { o_que_o_time_ja_sabe: a.contexto } : {}),
    conversa_do_assunto: await lerConversaDoGrupo(porta, a, novasIds),
    mensagens_do_cliente: ouvidas.map((o, i) => ({ n: i + 1, nova: i >= ouvidas.length - quantasNovas, como: o.como === 'citou' ? 'citou a pergunta' : o.como === 'marcada' ? 'pessoa marcada' : o.como === 'agencia' ? 'Almir (agência, não é o cliente)' : 'outra pessoa do cliente', tipo: o.tipo, texto: o.texto })),
  };
  const q = perguntasAoJev(a.o_que_conta);
  const primeira = lerNotas(await porta.jev(state, q), a.o_que_conta.length);
  if (!precisaDeMediana(primeira)) return primeira;
  const mais = await Promise.all([porta.jev(state, q), porta.jev(state, q)]);
  return combinarNotas([primeira, ...mais.map((r) => lerNotas(r, a.o_que_conta.length))]);
}

const quemFalou = (m: MsgGrupo, a: Assunto) =>
  m.papel === 'bot' ? 'Aceleriq (aviso automático)'
    : String(m.papel ?? '').startsWith('agencia') ? 'Almir (agência)'
    : `${primeiroNome(m.remetente_nome)}${marcadosDe(a).some((p) => p.numero === m.remetente) ? ' (marcada)' : ''} (cliente)`;

/** Escreve o texto no contexto (escritor do painel), limpa e confere com o Jev; até 2 tentativas. */
export async function escreverTexto(porta: PortaDoIntermediador, a: Assunto, tipo: TipoDeTexto, falta?: string | null): Promise<{ texto: string } | { motivo: string; pendente?: boolean }> {
  const agora = porta.agora();
  const [ctx, recentes] = await Promise.all([
    porta.contextoDoCliente(a.client_id),
    porta.mensagens(a.group_id, iso(agora - 3 * 86_400_000)),
  ]);
  const conversa = recentes.slice(-14).map((m) => `${quemFalou(m, a)}: ${conteudoDe(m).slice(0, 280)}`);
  const semanaPassada = tipo === 'pergunta' || tipo === 'lembrete' ? await ultimoResultado(porta, a.client_id, a.id).catch(() => null) : null;
  const marcados = marcadosDe(a);
  const nome = marcados.length > 1 ? marcados.map((p) => primeiroNome(p.nome)).join(', ') : a.marcar_nome ? primeiroNome(a.marcar_nome) : null;
  let corrigir: string | null = null;
  for (let tentativa = 1; tentativa <= 2; tentativa++) {
    const pedido = pedidoAoEscritor({
      tipo, cliente: ctx.nome, primeiro_nome: nome, marcados: marcados.length, tema: a.tema, pergunta: a.pergunta, para_que: a.para_que, contexto_do_agente: contextoDoAgente(a), o_que_conta: a.o_que_conta,
      falta: falta ?? null, ja_disse: a.ouvidas.map((o) => o.texto), ja_sabemos: jaSabemos(a), conversa_recente: conversa, contexto: ctx.dossie, corrigir, semana_passada: semanaPassada,
    });
    const bruto = await porta.escrever({ clientId: a.client_id, sistema: pedido.sistema, usuario: pedido.usuario, assuntoId: a.id });
    if (!bruto) return { motivo: 'o escritor do painel não respondeu' };
    if (typeof bruto !== 'string') return { motivo: 'aguardando a reserva do escritor', pendente: true };
    const limpo = limparTexto(bruto, tipo, marcados.map((p) => p.nome));
    if (limpo.problema) {
      corrigir = limpo.problema;
      await porta.evento(a.id, 'texto_conferido', { tipo, tentativa, problema: limpo.problema });
      continue;
    }
    let notas: Record<string, number>;
    try {
      const q = perguntasDoTexto(tipo, a.o_que_conta.filter((it) => !jaSabemos(a).includes(it)), falta);
      const mensagem = corrido(limpo.texto).split(MARCA).join(`@${nome ?? 'pessoa'}`);
      // 2.49: o Jev vê as partes como saem (uma atrás da outra), não um bloco só.
      const emSequencia = limpo.texto.split(PARTE).map((p) => p.split(MARCA).join(`@${nome ?? 'pessoa'}`));
      const r = await porta.jev({ mensagem, mensagens_em_sequencia: emSequencia, contexto: ctx.dossie ?? '', conversa_recente: conversa, pedido: { tema: a.tema, pergunta: a.pergunta, para_que: a.para_que, contexto_do_agente: contextoDoAgente(a), pontos: a.o_que_conta } }, q);
      notas = Object.fromEntries(Object.keys(q).map((k) => [k, probabilidadeNoul(r.answers[k]) ?? (k === 'promete' ? 1 : 0)]));
    } catch {
      return { motivo: 'o Jev não conferiu o texto agora' };
    }
    const problema = problemaDoTexto(notas);
    // O texto vai no rastro com o nome (nunca o número), para ver depois por que foi recusado.
    await porta.evento(a.id, 'texto_conferido', { tipo, tentativa, notas, problema, texto: comPessoa(limpo.texto, marcados.map((p) => p.numero), marcados.map((p) => p.nome)).texto_previa });
    if (!problema) return { texto: limpo.texto };
    corrigir = problema;
  }
  return { motivo: `texto recusado duas vezes (${corrigir})` };
}

async function enviarAoGrupo(porta: PortaDoIntermediador, a: Assunto, tipo: TipoDeTexto, falta?: string | null): Promise<{ a: Assunto; ok: boolean }> {
  // A abertura com imagem nunca vira texto escrito.
  if (a.anexo && tipo === 'pergunta') return { a, ok: false };
  if (a.envios_ao_cliente >= MAXIMO_AO_CLIENTE) {
    await porta.evento(a.id, 'limite_de_mensagens', { tipo });
    return { a, ok: false };
  }
  const escrito = await escreverTexto(porta, a, tipo, falta);
  if ('motivo' in escrito) {
    // Esperando a reserva não é falha: não conta para a espera de 15 min nem para o aviso ao dono.
    await porta.evento(a.id, escrito.pendente ? 'texto_aguardando_reserva' : 'texto_segurado', { tipo, motivo: escrito.motivo });
    return { a, ok: false };
  }
  const t = comPessoa(escrito.texto, marcadosDe(a).map((p) => p.numero), marcadosDe(a).map((p) => p.nome));
  const e = await porta.criarEnvio({ assunto_id: a.id, tipo, destino: 'grupo', texto: t.texto, texto_previa: t.texto_previa, mencoes: t.mencoes });
  if (!e) return { a, ok: false };
  return { a: (await porta.atualizarAssunto(a.id, { envios_ao_cliente: a.envios_ao_cliente + 1 })) ?? a, ok: true };
}

async function avisarDono(porta: PortaDoIntermediador, a: Assunto, motivo: string) {
  const texto = `Intermediador · ${a.grupo_nome}\n${motivo}\n\nTema: ${a.tema}\n${a.anexo ? 'Pedido: imagem com legenda aprovada' : `Pergunta: ${a.pergunta}`}\nQuem pediu: ${a.pedido_por}`.slice(0, 1500);
  await porta.criarEnvio({ assunto_id: a.id, tipo: 'aviso_dono', destino: 'dono', texto, texto_previa: texto, mencoes: [] });
}

async function finalizar(porta: PortaDoIntermediador, a: Assunto, estado: string, n: Notas | null, motivo: string | null) {
  const agora = iso(porta.agora());
  const base = { ...a, estado, motivo };
  const resposta = respostaEstruturada(base, n, estado);
  const fechado = await porta.atualizarAssunto(a.id, { estado, motivo, resposta, fechado_em: agora }, ['na_fila', ...ESTADOS_ABERTOS]);
  if (!fechado) return null;
  const msg = await porta.devolver(fechado, textoDaDevolucao(fechado, resposta));
  await porta.atualizarAssunto(a.id, { devolvido_em: agora });
  await porta.evento(a.id, 'fechado', { estado, devolvido: msg });
  return fechado;
}

/** A ponte não confirmou a pergunta: avisa o dono e não repete. */
async function fecharPerguntaIncerta(porta: PortaDoIntermediador, a: Assunto) {
  await avisarDono(porta, a, 'A ponte não confirmou se a pergunta saiu no grupo. Não repeti para não duplicar: confira no WhatsApp.');
  await finalizar(porta, a, 'precisa_do_almir', null, 'envio da pergunta incerto');
}

// ─── Imagem com legenda ─────────────────────────────────────────

/** Confere de novo o grupo, a aprovação, o arquivo e os bytes. Lança se não deu para ler agora. */
async function conferirAssuntoComImagem(porta: PortaDoIntermediador, imagens: PortaDeImagens, a: Assunto): Promise<Conferencia> {
  const grupo = await porta.grupoDoCliente(a.client_id);
  if (!grupo || grupo.group_id !== a.group_id || grupo.rotulo !== a.grupo_nome) return { ok: false, motivo: 'grupo_mudou' };
  return await conferirImagem(imagens, esperadoDoAssunto(a), porta.agora());
}

/** Trava a imagem que deixou de valer. Nada vai ao WhatsApp; só o agente que pediu é avisado na caixa dele. */
async function travarImagem(porta: PortaDoIntermediador, a: Assunto, motivo: string) {
  for (const e of await porta.envios({ assunto_id: a.id, estado: 'pendente' })) {
    if (!e.despachado_em) await porta.atualizarEnvio(e.id, { estado: 'cancelado' }, 'pendente');
  }
  await porta.evento(a.id, 'imagem_travada', { motivo });
  await finalizar(porta, a, 'cancelado', null, `imagem não enviada (${motivo})`);
}

/**
 * Texto gravado no envio de imagem: exatamente dois espaços ASCII. Cumpre o mínimo de 2 caracteres do banco
 * (intermediador_envios_texto_check, sem mudança) e fica vazio no trim do runner e do guard antigos.
 */
export const TEXTO_DO_REGISTRO_DE_IMAGEM = '  ';

async function abrirEnvioDaImagem(porta: PortaDoIntermediador, a: Assunto): Promise<{ a: Assunto; ok: boolean }> {
  // Sem conteúdo no registro: a legenda vem do assunto e da prova. Um MCP antigo não acha legenda para mandar sozinha.
  // Mesmo assim, drene as imagens antes de voltar a versão (assunto na fila com anexo viraria pergunta de texto lá).
  const e = await porta.criarEnvio({ assunto_id: a.id, tipo: 'pergunta', destino: 'grupo', texto: TEXTO_DO_REGISTRO_DE_IMAGEM, texto_previa: TEXTO_DO_REGISTRO_DE_IMAGEM, mencoes: [] });
  if (!e) return { a, ok: false };
  return { a: (await porta.atualizarAssunto(a.id, { envios_ao_cliente: a.envios_ao_cliente + 1 })) ?? a, ok: true };
}

/** O envio pendente de uma imagem: entrega uma vez, espera a confirmação, ou fecha. Nunca devolve só o texto. */
async function cuidarDoEnvioDaImagem(porta: PortaDoIntermediador, e: Envio, a: Assunto, podeDespachar: boolean): Promise<{ fez: string; envio?: EnvioParaOVps }> {
  const agora = porta.agora();
  if (e.despachado_em) {
    if (agora - Date.parse(e.despachado_em) < ESPERA_DO_ACK_DA_IMAGEM_MS) return { fez: 'imagem_esperando_confirmacao' };
    if (await porta.atualizarEnvio(e.id, { estado: 'incerto', feito_em: iso(agora) }, 'pendente')) {
      await porta.evento(a.id, 'envio_incerto', { tipo: e.tipo, message_id: null });
      await fecharPerguntaIncerta(porta, a);
    }
    return { fez: 'imagem_incerta' };
  }
  if (a.estado !== 'perguntando') {
    await porta.atualizarEnvio(e.id, { estado: 'cancelado' }, 'pendente');
    return { fez: 'imagem_cancelada' };
  }
  if (agora - Date.parse(e.criado_em) >= ESPERA_DO_DESPACHO_DA_IMAGEM_MS) {
    await travarImagem(porta, a, 'sem_despacho_a_tempo');
    return { fez: 'imagem_travada' };
  }
  const imagens = porta.imagens;
  if (!podeDespachar || !imagens || !emHorario('pergunta', agora)) return { fez: 'imagem_em_espera' };
  let motivo: string;
  try {
    const c = await conferirAssuntoComImagem(porta, imagens, a);
    if (c.ok) {
      const inicio = porta.agora();
      const url = await imagens.assinar(c.bucket, c.caminho, VALIDADE_DO_LINK_S);
      if (!url.startsWith('https://')) return { fez: 'imagem_segurada' };
      // Última leitura da aprovação, depois do download e do link: uma revogação no meio ainda trava.
      const aprovacao = await imagens.aprovacao(c.aprovacao.id);
      const mudou = problemaDaAprovacao(aprovacao, esperadoDoAssunto(a), porta.agora());
      if (!mudou && aprovacao) {
        const exp = Math.min(inicio + VALIDADE_DA_PROVA_MS, aprovacao.valid_until ? Date.parse(aprovacao.valid_until) : Infinity);
        const prova = await assinarProva({
          v: 1, envio_id: e.id, assunto_id: a.id, aprovacao_id: c.aprovacao.id, client_id: a.client_id, group_id: a.group_id, grupo_nome: a.grupo_nome,
          arquivo_id: c.anexo.arquivo_id, sha256: c.anexo.sha256, mime: c.anexo.mime, tamanho: c.anexo.tamanho, legenda: a.pergunta, url, exp,
        }, imagens.config().segredo);
        // Cancelado enquanto conferia: não entrega.
        if ((await porta.assunto(a.id))?.estado !== 'perguntando') return { fez: 'imagem_cancelada' };
        if (!(await imagens.reivindicar(e.id, iso(porta.agora())))) return { fez: 'imagem_ja_entregue' };
        // Cancelado durante a reivindicação: a prova não sai daqui, então o envio fecha como cancelado (não incerto).
        if ((await porta.assunto(a.id))?.estado !== 'perguntando') {
          await porta.atualizarEnvio(e.id, { estado: 'cancelado' }, 'pendente');
          return { fez: 'imagem_cancelada' };
        }
        await porta.evento(a.id, 'imagem_despachada', { envio_id: e.id });
        return {
          fez: 'imagem',
          envio: {
            envio_id: e.id, tipo: e.tipo, destino: e.destino, client_id: a.client_id, chat_id: a.group_id, grupo_nome: a.grupo_nome,
            texto: a.pergunta, texto_previa: a.pergunta, mencoes: [], criado_em: e.criado_em, anexo: { prova },
          },
        };
      }
      motivo = mudou ?? 'aprovacao_nao_encontrada';
    } else motivo = c.motivo;
  } catch {
    // Banco ou Storage fora: segura. Se já tinha sido entregue, despachado_em impede a segunda vez.
    await porta.evento(a.id, 'imagem_segurada', { motivo: 'conferência indisponível' });
    return { fez: 'imagem_segurada' };
  }
  await travarImagem(porta, a, motivo);
  return { fez: 'imagem_travada' };
}

/** Um assunto que está esperando resposta: escuta, julga, decide. Devolve o que fez (para o resumo). */
export async function cuidarDoAssunto(porta: PortaDoIntermediador, a0: Assunto): Promise<string> {
  let a = a0;
  const agora = porta.agora();
  if (a.vence_em && agora >= Date.parse(a.vence_em)) {
    await avisarDono(porta, a, `O cliente não respondeu em ${a.prazo_horas} h.`);
    await finalizar(porta, a, 'vencido', null, 'sem resposta no prazo');
    return 'vencido';
  }
  if (a.consulta && !a.consulta.usada_em) return await cuidarDaConsulta(porta, a);
  const nossos = new Set((await porta.envios({ assunto_id: a.id })).filter((e) => e.destino === 'grupo').flatMap((e) => [e.message_id, ...(e.message_ids ?? [])]).filter((x): x is string => !!x));
  if (a.pergunta_msg_id) nossos.add(a.pergunta_msg_id);
  const desde = a.lido_ate ?? a.perguntado_em ?? a.criado_em;
  const msgs = await porta.mensagens(a.group_id, desde);
  const perguntadoMs = a.perguntado_em ? Date.parse(a.perguntado_em) : 0;
  const novas: Ouvida[] = [];
  let ignoradas = 0;
  for (const m of msgs) {
    if (Date.parse(m.occurred_at) < perguntadoMs - 5_000) continue;
    if (nossos.has(m.id)) continue;
    const como = ouvida(m, a, nossos);
    if (!como) { ignoradas++; continue; }
    novas.push({ id: m.id, quem: m.remetente_nome ?? a.marcar_nome ?? 'cliente', como, tipo: m.tipo ?? 'texto', texto: conteudoDe(m), em: m.occurred_at, de: m.remetente, cita: m.resposta_a });
  }
  const lidoAte = msgs.length ? msgs[msgs.length - 1].received_at : a.lido_ate;
  // Gente não responde em segundos: espera o cliente terminar de escrever (nada novo dele há 90 s) e junta os pedaços
  // ("Boa tarde" + "10:30") numa resposta só. Não avança a leitura; a próxima rodada vê tudo de novo.
  if (novas.length && agora - Date.parse(novas[novas.length - 1].em) < ESPERA_O_CLIENTE_TERMINAR_MS) return 'esperando_cliente_terminar';
  if (ignoradas) await porta.evento(a.id, 'ignoradas', { quantas: ignoradas });

  if (!novas.length) {
    const metade = perguntadoMs + (a.prazo_horas * 3_600_000) / 2;
    if (lidoAte !== a.lido_ate) a = (await porta.atualizarAssunto(a.id, { lido_ate: lidoAte })) ?? a;
    const seguradoHaPouco = async () => { const u = await porta.ultimoEvento(a.id, 'texto_segurado'); return !!u && agora - Date.parse(u) < 15 * 60_000; };
    if (a.estado === 'esperando' && !a.perguntou_de_volta && agora >= metade && emHorario('lembrete', agora) && a.envios_ao_cliente + 2 <= MAXIMO_AO_CLIENTE && !(await seguradoHaPouco())) {
      const r = await enviarAoGrupo(porta, a, 'lembrete');
      if (!r.ok) return 'lembrete_segurado';
      await porta.atualizarAssunto(a.id, { estado: 'lembrado' }, ['esperando']);
      return 'lembrete';
    }
    return 'nada_novo';
  }

  const ouvidas = [...a.ouvidas, ...novas];
  let n: Notas;
  try {
    n = await julgar(porta, a, ouvidas, novas.length);
  } catch (err) {
    // Sem nota não decide nada e não avança a leitura: a próxima rodada tenta de novo.
    await porta.evento(a.id, 'jev_falhou', { erro: err instanceof Error ? err.message.slice(0, 120) : 'erro' });
    return 'jev_falhou';
  }
  const d = decidir(a, n);
  // Fora do horário de responder: não grava nada; a mesma mensagem é julgada de novo dentro do horário.
  if (!emHorario('fechamento', agora) && d.acao !== 'esperar') return 'fora_do_horario';
  // Conversa de outra pessoa do cliente sobre outro assunto não entra no que "o cliente disse".
  const foraDoAssunto = (d.acao === 'esperar' || d.acao === 'avisar_almir' || d.acao === 'avisar_time') && (n.relacao === 'outro_assunto' || n.relacao === 'reacao');
  const guardadas = foraDoAssunto ? [...a.ouvidas, ...novas.filter((o) => o.como !== 'outra_pessoa')] : ouvidas;
  // Quem respondeu sem estar marcado passa a ser marcado: a de volta e o agradecimento vão para essa pessoa.
  const extra: Partial<Assunto> = {};
  if (!foraDoAssunto) {
    const nums = [...marcadosDe(a).map((p) => p.numero)];
    const nomes = [...marcadosDe(a).map((p) => p.nome ?? '')];
    for (const o of novas) {
      if (o.como !== 'outra_pessoa' || !o.de || !/^[0-9]{10,16}$/.test(o.de) || nums.includes(o.de) || nums.length >= 6) continue;
      nums.push(o.de);
      nomes.push(o.quem);
    }
    if (nums.length > marcadosDe(a).length) Object.assign(extra, { marcar_numeros: nums, marcar_nomes: nomes });
  }
  a = (await porta.atualizarAssunto(a.id, { ouvidas: guardadas, lido_ate: lidoAte, ...extra, itens: Object.fromEntries(a.o_que_conta.map((it, i) => [it, Number(n.itens[i].toFixed(2))])) })) ?? { ...a, ouvidas: guardadas, ...extra };
  await porta.evento(a.id, 'julgado', { notas: n, acao: d.acao, novas: novas.length });
  switch (d.acao) {
    case 'fechar':
    case 'fechar_parcial':
      a = (await enviarAoGrupo(porta, a, 'fechamento')).a;
      await finalizar(porta, a, d.acao === 'fechar' ? 'respondido' : 'respondido_em_parte', n, d.acao === 'fechar' ? null : `faltou: ${d.faltam.join('; ')}`);
      return d.acao;
    case 'de_volta':
      {
        const r = await enviarAoGrupo(porta, a, 'de_volta', d.item as string);
        if (!r.ok) {
          // Sem texto bom para a de volta: fecha com o que veio, em vez de deixar o cliente sem retorno.
          a = (await enviarAoGrupo(porta, r.a, 'fechamento')).a;
          await finalizar(porta, a, 'respondido_em_parte', n, `faltou: ${d.faltam.join('; ')}`);
          return 'fechar_parcial';
        }
        await porta.atualizarAssunto(a.id, { perguntou_de_volta: true });
      }
      return 'de_volta';
    case 'humano':
      a = (await enviarAoGrupo(porta, a, 'humano')).a;
      await avisarDono(porta, a, `O cliente pediu algo que é seu:\n"${novas.map((o) => o.texto).join(' ').slice(0, 600)}"`);
      await finalizar(porta, a, 'precisa_do_almir', n, 'o cliente pediu decisão, preço, prazo ou reclamou');
      return 'humano';
    case 'quem_e':
      if (a.envios_ao_cliente + 2 <= MAXIMO_AO_CLIENTE) await enviarAoGrupo(porta, a, 'quem_e');
      return 'quem_e';
    case 'fora_da_alcada':
    case 'responder': {
      // O cliente perguntou algo do assunto: responde pelo contexto só o que está na alçada (nota alta do Jev); o resto,
      // e o que não der para responder sem inventar, vai ao agente que pediu e depois ao Almir (2.49).
      const escrito: { texto: string } | { motivo: string; pendente?: boolean } = d.acao === 'fora_da_alcada' ? { motivo: 'fora da alçada' }
        : a.envios_ao_cliente + 2 <= MAXIMO_AO_CLIENTE ? await escreverTexto(porta, a, 'resposta', d.faltam[0] ?? null) : { motivo: 'sem espaço' };
      if ('texto' in escrito && !escrito.texto.includes('[ALMIR]')) {
        const t = comPessoa(escrito.texto, marcadosDe(a).map((x) => x.numero), marcadosDe(a).map((x) => x.nome));
        const e = await porta.criarEnvio({ assunto_id: a.id, tipo: 'resposta', destino: 'grupo', texto: t.texto, texto_previa: t.texto_previa, mencoes: [] });
        if (e) { await porta.atualizarAssunto(a.id, { envios_ao_cliente: a.envios_ao_cliente + 1 }); return 'responder'; }
      }
      if ('motivo' in escrito && escrito.pendente) return 'responder_aguardando_reserva';
      const agente = quemConsultar(a);
      if (agente) return await consultarAgente(porta, a, agente, novas.map((o) => o.texto).join(' '));
      a = (await enviarAoGrupo(porta, a, 'humano')).a;
      await avisarDono(porta, a, `O cliente perguntou algo que não consegui responder pela conversa:\n"${novas.map((o) => o.texto).join(' ').slice(0, 600)}"`);
      await finalizar(porta, a, 'precisa_do_almir', n, 'o cliente perguntou algo que só o Almir responde');
      return 'humano';
    }
    case 'avisar_almir': {
      // 2.49: pedido do cliente fora deste assunto (preço, prazo, reclamação): nada no grupo, o assunto segue aberto e
      // só o Almir é avisado (o que a agência disse não conta).
      const doCliente = novas.filter((o) => o.como !== 'agencia');
      if (!doCliente.length) return 'esperar';
      const texto = `Intermediador · ${a.grupo_nome}\nNo meio do assunto "${a.tema}", o cliente pediu algo que é seu (não respondi no grupo):\n"${doCliente.map((o) => o.texto).join(' ').slice(0, 600)}"`.slice(0, 1500);
      await porta.criarEnvio({ assunto_id: null, client_id: a.client_id, group_id: a.group_id, grupo_nome: a.grupo_nome, tipo: 'aviso_dono', destino: 'dono', texto, texto_previa: texto, mencoes: [] });
      await porta.evento(a.id, 'avisou_almir_fora_do_assunto', {});
      return 'avisou_almir';
    }
    case 'avisar_time': {
      // 2.49: pedido de trabalho do cliente no meio de outro assunto: nada no grupo, recado na sala Clientes do Escritório.
      const doCliente = novas.filter((o) => o.como !== 'agencia');
      if (!doCliente.length) return 'esperar';
      const recado = `${a.grupo_nome}: o cliente pediu algo ao time no meio do assunto "${a.tema}" (não respondi no grupo):
"${doCliente.map((o) => o.texto).join(' ').slice(0, 600)}"`;
      await porta.avisarSala('clientes', recado, a.client_id, `intermediador:${a.id}:pedido:${doCliente[0].id}`);
      await porta.evento(a.id, 'recado_ao_time_fora_do_assunto', {});
      return 'avisou_time';
    }
    default:
      return 'esperar';
  }
}

/** O que o agente que pediu já sabe, mais a resposta dele à dúvida do cliente (quando houve consulta). */
export function contextoDoAgente(a: Pick<Assunto, 'contexto' | 'consulta'>): string | null {
  const c = a.consulta;
  const resposta = c?.resposta ? `Resposta do time à dúvida do cliente ("${c.pergunta.slice(0, 300)}"): ${c.resposta}` : null;
  return [a.contexto, resposta].filter(Boolean).join('\n') || null;
}

/** A quem levar a dúvida do cliente: o agente que pediu (nunca o Almir, o próprio assistente ou a credencial padrão). Uma vez por assunto. */
export function quemConsultar(a: Pick<Assunto, 'responder_para' | 'pedido_por' | 'consulta'>): string | null {
  if (a.consulta) return null;
  return [a.responder_para, a.pedido_por].find((s) => !!s && s !== DONO && s !== SLUG_DO_INTERMEDIADOR && s !== 'default') ?? null;
}

async function irAoAlmir(porta: PortaDoIntermediador, a0: Assunto, aviso: string, motivo: string) {
  const a = (await enviarAoGrupo(porta, a0, 'humano')).a;
  await avisarDono(porta, a, aviso);
  await finalizar(porta, a, 'precisa_do_almir', null, motivo);
  return 'humano';
}

/** Leva a dúvida ao agente e diz ao cliente, curto, que vai confirmar (essa mensagem não conta no limite). */
async function consultarAgente(porta: PortaDoIntermediador, a: Assunto, para: string, pergunta: string): Promise<string> {
  const texto = [
    `Dúvida do cliente no grupo ${a.grupo_nome}, dentro do assunto "${a.tema}":`,
    `"${pergunta.slice(0, 600)}"`,
    '',
    `Você sabe responder? Chame aceleriq_intermediador_responder com assunto_id ${a.id} e a resposta (curta, só o que é fato; sem preço, prazo ou desconto que o Almir não aprovou), ou nao_sei: true.`,
    `O assistente responde o cliente com as palavras dele. Sem retorno em ${ESPERA_DA_CONSULTA_MS / 60_000} min, vai para o Almir.`,
  ].join('\n');
  const msg = await porta.consultarAgente(a, para, texto);
  const consulta: Consulta = { para, pergunta: pergunta.slice(0, 600), perguntou_em: iso(porta.agora()), mensagem_id: msg };
  const b = (await porta.atualizarAssunto(a.id, { consulta }, ESTADOS_ABERTOS)) ?? { ...a, consulta };
  await porta.evento(a.id, 'consultou_agente', { para });
  const escrito = await escreverTexto(porta, b, 'confirmando');
  if ('texto' in escrito) {
    const t = comPessoa(escrito.texto, marcadosDe(b).map((x) => x.numero), marcadosDe(b).map((x) => x.nome));
    await porta.criarEnvio({ assunto_id: b.id, tipo: 'confirmando', destino: 'grupo', texto: t.texto, texto_previa: t.texto_previa, mencoes: [] });
  }
  return 'consultando_agente';
}

/** Consulta em andamento: com a resposta do agente, responde o cliente; sem saber ou sem retorno no tempo, vai ao Almir. */
async function cuidarDaConsulta(porta: PortaDoIntermediador, a: Assunto): Promise<string> {
  const c = a.consulta as Consulta;
  const usada = { ...c, usada_em: iso(porta.agora()) };
  if (c.resposta) {
    const escrito = a.envios_ao_cliente + 2 <= MAXIMO_AO_CLIENTE ? await escreverTexto(porta, a, 'resposta', null) : { motivo: 'sem espaço' };
    if ('motivo' in escrito && escrito.pendente) return 'responder_aguardando_reserva';
    if ('texto' in escrito && !escrito.texto.includes('[ALMIR]')) {
      const t = comPessoa(escrito.texto, marcadosDe(a).map((x) => x.numero), marcadosDe(a).map((x) => x.nome));
      const e = await porta.criarEnvio({ assunto_id: a.id, tipo: 'resposta', destino: 'grupo', texto: t.texto, texto_previa: t.texto_previa, mencoes: [] });
      if (e) {
        await porta.atualizarAssunto(a.id, { envios_ao_cliente: a.envios_ao_cliente + 1, consulta: usada });
        await porta.evento(a.id, 'respondeu_com_o_agente', { para: c.para });
        return 'respondeu_com_o_agente';
      }
    }
    const b = (await porta.atualizarAssunto(a.id, { consulta: usada })) ?? a;
    return await irAoAlmir(porta, b, `O cliente perguntou e o ${c.para} respondeu, mas não consegui passar a resposta sem inventar:\n"${c.pergunta}"\nResposta do ${c.para}: ${c.resposta}`, 'a resposta do agente não fechou a dúvida do cliente');
  }
  const venceu = porta.agora() - Date.parse(c.perguntou_em) >= ESPERA_DA_CONSULTA_MS;
  if (!c.nao_sabe && !venceu) return 'consultando_agente';
  const b = (await porta.atualizarAssunto(a.id, { consulta: usada })) ?? a;
  return await irAoAlmir(porta, b,
    `O cliente perguntou algo que não consegui responder e o ${c.para} ${c.nao_sabe ? 'também não sabe' : `não respondeu em ${ESPERA_DA_CONSULTA_MS / 60_000} min`}:\n"${c.pergunta}"`,
    c.nao_sabe ? 'o agente que pediu não sabia responder a dúvida do cliente' : 'o agente que pediu não respondeu a dúvida do cliente a tempo');
}

/** Pontos que a conversa já respondeu (nota ≥ corte), para o escritor não perguntar de novo. */
export function jaSabemos(a: Pick<Assunto, 'itens' | 'o_que_conta'>): string[] {
  return a.o_que_conta.filter((it) => Number((a.itens ?? {})[it] ?? 0) >= CORTE);
}

/**
 * 27/11 (caso Casa dos Assados): a cliente mandou as artes com os preços e escreveu "Esses são os preços"; um minuto
 * depois saiu a pergunta dos preços. Agora, antes de abrir, o Jev lê as últimas 6 h do grupo (com as imagens descritas):
 * tudo respondido → fecha sem perguntar e devolve ao agente o que estava na conversa; parte → pergunta só o resto.
 */
export async function conferirAntesDePerguntar(porta: PortaDoIntermediador, a: Assunto): Promise<'ja_respondido' | 'jev_falhou' | { itens: Record<string, number> }> {
  const agora = porta.agora();
  const msgs = (await porta.mensagens(a.group_id, iso(agora - CONTEXTO_ANTES_DA_PERGUNTA_MS)));
  const temGente = msgs.some((m) => String(m.papel ?? '').startsWith('cliente') || String(m.papel ?? '').startsWith('agencia'));
  // 2.49: também o que o cliente respondeu nesta semana e o que o cérebro dele já sabe (não perguntar de novo).
  const daSemana = (await porta.assuntos({ client_id: a.client_id, estados: RESPONDIDOS, desde: iso(agora - JANELA_DA_SEMANA_MS), limite: 50 }))
    .filter((x) => x.id !== a.id && x.ouvidas.length)
    .map((x) => ({ tema: x.tema, quando: String(x.fechado_em ?? '').slice(0, 10), o_que_o_cliente_disse: x.ouvidas.map((o) => o.texto.slice(0, 400)) }));
  const memoria = await porta.memoriaDoCliente(a.client_id).catch(() => [] as string[]);
  if (!temGente && !daSemana.length && !memoria.length) return { itens: {} };
  const state = {
    tema: a.tema, pergunta_feita: a.pergunta, pontos_pedidos: a.o_que_conta, ...(a.contexto ? { o_que_o_time_ja_sabe: a.contexto } : {}),
    conversa_do_assunto: conversaDoGrupo(msgs, new Set(), new Map()), mensagens_do_cliente: [],
    ...(daSemana.length ? { respostas_do_cliente_nesta_semana: daSemana } : {}),
    ...(memoria.length ? { o_que_a_agencia_ja_sabe_do_cliente: memoria } : {}),
  };
  let n: Notas;
  try {
    const q = perguntasAoJev(a.o_que_conta);
    n = lerNotas(await porta.jev(state, q), a.o_que_conta.length);
    if (precisaDeMediana(n)) n = combinarNotas([n, ...(await Promise.all([porta.jev(state, q), porta.jev(state, q)])).map((r) => lerNotas(r, a.o_que_conta.length))]);
  } catch {
    return 'jev_falhou';
  }
  const itens = Object.fromEntries(a.o_que_conta.map((it, i) => [it, Number(n.itens[i].toFixed(2))]));
  await porta.evento(a.id, 'conferido_antes_de_perguntar', { itens });
  if (a.o_que_conta.every((_, i) => n.itens[i] >= CORTE)) {
    // Tudo já está na conversa: nada vai ao cliente; o agente recebe o que estava lá.
    const doGrupo: Ouvida[] = msgs.filter((m) => m.papel !== 'bot').slice(-12).map((m) => ({
      id: m.id, quem: String(m.papel ?? '').startsWith('agencia') ? 'Almir' : (m.remetente_nome ?? 'cliente'), como: String(m.papel ?? '').startsWith('agencia') ? 'agencia' : 'outra_pessoa',
      tipo: m.tipo ?? 'texto', texto: conteudoDe(m), em: m.occurred_at,
    }));
    const b = (await porta.atualizarAssunto(a.id, { itens, ouvidas: doGrupo }, ['na_fila'])) ?? a;
    await finalizar(porta, b, 'respondido', n, 'já estava na conversa do grupo ou na memória do cliente; nada foi perguntado ao cliente');
    return 'ja_respondido';
  }
  return { itens };
}

// ─── 2.43: quando alguém marca o assistente ─────────────────────

/** Trata as marcações novas: entende o pedido, anota na base, avisa o time, pergunta ou responde no grupo. */
export async function cuidarDasMencoes(porta: PortaDoIntermediador): Promise<string[]> {
  const agora = porta.agora();
  const feitas: string[] = [];
  const novas = await porta.mencoesNovas(iso(agora - JANELA_DE_ANOTAR_MS));
  for (const m of novas) {
    // Quem marcou pode estar escrevendo o resto: espera 90 s sem mensagem nova dessa pessoa.
    if (agora - Date.parse(m.occurred_at) < ESPERA_DEPOIS_DA_MARCACAO_MS) { feitas.push('mencao_esperando'); continue; }
    const papel = String(m.papel ?? '');
    const daAgencia = papel.startsWith('agencia');
    if (!daAgencia && !papel.startsWith('cliente')) continue;
    const reg = await porta.registrarMencao({
      provider_message_id: m.id, client_id: m.client_id, group_id: m.group_id, grupo_nome: m.rotulo, autor_papel: papel,
      autor_numero: m.remetente, autor_nome: m.remetente_nome, texto: m.texto, ocorreu_em: m.occurred_at, estado: 'nova',
    });
    if (!reg) continue;
    feitas.push(await tratarMencao(porta, reg, m, daAgencia));
  }
  return feitas;
}

async function tratarMencao(porta: PortaDoIntermediador, reg: Mencao, m: MsgMencao, daAgencia: boolean): Promise<string> {
  const agora = porta.agora();
  const quem = daAgencia ? 'Almir (agência)' : `${primeiroNome(m.remetente_nome)} (cliente)`;
  const antes = await porta.mensagens(m.group_id, iso(Date.parse(m.occurred_at) - 3 * 3_600_000));
  const ate = Date.parse(m.occurred_at) + ESPERA_DEPOIS_DA_MARCACAO_MS;
  const conversa = antes.filter((x) => Date.parse(x.occurred_at) <= ate).slice(-20).map((x) => {
    const q = x.papel === 'bot' ? 'assistente (você)' : String(x.papel ?? '').startsWith('agencia') ? 'Almir (agência)' : `${primeiroNome(x.remetente_nome)} (cliente)`;
    return `${q}: ${semMarca(conteudoDe(x)).slice(0, 300)}`;
  });
  const mensagem = semMarca(conteudoDe(m));
  let intencao: ReturnType<typeof lerIntencao>;
  try {
    intencao = lerIntencao(await porta.jev({ mensagem_que_marcou: { quem, texto: mensagem }, conversa }, perguntasDaMencao(daAgencia)), daAgencia);
  } catch {
    await porta.atualizarMencao(reg.id, { estado: 'nova', tentativas: 1, motivo: 'Jev fora do ar' });
    return 'mencao_jev_falhou';
  }
  if (intencao.intencao === 'nada') {
    await porta.atualizarMencao(reg.id, { estado: 'nada', intencao: 'nada', notas: intencao });
    return 'mencao_nada';
  }
  const podeResponder = agora - Date.parse(m.occurred_at) <= JANELA_DE_RESPOSTA_MS;
  const ctx = await porta.contextoDoCliente(m.client_id);
  // 2.49: o que não é da alçada do assistente não é respondido no grupo (vai à base e ao time; no máximo um ok).
  const efetiva = intencaoEfetiva(intencao, daAgencia);
  const pedido = pedidoAoPlanejador({ intencao: efetiva, cliente: ctx.nome, contexto: ctx.dossie, conversa, quem_marcou: quem, mensagem, pode_responder: podeResponder });
  const bruto = await porta.escrever({ clientId: m.client_id, sistema: pedido.sistema, usuario: pedido.usuario, assuntoId: reg.id });
  if (bruto && typeof bruto !== 'string') {
    // A reserva vai escrever: volta na próxima rodada (a fila de menções relê depois de 15 min; adianta para já).
    await porta.atualizarMencao(reg.id, { estado: 'nova', intencao: intencao.intencao, notas: intencao, motivo: 'aguardando a reserva do escritor', atualizado_em: iso(agora - 15 * 60_000 - 1_000) });
    return 'mencao_aguardando_reserva';
  }
  if (!bruto) {
    // IA do painel sem resposta (ex.: sem crédito): tenta de novo em 15 min, sem incomodar ninguém.
    await porta.atualizarMencao(reg.id, { estado: 'nova', intencao: intencao.intencao, notas: intencao, tentativas: (reg.tentativas ?? 0) + 1, motivo: 'o escritor do painel não respondeu' });
    await porta.evento(null, 'texto_segurado', { tipo: 'mencao', motivo: 'o escritor do painel não respondeu', mencao: reg.id });
    return 'mencao_sem_escritor';
  }
  const plano = lerPlano(bruto);
  if (!plano) {
    await porta.atualizarMencao(reg.id, { estado: 'segurada', intencao: intencao.intencao, notas: intencao, motivo: 'o planejador não devolveu um plano' });
    await avisarDonoDaMencao(porta, reg, `Me marcaram e não consegui montar o que fazer.\n"${mensagem.slice(0, 400)}"`);
    return 'mencao_segurada';
  }
  const feito: Record<string, unknown> = { intencao: intencao.intencao, ...(efetiva !== intencao.intencao ? { tratado_como: efetiva } : {}) };

  // Fatos: só o que a conversa diz entra na base.
  if (plano.fatos.length) {
    try {
      const r = await porta.jev({ conversa, mensagem_que_marcou: { quem, texto: mensagem } }, perguntasDosFatos(plano.fatos));
      const gravados = [];
      for (const [i, f] of plano.fatos.entries()) {
        const nota = probabilidadeNoul(r.answers[`fato_${i}`]) ?? 0;
        if (nota < CORTE_DO_FATO) { gravados.push({ texto: f.texto, nota, gravado: false }); continue; }
        const g = await porta.registrarNoCerebro({ client_id: m.client_id, area: f.area, categoria: f.categoria, texto: f.texto, evidencia: `Grupo de WhatsApp, ${quem}, ${m.occurred_at.slice(0, 16)}: "${mensagem.slice(0, 200)}"` });
        gravados.push({ texto: f.texto, nota, gravado: true, acao: g.acao });
      }
      feito.fatos = gravados;
    } catch {
      feito.fatos = 'Jev fora do ar: nada foi para a base';
    }
  }
  // Recado ao time (alinhar).
  if (plano.recado_ao_time && (efetiva === 'alinhar' || efetiva === 'fora_da_alcada' || intencao.humano >= CORTE)) {
    const recado = `${m.rotulo}: ${plano.recado_ao_time}\n\nO que veio no grupo:\n${conversa.slice(-6).join('\n')}`;
    feito.recado = await porta.avisarSala('clientes', recado, m.client_id, `intermediador:mencao:${reg.id}:recado`);
  }
  // Pergunta ao cliente: abre um assunto no fluxo de sempre.
  if (plano.pergunta && intencao.intencao === 'perguntar') {
    const pessoas = await porta.pessoasDoGrupo(m.client_id);
    const escolhidas = escolherPessoas(pessoas, plano.pergunta.marcar ?? undefined);
    if (escolhidas.length && !perguntaProibida(plano.pergunta.pergunta)) {
      const a = await porta.criarAssunto({
        client_id: m.client_id, group_id: m.group_id, grupo_nome: m.rotulo, tema: plano.pergunta.tema, pergunta: plano.pergunta.pergunta,
        para_que: plano.pergunta.para_que ?? null, marcar_numero: escolhidas[0].numero, marcar_nome: escolhidas[0].nome,
        marcar_numeros: escolhidas.map((p) => p.numero), marcar_nomes: escolhidas.map((p) => p.nome ?? ''), o_que_conta: plano.pergunta.o_que_conta,
        pode_perguntar_de_volta: true, prazo_horas: 24, pedido_por: DONO, responder_para: DONO, idempotency_key: `mencao:${reg.provider_message_id}`,
      });
      feito.assunto = a.id;
    }
  }
  // Resposta no grupo.
  const humano = intencao.humano >= CORTE && !daAgencia;
  if (plano.resposta && podeResponder) {
    const limpo = limparTexto(plano.resposta, 'mencao');
    let ok = !limpo.problema;
    if (ok) {
      try {
        const q = perguntasDoTexto('mencao', [], null, { podeDizerQueOTimeFaz: efetiva === 'alinhar' || efetiva === 'fora_da_alcada' });
        const r = await porta.jev({ mensagem: corrido(limpo.texto), mensagens_em_sequencia: limpo.texto.split(PARTE), contexto: ctx.dossie ?? '', conversa_recente: conversa, pedido: { mensagem_que_marcou: mensagem } }, q);
        const notas = Object.fromEntries(Object.keys(q).map((k) => [k, probabilidadeNoul(r.answers[k]) ?? (k === 'promete' ? 1 : 0)]));
        const problema = problemaDoTexto(notas);
        feito.texto_conferido = { notas, problema };
        ok = !problema;
      } catch {
        ok = false;
      }
    } else feito.texto_conferido = { problema: limpo.problema };
    if (ok) {
      await porta.criarEnvio({ assunto_id: null, mencao_id: reg.id, client_id: m.client_id, group_id: m.group_id, grupo_nome: m.rotulo, tipo: 'mencao', destino: 'grupo', texto: limpo.texto, texto_previa: limpo.texto, mencoes: [] });
      feito.resposta = limpo.texto;
    }
  }
  if (humano) await avisarDonoDaMencao(porta, reg, `O cliente me marcou pedindo algo que é seu:\n"${mensagem.slice(0, 500)}"`);
  await porta.atualizarMencao(reg.id, { estado: 'feita', intencao: intencao.intencao, notas: intencao, feito });
  return `mencao_${efetiva}`;
}

async function avisarDonoDaMencao(porta: PortaDoIntermediador, reg: Mencao, motivo: string) {
  const texto = `Intermediador · ${reg.grupo_nome}\n${motivo}`.slice(0, 1500);
  await porta.criarEnvio({ assunto_id: null, mencao_id: reg.id, client_id: reg.client_id, group_id: reg.group_id, grupo_nome: reg.grupo_nome, tipo: 'aviso_dono', destino: 'dono', texto, texto_previa: texto, mencoes: [] });
}

/**
 * 2.49 (pedido do Almir, 30/11: "entender os resultados de cada semana e ter memória"): quando um assunto de resultado
 * fecha, o escritor do painel extrai os números em JSON, o Jev confere cada campo contra a conversa e o resultado vai
 * para o cérebro do cliente (área ads, fonte grupo) e para resposta.resultado_da_semana (o agente lê no _estado).
 * Até 2 por rodada; o que falhar tenta de novo nas rodadas seguintes por 3 dias.
 */
export async function registrarResultados(porta: PortaDoIntermediador): Promise<string[]> {
  const agora = porta.agora();
  const feitas: string[] = [];
  const fechados = (await porta.assuntos({ estados: RESPONDIDOS, desde: iso(agora - 10 * 86_400_000), limite: 200 }))
    .filter((a) => a.fechado_em && agora - Date.parse(a.fechado_em) <= 3 * 86_400_000 && !(a.resposta as Record<string, unknown> | null)?.resultado_da_semana && a.ouvidas.length);
  for (const a of fechados.slice(0, 2)) {
    const marcar = (x: Record<string, unknown>) => porta.atualizarAssunto(a.id, { resposta: { ...(a.resposta ?? {}), resultado_da_semana: x } });
    try {
      const e = probabilidadeNoul((await porta.jev({ assunto: { tema: a.tema, pergunta: a.pergunta, pontos: a.o_que_conta } }, perguntaEhResultado())).answers.e_resultado) ?? 0;
      if (e < CORTE) { await marcar({ nao_e_resultado: true }); feitas.push('nao_e_resultado'); continue; }
      const semana = semanaAnterior(a.perguntado_em ?? a.criado_em);
      const conversa = [`Agência: ${a.pergunta}`, ...a.ouvidas.map((o) => `${o.como === 'agencia' ? 'Almir (agência)' : `${primeiroNome(o.quem)} (cliente)`}: ${o.texto.slice(0, 700)}`)];
      const ctx = await porta.contextoDoCliente(a.client_id);
      const ped = pedidoDoResultado({ cliente: ctx.nome, tema: a.tema, pergunta: a.pergunta, semana: semana.rotulo, conversa });
      const bruto = await porta.escrever({ clientId: a.client_id, sistema: ped.sistema, usuario: ped.usuario, assuntoId: a.id });
      if (typeof bruto !== 'string') { feitas.push('resultado_esperando_escritor'); continue; }
      const lido = lerResultado(bruto);
      if (!lido) { await marcar({ nao_lido: true }); feitas.push('resultado_nao_lido'); continue; }
      const conferido = conferirResultado(lido, await porta.jev({ conversa }, perguntasDoResultado(lido)));
      if (!conferido) { await marcar({ nao_conferido: true }); feitas.push('resultado_nao_conferido'); continue; }
      const dia = String(a.fechado_em).slice(0, 10);
      const texto = textoDoResultado(conferido, semana.rotulo);
      const g = await porta.registrarNoCerebro({ client_id: a.client_id, area: 'ads', categoria: 'aprendizado', texto, evidencia: `Grupo de WhatsApp, ${dia}: resposta do cliente ao assunto "${a.tema}"` });
      await marcar({ semana, ...conferido, fonte: 'grupo', data: dia, cerebro: g.id });
      await porta.evento(a.id, 'resultado_da_semana', { texto, cerebro: g.id });
      feitas.push('resultado_da_semana');
    } catch {
      feitas.push('resultado_falhou');
    }
  }
  return feitas;
}

export async function intermediadorRodada(input: unknown, ctx: AuthContext, porta: PortaDoIntermediador = portaDoBanco()) {
  const p = rodadaSchema.safeParse(input ?? {});
  if (!p.success) throw erroDeEntrada(p.error);
  await exigirQuemRoda(ctx, p.data.operator, porta);
  const agora = porta.agora();
  const feito: Record<string, number> = {};
  const conta = (k: string) => { feito[k] = (feito[k] ?? 0) + 1; };

  // 0) Quem marcou o assistente no grupo (2.43).
  for (const k of await cuidarDasMencoes(porta)) conta(k);

  // 1) Quem está esperando resposta.
  for (const a of await porta.assuntos({ estados: ['esperando', 'lembrado'] })) conta(await cuidarDoAssunto(porta, a));

  // 1b) 2.49: assunto de resultado que fechou vira memória da semana (cérebro do cliente e agente que pede).
  for (const k of await registrarResultados(porta)) conta(k);

  // 2) Fila: abre o próximo de cada grupo livre.
  const abertos = await porta.assuntos({ estados: ESTADOS_ABERTOS });
  const ocupados = new Set(abertos.map((a) => a.group_id));
  const fila = await porta.assuntos({ estados: ['na_fila'] });
  const hojeSP = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(agora));
  const doDia = (await porta.assuntos({ estados: ['perguntando', 'esperando', 'lembrado', 'respondido', 'respondido_em_parte', 'vencido', 'precisa_do_almir', 'previa'], limite: 500 }))
    .filter((a) => a.perguntado_em && new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(a.perguntado_em)) === hojeSP);
  // Imagem: só com a via ligada para esta credencial, e uma por rodada (a prova dura menos de um minuto).
  const imagens = imagemElegivel(porta.imagens, ctx, p.data) ? porta.imagens : undefined;
  // Só o grupo exato que o processo listou como livre. Sem lista, a imagem espera.
  const livres = new Set(p.data.grupos_imagem_disponiveis ?? []);
  const imagemLiberada = (a: Assunto) => !!imagens && livres.has(a.group_id) && canAccessClient(ctx, a.client_id);
  let imagemAberta = false;
  for (const a of fila) {
    // Pedido que nunca saiu da fila também vence (fila parada não pode virar promessa eterna).
    if (agora - Date.parse(a.criado_em) > (a.prazo_horas + 48) * 3_600_000) {
      await finalizar(porta, a, 'vencido', null, 'ficou na fila sem horário livre no grupo');
      conta('vencido_na_fila');
      continue;
    }
    if (a.anexo && (imagemAberta || !imagemLiberada(a))) { conta('imagem_em_espera'); continue; }
    if (ocupados.has(a.group_id) || !emHorario('pergunta', agora)) continue;
    if (doDia.filter((x) => x.client_id === a.client_id).length >= ASSUNTOS_POR_CLIENTE_POR_DIA) continue;
    const ultimo = await porta.ultimoEnvioNoGrupo(a.group_id);
    if (ultimo && agora - Date.parse(ultimo) < INTERVALO_ENTRE_ASSUNTOS_MIN * 60_000) continue;
    // Escrita que falhou há pouco espera 15 min (IA sem crédito não pode virar uma chamada por minuto).
    const segurado = await porta.ultimoEvento(a.id, 'texto_segurado');
    if (segurado && agora - Date.parse(segurado) < 15 * 60_000) continue;
    // Antes de perguntar, lê a conversa recente (com as imagens): o que já foi dito não se pergunta de novo.
    const previa = await conferirAntesDePerguntar(porta, a);
    if (previa === 'ja_respondido') { conta('ja_estava_na_conversa'); continue; }
    if (previa === 'jev_falhou') continue;
    if (a.anexo && imagens) {
      let c: Conferencia;
      try {
        c = await conferirAssuntoComImagem(porta, imagens, a);
      } catch {
        // Passageiro: continua na fila e tenta em 15 min.
        await porta.evento(a.id, 'texto_segurado', { tipo: 'imagem', motivo: 'imagem não conferida agora' });
        conta('imagem_segurada');
        continue;
      }
      if (!c.ok) { await travarImagem(porta, a, c.motivo); conta('imagem_travada'); continue; }
      imagemAberta = true;
    }
    const aberto = await porta.atualizarAssunto(a.id, { estado: 'perguntando', itens: previa.itens }, ['na_fila']);
    if (!aberto) continue;
    const r = a.anexo ? await abrirEnvioDaImagem(porta, aberto) : await enviarAoGrupo(porta, aberto, 'pergunta');
    if (!r.ok) {
      await porta.atualizarAssunto(a.id, { estado: 'na_fila' }, ['perguntando']);
      conta('pergunta_segurada');
      continue;
    }
    ocupados.add(a.group_id);
    await porta.evento(a.id, 'perguntando', {});
    conta('pergunta');
  }

  // 2b) A IA do painel parou de escrever (ex.: sem crédito): avisa o dono uma vez por dia.
  if (await porta.escritorFalhouDesde(iso(agora - 10 * 60_000))) {
    const ultimo = await porta.ultimoEventoGeral('aviso_escritor_parado');
    const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(agora));
    if (!ultimo || new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(ultimo)) !== hoje) {
      const esperando = (await porta.assuntos({ estados: ['na_fila', 'esperando', 'lembrado'] })).length;
      const texto = `Intermediador parado: a IA do painel não está escrevendo (provável falta de crédito no OpenRouter).\n\nEnquanto isso nada sai nos grupos. Pedidos esperando: ${esperando}. Marcações do assistente ficam guardadas e são tratadas quando a IA voltar.`;
      await porta.criarEnvio({ assunto_id: null, tipo: 'aviso_dono', destino: 'dono', texto, texto_previa: texto, mencoes: [] });
      await porta.evento(null, 'aviso_escritor_parado', { esperando });
      conta('aviso_escritor_parado');
    }
  }

  // 3) O que o VPS precisa mandar agora.
  const pendentes = await porta.envios({ estado: 'pendente' });
  const porId = new Map<string, Assunto>();
  const envios: EnvioParaOVps[] = [];
  const comImagem: { e: Envio; a: Assunto }[] = [];
  for (const e of pendentes) {
    if (!e.assunto_id) {
      if (e.destino === 'dono') {
        envios.push({ envio_id: e.id, tipo: e.tipo, destino: e.destino, client_id: e.client_id ?? null, chat_id: null, grupo_nome: e.grupo_nome ?? 'Aceleriq', texto: e.texto, texto_previa: e.texto_previa, mencoes: [], criado_em: e.criado_em });
        continue;
      }
      if (!e.group_id || !e.grupo_nome || !e.client_id) continue;
      envios.push({
        envio_id: e.id, tipo: e.tipo, destino: e.destino, client_id: e.client_id, chat_id: e.destino === 'grupo' ? e.group_id : null,
        grupo_nome: e.grupo_nome, texto: e.texto, texto_previa: e.texto_previa, mencoes: e.mencoes, criado_em: e.criado_em,
      });
      continue;
    }
    const a = porId.get(e.assunto_id) ?? await porta.assunto(e.assunto_id);
    if (!a) continue;
    porId.set(a.id, a);
    // A abertura com imagem nunca sai por aqui como texto.
    if (a.anexo && e.tipo === 'pergunta') { comImagem.push({ e, a }); continue; }
    envios.push({
      envio_id: e.id, tipo: e.tipo, destino: e.destino, client_id: a.client_id, chat_id: e.destino === 'grupo' ? a.group_id : null,
      grupo_nome: a.grupo_nome, texto: e.texto, texto_previa: e.texto_previa, mencoes: e.mencoes, criado_em: e.criado_em,
    });
  }
  // 3b) Imagens por último (prova fresca) e no começo da lista (o processo manda primeiro). Uma por rodada.
  let entregue = false;
  for (const { e, a } of comImagem) {
    const r = await cuidarDoEnvioDaImagem(porta, e, a, !entregue && imagemLiberada(a));
    if (r.envio) { envios.unshift(r.envio); entregue = true; }
    conta(r.fez);
  }
  // 4) O que a reserva do escritor (Codex no VPS) precisa escrever.
  const escritas = await porta.escritasPendentes(3);
  return { modo: p.data.modo, feito, envios, escritas };
}

// ─── 5) Envio feito (só o processo do VPS) ──────────────────────

const envioFeitoSchema = z.object({
  operator: z.string().max(40).optional(),
  envio_id: z.string().regex(UUID),
  resultado: z.enum(['enviado', 'previa', 'incerto']),
  message_id: z.string().min(4).max(128).optional(),
  message_ids: z.array(z.string().min(4).max(128)).max(3).optional(),
}).strict();

export async function intermediadorEnvioFeito(input: unknown, ctx: AuthContext, porta: PortaDoIntermediador = portaDoBanco()) {
  const p = envioFeitoSchema.safeParse(input ?? {});
  if (!p.success) throw erroDeEntrada(p.error);
  await exigirQuemRoda(ctx, p.data.operator, porta);
  const d = p.data;
  if (d.resultado === 'enviado' && !d.message_id) throw new ErroDaFerramenta('entrada_invalida', 'Envio feito precisa do message_id da ponte.', null, false);
  const agora = porta.agora();
  const e = await porta.atualizarEnvio(d.envio_id, { estado: d.resultado, message_id: d.message_id ?? null, feito_em: iso(agora), ...(d.message_ids ? { message_ids: d.message_ids } : {}) }, 'pendente');
  if (!e) return { ok: true, repetido: true, aviso: 'Este envio já tinha sido marcado (ou foi cancelado).' };
  if (!e.assunto_id) return { ok: true, estado: e.estado };
  const a = await porta.assunto(e.assunto_id);
  if (!a) return { ok: true };
  await porta.evento(a.id, `envio_${d.resultado}`, { tipo: e.tipo, message_id: d.message_id ?? null });
  if (e.tipo !== 'pergunta' || e.destino !== 'grupo') return { ok: true, estado: a.estado };

  if (d.resultado === 'enviado') {
    const vence = agora + a.prazo_horas * 3_600_000;
    const b = await porta.atualizarAssunto(a.id, { estado: 'esperando', pergunta_msg_id: d.message_id, perguntado_em: iso(agora), vence_em: iso(vence), lido_ate: iso(agora - 90_000) }, ['perguntando']);
    if (a.anexo && a.anexo_aprovacao_id && porta.imagens) {
      try {
        await porta.imagens.marcarExecutada({ operador: a.pedido_por, aprovacaoId: a.anexo_aprovacao_id, envioId: e.id, messageId: d.message_id as string });
      } catch {
        // A imagem saiu. A aprovação continua gasta pelo índice único, mesmo sem esta marca.
        await porta.evento(a.id, 'aprovacao_nao_marcada', {});
      }
    }
    return { ok: true, estado: b?.estado ?? a.estado };
  }
  if (d.resultado === 'previa') {
    await finalizar(porta, a, 'previa', null, 'modo prévia: a pergunta foi só ao WhatsApp do Almir');
    return { ok: true, estado: 'previa' };
  }
  await fecharPerguntaIncerta(porta, a);
  return { ok: true, estado: 'precisa_do_almir' };
}

// ─── 6) Escrita feita pela reserva (só o processo do VPS) ────────

const escritaFeitaSchema = z.object({
  operator: z.string().max(40).optional(),
  escrita_id: z.string().regex(UUID),
  texto: z.string().trim().min(1).max(4000).optional(),
  motivo: z.string().max(200).optional(),
  quem: z.string().max(40).optional(),
}).strict();

export async function intermediadorEscritaFeita(input: unknown, ctx: AuthContext, porta: PortaDoIntermediador = portaDoBanco()) {
  const p = escritaFeitaSchema.safeParse(input ?? {});
  if (!p.success) throw erroDeEntrada(p.error);
  await exigirQuemRoda(ctx, p.data.operator, porta);
  if (p.data.texto && pareceTerSegredo(p.data.texto)) {
    await porta.concluirEscrita(p.data.escrita_id, { motivo: 'o texto da reserva parecia ter segredo', quem: p.data.quem });
    return { ok: true, recusado: true };
  }
  const ok = await porta.concluirEscrita(p.data.escrita_id, { texto: p.data.texto, motivo: p.data.motivo, quem: p.data.quem });
  return ok ? { ok: true } : { ok: true, repetido: true, aviso: 'Esta escrita já tinha sido concluída (ou venceu).' };
}

const responderSchema = z.object({
  operator: z.string().max(40).optional(),
  assunto_id: z.string().regex(UUID),
  resposta: z.string().trim().min(2).max(800).optional(),
  nao_sei: z.boolean().optional(),
}).strict().refine((x) => !!x.resposta !== !!x.nao_sei, { message: 'mande a resposta ou nao_sei: true (um dos dois)' });

/** 2.47: o agente que pediu responde a dúvida do cliente que o assistente levou à caixa dele. */
export async function intermediadorResponder(input: unknown, ctx: AuthContext, porta: PortaDoIntermediador = portaDoBanco()) {
  const p = responderSchema.safeParse(input ?? {});
  if (!p.success) throw erroDeEntrada(p.error);
  const eu = await porta.quemChama(ctx, p.data.operator);
  const a = await porta.assunto(p.data.assunto_id);
  if (!a) throw new ErroDaFerramenta('nao_encontrado', 'Assunto não encontrado.', null, false);
  const c = a.consulta;
  if (!c) throw new ErroDaFerramenta('sem_consulta', 'O assistente não levou dúvida deste assunto a ninguém.', null, false);
  if (c.para !== eu.slug && !ehAdmin(ctx) && eu.grau !== 'orquestrador') throw new ErroDaFerramenta('nao_e_seu', `Esta dúvida foi levada ao ${c.para}.`, null, false);
  if (c.respondida_em || c.usada_em) return { ok: true, repetido: true, aviso: c.usada_em && !c.respondida_em ? 'Já passou do tempo: a dúvida foi ao Almir.' : 'Esta dúvida já tinha resposta.' };
  if (p.data.resposta && pareceTerSegredo(p.data.resposta)) throw new ErroDaFerramenta('tem_segredo', 'A resposta parece ter senha, token ou chave. Nada foi gravado.', null, false);
  const consulta: Consulta = { ...c, respondida_em: iso(porta.agora()), ...(p.data.resposta ? { resposta: p.data.resposta } : { nao_sabe: true }) };
  const feito = await porta.atualizarAssunto(a.id, { consulta }, ESTADOS_ABERTOS);
  if (!feito) return { ok: true, ja_fechado: true, estado: a.estado };
  await porta.evento(a.id, 'agente_respondeu', { por: eu.slug, nao_sabe: !!p.data.nao_sei });
  return { ok: true, o_que_acontece: p.data.resposta ? 'Na próxima rodada (até 1 min) o assistente responde o cliente com isso, com as palavras dele.' : 'A dúvida vai para o Almir na próxima rodada.' };
}

// ─── As ferramentas ─────────────────────────────────────────────

const OPERATOR = { type: 'string', description: 'O seu slug de agente. Sem ele vale o agente padrão desta credencial.' } as const;

export const FERRAMENTAS_DO_INTERMEDIADOR: readonly ToolDefinition[] = [
  {
    name: 'aceleriq_intermediador_pedir',
    title: 'Intermediador: perguntar ao cliente no grupo',
    description:
      'Pede ao Intermediador dos grupos que pergunte algo ao cliente no grupo de WhatsApp dele, marcando a pessoa. A mensagem é escrita na hora, no contexto do cliente e da conversa do grupo, e conferida pelo Jev antes de sair. Ele escuta só a resposta daquele tema (texto, áudio transcrito ou imagem descrita), faz no máximo uma pergunta de volta, agradece e devolve a resposta estruturada na sua caixa do Escritório. Um assunto por grupo de cada vez (os outros esperam na fila); pergunta nova só em dia útil, 8h às 19h; prazo padrão 24 h, com um lembrete. A pergunta é o que o time precisa saber (o assistente reescreve com naturalidade): sem termo interno, sem cobrança, desconto ou contrato (isso é com o Almir), sem link nem travessão. o_que_conta lista os pontos que, respondidos, encerram o assunto. Não promete preço, prazo nem desconto. Repetir com a mesma idempotency_key não abre outro. Não repete na semana: se o mesmo assunto foi pedido ao cliente nos últimos 7 dias (o Jev compara o sentido, não o texto), volta ja_respondido_na_semana com a resposta guardada, juntado (pedido aberto ou na fila; seus pontos entram nele) ou ja_perguntado_na_semana (sem resposta; não pergunta de novo). Traz ultimo_resultado_do_cliente quando o cliente já contou o resultado de uma semana.',
    scopes: ['aceleriq:write'],
    annotations: ESCRITA,
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['client_id', 'tema', 'pergunta', 'o_que_conta', 'idempotency_key'],
      properties: {
        operator: OPERATOR,
        client_id: { type: 'string', format: 'uuid', description: 'O cliente (precisa ter grupo lido pela Aceleriq).' },
        tema: { type: 'string', minLength: 3, maxLength: 120, description: 'Curto, como o cliente entende: "horário de fim de ano da loja".' },
        pergunta: { type: 'string', minLength: 8, maxLength: 400, description: 'O que o time precisa saber (o assistente reescreve no tom da conversa).' },
        contexto: { type: 'string', minLength: 3, maxLength: 1000, description: 'Opcional: o que você já sabe do assunto e do cliente que ajuda a perguntar direito (o assistente usa para não perguntar o óbvio e para responder dúvidas do cliente). Sem segredo.' },
        para_que: { type: 'string', minLength: 3, maxLength: 160, description: 'Opcional: para que o time precisa disso, ex.: "para o post de fim de ano". Entra em poucas palavras na mensagem.' },
        marcar: { type: 'string', maxLength: 80, description: 'Quem marcar: o primeiro nome da pessoa do cliente a quem o assunto se refere, "dono" (quem mais fala) ou "todos". Sem nada: a pessoa que responde quase sempre ou, se não houver uma, todos do cliente.' },
        o_que_conta: { type: 'array', minItems: 1, maxItems: 4, items: { type: 'string', minLength: 2, maxLength: 120 }, description: 'Os pontos que precisam vir na resposta, ex.: ["abre ou não dia 24", "horário"].' },
        pode_perguntar_de_volta: { type: 'boolean', description: 'Padrão true: se faltar um ponto, pergunta só ele, uma vez.' },
        prazo_horas: { type: 'integer', minimum: 2, maximum: 72, description: 'Padrão 24. Lembrete na metade; vencido avisa o Almir.' },
        responder_para: { type: 'string', maxLength: 40, description: 'Slug de quem recebe a resposta (padrão: você).' },
        idempotency_key: { type: 'string', minLength: 8, maxLength: 128, description: 'Ex.: "<slug>:<cliente>:<tema>:<data>".' },
        anexo: {
          type: 'object', additionalProperties: false, required: ['arquivo_id', 'aprovacao_id'],
          description: 'Opcional e desligado por padrão: uma imagem dos arquivos do cliente, com a pergunta como legenda exata (não é reescrita). Exige aprovação contatar_cliente decidida pelo dono para este envio exato, usada uma vez.',
          properties: { arquivo_id: { type: 'string', format: 'uuid' }, aprovacao_id: { type: 'string', format: 'uuid' } },
        },
      },
    },
    handler: (input, ctx) => intermediadorPedir(input, ctx),
  },
  {
    name: 'aceleriq_intermediador_estado',
    title: 'Intermediador: estado dos pedidos',
    description:
      'Só leitura. Os pedidos ao Intermediador dos grupos: estado (na_fila, perguntando, esperando, lembrado, respondido, respondido_em_parte, vencido, precisa_do_almir, cancelado, previa), o que o cliente disse (com áudio transcrito), os pontos respondidos com a nota do Jev e a resposta estruturada. Com assunto_id traz um; sem ele, os seus mais recentes (abertos:true só os abertos). Com client_id traz também resultados_das_semanas: o que o cliente contou de cada semana (contatos, cotações, fechamentos, valor, motivo, resumo, fonte grupo e data), conferido pelo Jev. Nunca mostra o número de ninguém.',
    scopes: ['aceleriq:read'],
    annotations: LEITURA,
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        operator: OPERATOR,
        assunto_id: { type: 'string', format: 'uuid' },
        client_id: { type: 'string', format: 'uuid' },
        abertos: { type: 'boolean' },
        limite: { type: 'integer', minimum: 1, maximum: 50 },
      },
    },
    handler: (input, ctx) => intermediadorEstado(input, ctx),
  },
  {
    name: 'aceleriq_intermediador_cancelar',
    title: 'Intermediador: cancelar um pedido',
    description: 'Cancela um pedido seu ao Intermediador que ainda não fechou. Se a pergunta já saiu no grupo, o que o cliente responder depois deixa de ser ouvido. Só quem pediu ou um orquestrador cancela.',
    scopes: ['aceleriq:write'],
    annotations: ESCRITA,
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['assunto_id', 'motivo'],
      properties: { operator: OPERATOR, assunto_id: { type: 'string', format: 'uuid' }, motivo: { type: 'string', minLength: 3, maxLength: 200 } },
    },
    handler: (input, ctx) => intermediadorCancelar(input, ctx),
  },
  {
    name: 'aceleriq_intermediador_rodada',
    title: 'Intermediador: rodada (só o processo do VPS)',
    description: 'Uso exclusivo do processo do Intermediador no servidor: escuta as respostas, julga com o Jev, abre o próximo assunto da fila e devolve os textos a enviar. Outros agentes recebem so_o_processo.',
    scopes: ['aceleriq:write'],
    annotations: ENVIA,
    inputSchema: { type: 'object', additionalProperties: false, required: ['modo'], properties: { operator: OPERATOR, modo: { type: 'string', enum: ['previa', 'grupos'] }, capacidades: { type: 'array', maxItems: 8, items: { type: 'string', minLength: 1, maxLength: 40 }, description: 'Opcional: o que este processo sabe enviar, ex.: ["imagem_v1"].' }, grupos_imagem_disponiveis: { type: 'array', maxItems: MAXIMO_DE_GRUPOS_DISPONIVEIS, items: { type: 'string', pattern: JID_DE_GRUPO.source }, description: 'Opcional: grupos com folga local para receber imagem agora. Sem a lista, a imagem fica na fila.' } } },
    handler: (input, ctx) => intermediadorRodada(input, ctx),
  },
  {
    name: 'aceleriq_intermediador_escrita_feita',
    title: 'Intermediador: texto da reserva do escritor (só o processo do VPS)',
    description: 'Uso exclusivo do processo do Intermediador: devolve o texto que a reserva do escritor (Codex no VPS) escreveu para um pedido de escrita da rodada, ou o motivo da falha. O texto ainda passa pela limpeza e pela conferência do Jev antes de ir a qualquer grupo.',
    scopes: ['aceleriq:write'],
    annotations: ESCRITA,
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['escrita_id'],
      properties: { operator: OPERATOR, escrita_id: { type: 'string', format: 'uuid' }, texto: { type: 'string', minLength: 1, maxLength: 4000 }, motivo: { type: 'string', maxLength: 200 }, quem: { type: 'string', maxLength: 40 } },
    },
    handler: (input, ctx) => intermediadorEscritaFeita(input, ctx),
  },
  {
    name: 'aceleriq_intermediador_responder',
    title: 'Intermediador: responder a dúvida do cliente que chegou na sua caixa',
    description: 'Quando o cliente pergunta no grupo algo do assunto que o assistente não sabe responder, ele leva a dúvida à caixa do Escritório do agente que pediu (mensagem "Dúvida do cliente..." com o assunto_id) e diz ao cliente que vai confirmar. Responda aqui: resposta curta, só o que é fato (o assistente reescreve com as palavras dele e confere com o Jev), ou nao_sei: true. Nunca prometa preço, prazo ou desconto que o Almir não aprovou. Sem retorno em 25 min, a dúvida vai ao Almir.',
    scopes: ['aceleriq:write'],
    annotations: ESCRITA,
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['assunto_id'],
      properties: {
        operator: OPERATOR,
        assunto_id: { type: 'string', format: 'uuid', description: 'O assunto_id que veio na mensagem da sua caixa.' },
        resposta: { type: 'string', minLength: 2, maxLength: 800, description: 'O que responder ao cliente (fato, curto). Sem segredo.' },
        nao_sei: { type: 'boolean', description: 'true se você também não sabe: vai ao Almir.' },
      },
    },
    handler: (input, ctx) => intermediadorResponder(input, ctx),
  },
  {
    name: 'aceleriq_intermediador_envio_feito',
    title: 'Intermediador: confirmar envio (só o processo do VPS)',
    description: 'Uso exclusivo do processo do Intermediador: marca um envio como enviado (com o message_id da ponte), prévia ou incerto. Envio incerto nunca é repetido.',
    scopes: ['aceleriq:write'],
    annotations: ESCRITA,
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['envio_id', 'resultado'],
      properties: { operator: OPERATOR, envio_id: { type: 'string', format: 'uuid' }, resultado: { type: 'string', enum: ['enviado', 'previa', 'incerto'] }, message_id: { type: 'string', minLength: 4, maxLength: 128 }, message_ids: { type: 'array', maxItems: 3, items: { type: 'string', minLength: 4, maxLength: 128 }, description: 'Ids de cada parte de uma mensagem picada.' } },
    },
    handler: (input, ctx) => intermediadorEnvioFeito(input, ctx),
  },
];
