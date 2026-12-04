/**
 * MCP 2.39.0 (25/11/2026): regras puras do Intermediador dos grupos de cliente.
 *
 * O que decide quando o assistente fala, quem é ouvido e o que fazer com cada resposta fica aqui, sem banco e
 * sem rede. O texto em si é escrito na hora (intermediador-escrita.ts); o julgamento de cada mensagem ouvida é do
 * Jev (Choice + Nouls), e quem transforma as notas em ação é o código.
 */

import type { PerguntaJev, ResultadoJev } from '../../_shared/jev.ts';
import { probabilidadeNoul } from '../../_shared/jev.ts';
import { marcaOAssistente } from './intermediador-mencoes.ts';

export const CORTE = 0.6;
export const CORTE_DA_REACAO = 0.8;
export const FAIXA_DE_DUVIDA: [number, number] = [0.5, 0.7];
export const MAXIMO_AO_CLIENTE = 3; // pergunta, uma de volta ou lembrete, fechamento
export const ASSUNTOS_POR_CLIENTE_POR_DIA = 2;
// 30/11 (pedido do Almir): vários pedidos ao mesmo grupo no mesmo dia viravam uma metralhadora de perguntas.
// Agora dois assuntos no mesmo grupo ficam a pelo menos 2 h um do outro (e no máximo 2 por dia).
export const INTERVALO_ENTRE_ASSUNTOS_MIN = 120;
/** A pessoa já deu a resposta que tem ("não fechou nenhuma", "ainda é cedo"): fecha sem insistir. */
export const CORTE_DO_ENCERRA = 0.7;
/** Pergunta do cliente só é respondida no grupo com nota alta de que está na alçada do assistente. */
export const CORTE_DA_ALCADA = 0.8;
/** Abaixo disto, a mensagem fora do assunto traz um pedido que não é do assistente (vai como recado ao time). */
export const CORTE_DO_PEDIDO_FORA = 0.3;
export const ESTADOS_ABERTOS = ['perguntando', 'esperando', 'lembrado'] as const;
export const ESTADOS_FINAIS = ['respondido', 'respondido_em_parte', 'vencido', 'precisa_do_almir', 'cancelado', 'previa'] as const;

export type Relacao = 'responde' | 'responde_parte' | 'pergunta_ao_assistente' | 'vai_ver' | 'reacao' | 'outro_assunto';
export interface Notas {
  relacao: Relacao; itens: number[]; humano: number; quem_e: number;
  /** Já deu a resposta que tem; insistir no detalhe seria repetitivo. */
  encerra?: number;
  /** A pergunta do cliente está na alçada do assistente. */
  alcada?: number;
}
export type Acao = 'fechar' | 'fechar_parcial' | 'de_volta' | 'humano' | 'quem_e' | 'responder' | 'fora_da_alcada' | 'avisar_almir' | 'avisar_time' | 'esperar';

/** O que nunca sai na pergunta de um agente (o motivo volta ao agente). */
export function perguntaProibida(t: string): string | null {
  const s = String(t ?? '');
  if (/(?<!\p{L})(ritua(l|is)|dossi[êe]s?|hermes|n8n|jev|mcp|clio|grok|bot|openbot|payload|idempot\p{L}*|dry.?run|prompt|agente)(?!\p{L})/iu.test(s)) return 'termo_interno';
  if (/(?<!\p{L})(mensalidade|boleto|pix|fatura|cobran[çc]a|desconto|or[çc]amento|contrato|reajuste|pagamento)(?!\p{L})/iu.test(s)) return 'assunto_do_almir';
  if (/[—–]/.test(s)) return 'travessao';
  if (/https?:\/\/|www\./i.test(s)) return 'link';
  return null;
}

/**
 * 2.49.1 (Almir, 30/11: "muitos vídeos a gente faz por IA; da Softy ele falou que foi, mas a imagem do móvel preto foi
 * a gente que fez com IA; não faz essas perguntas pro cliente"): pedido que pergunta ao cliente se uma peça, imagem,
 * vídeo ou projeto mostrado em post, reel, anúncio ou arquivo da agência é dele, real ou feito por ele não sai.
 */
export const CORTE_DA_PECA_DA_AGENCIA = 0.7;
export function perguntaSobrePecaDaAgencia(): Record<string, PerguntaJev> {
  return {
    peca_da_agencia: {
      type: 'noul',
      instructions: 'O pedido em "pedido" pergunta ao cliente se uma imagem, foto, vídeo, arte, ambiente ou projeto que aparece num post, reel, anúncio ou material da agência é dele, é real, foi feito ou entregue por ele (autoria ou origem da peça)? Pedir material novo (fotos, vídeos, prints) ou um dado do negócio NÃO conta.',
      criteria: { true: 'Pergunta se uma peça já mostrada é do cliente, real ou feita por ele', false: 'Pede material novo ou um dado do negócio' },
    },
  };
}

/**
 * Quem é ouvido depois da pergunta: só gente do cliente (agência e avisos automáticos nunca).
 * 25/11: o Almir pediu "nunca deixe um cliente no vácuo" (na Casa dos Assados respondeu outra pessoa da equipe,
 * não a marcada). Então qualquer pessoa do cliente é ouvida; o Jev separa resposta de outro assunto.
 */
export function ouvida(
  m: { papel: string | null; remetente: string | null; resposta_a: string | null; texto?: string | null },
  a: { marcar_numero: string; marcar_numeros?: string[] },
  nossos: Set<string>,
): 'marcada' | 'citou' | 'outra_pessoa' | 'agencia' | null {
  // 30/11: quem marca o assistente fala com ele, não responde o assunto (caso Casa dos Assados: a tabela do cardápio
  // com "@assistente ... pra atualizar o cardápio" fechou o retorno da semana como "é com o Almir").
  if (marcaOAssistente(m.texto)) return null;
  // 27/11: o que o Almir diz no grupo também resolve o assunto ("Já foi confirmado na imagem 69,90").
  if (String(m.papel ?? '').startsWith('agencia')) return 'agencia';
  if (!String(m.papel ?? '').startsWith('cliente')) return null;
  if (m.resposta_a && nossos.has(m.resposta_a)) return 'citou';
  const marcados = a.marcar_numeros?.length ? a.marcar_numeros : [a.marcar_numero];
  if (m.remetente && marcados.includes(m.remetente)) return 'marcada';
  return 'outra_pessoa';
}

function horaSP(ms: number) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', hour: '2-digit', weekday: 'short', hour12: false })
    .formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  const dia = ({ Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 } as Record<string, number>)[p.weekday];
  return { dia, hora: Number(p.hour) % 24 };
}

/** Pergunta nova e lembrete: dia útil, 8h às 19h. Resposta a quem falou: todo dia, 8h às 21h. */
export function emHorario(tipo: string, ms: number): boolean {
  const { dia, hora } = horaSP(ms);
  if (tipo === 'pergunta' || tipo === 'lembrete') return dia >= 1 && dia <= 5 && hora >= 8 && hora < 19;
  return hora >= 8 && hora < 21;
}

const semAcento = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();

export const MAXIMO_MARCADOS = 6;
/** Fatia das mensagens do cliente acima da qual uma pessoa só é "quem responde" (sem nome no pedido). */
export const QUEM_RESPONDE_SOZINHO = 0.8;

/**
 * Quem marcar (pedido do Almir: "sempre marcar o membro do grupo referente ou todos").
 * Nome: essa pessoa. "dono": quem mais fala. "todos": todo mundo do cliente. Sem nada: a pessoa que responde
 * quase sempre (80% ou mais das mensagens do cliente) ou, se não houver, todos. Nome desconhecido: [].
 */
export function escolherPessoas<P extends { numero: string; nome: string | null; mensagens: number }>(pessoas: P[], marcar: string | null | undefined): P[] {
  const ordem = [...pessoas].sort((a, b) => b.mensagens - a.mensagens);
  if (!ordem.length) return [];
  const alvo = semAcento(String(marcar ?? ''));
  const todos = ordem.slice(0, MAXIMO_MARCADOS);
  if (['todos', 'todas', 'todo mundo', 'pessoal', 'equipe', 'grupo'].includes(alvo)) return todos;
  if (!alvo) {
    const total = ordem.reduce((s, p) => s + p.mensagens, 0);
    return ordem.length === 1 || ordem[0].mensagens / Math.max(total, 1) >= QUEM_RESPONDE_SOZINHO ? [ordem[0]] : todos;
  }
  const um = escolherPessoa(ordem, marcar);
  return um ? [um] : [];
}

/** "dono" ou vazio: quem do cliente mais fala no grupo. Nome: casa pelo nome (sem acento). */
export function escolherPessoa<P extends { numero: string; nome: string | null; mensagens: number }>(pessoas: P[], marcar: string | null | undefined): P | null {
  const alvo = semAcento(String(marcar ?? ''));
  const ordem = [...pessoas].sort((a, b) => b.mensagens - a.mensagens);
  if (!alvo || ['dono', 'dona', 'responsavel', 'cliente', 'quem decide'].includes(alvo)) return ordem[0] ?? null;
  return ordem.find((p) => semAcento(p.nome ?? '').split(/\s+/).some((n) => n === alvo) || semAcento(p.nome ?? '') === alvo || semAcento(p.nome ?? '').startsWith(alvo)) ?? null;
}

export const RELACOES: Record<Relacao, string> = {
  responde: 'As mensagens novas do cliente respondem à pergunta feita (no todo ou na maior parte).',
  responde_parte: 'Respondem só uma parte da pergunta; falta algum dos itens pedidos.',
  pergunta_ao_assistente: 'O cliente faz uma pergunta ou pede algo de volta, sobre esse mesmo tema, em vez de responder.',
  vai_ver: 'O cliente avisa que vai ver, conferir ou responder depois, sem responder ainda.',
  reacao: 'Só uma reação curta (ok, joinha, obrigado, emoji) sem conteúdo.',
  outro_assunto: 'Fala de outro assunto, que não é a pergunta feita.',
};

/** Uma chamada só: relação das mensagens novas, um Noul por item, humano e quem_e. */
export function perguntasAoJev(itens: string[]): Record<string, PerguntaJev> {
  const q: Record<string, PerguntaJev> = {
    relacao: {
      type: 'choice',
      instructions: 'O assistente da agência fez a pergunta em "pergunta_feita" ao cliente no grupo; "conversa_do_assunto" traz em ordem a conversa do grupo, de antes da pergunta até agora: imagens descritas, o que o cliente, o Almir e o assistente disseram (uma resposta curta como "sim" ou "os mesmos da imagem" se refere ao que veio antes dela). Olhe as mensagens marcadas como novas. Qual destas descreve melhor as mensagens novas?',
      criteria: RELACOES,
    },
    humano: {
      type: 'noul',
      instructions: 'As mensagens novas DO CLIENTE (não as do Almir nem as do assistente) pedem à agência algo que só o dono da agência pode decidir ou responder: preço ou desconto do serviço da agência, prazo de entrega da agência, contrato, cobrança, uma decisão, ou trazem reclamação ou insatisfação? Informar os preços dos próprios produtos do cliente, ou contar o resultado dele, NÃO conta.',
      criteria: { true: 'Pede à agência preço, prazo, desconto, decisão, ou reclama', false: 'Só responde, informa ou comenta, sem pedir decisão à agência nem reclamar' },
    },
    quem_e: {
      type: 'noul',
      instructions: 'O cliente pergunta quem está falando, se é um robô, uma pessoa ou um assistente?',
    },
    encerra: {
      type: 'noul',
      instructions: 'Lendo a conversa inteira: o cliente já respondeu o principal do assunto (se fechou ou não, se tem ou não, ou por que ainda não dá para dizer), e o que falta é detalhe secundário (quantas cotações, valor, motivo)? Ex.: "não teve fechamento nenhum, dezembro está zerado"; "ainda é cedo, foram 5 contatos e só dei o primeiro retorno". Gente de verdade não insiste no detalhe depois disso.',
      criteria: { true: 'Já respondeu o principal; o que falta é detalhe secundário e insistir soaria robótico', false: 'O principal ainda não foi respondido, ou o cliente disse que vai ver depois' },
    },
    alcada: {
      type: 'noul',
      instructions: 'Se o cliente fez uma pergunta ou um pedido ao assistente nas mensagens novas: dá para responder só com o que já está na conversa, no pedido e no contexto, sem decidir nada pela agência? Dentro da alçada: dúvida sobre a própria pergunta do assistente (o que ele quer saber, para que é, em que formato mandar, se precisa de planilha). Fora da alçada: preço, prazo, desconto, contrato, cobrança, reclamação, decisão de campanha ou pedido de trabalho ao time (atualizar cardápio, mudar arte, postar algo). Sem pergunta nem pedido do cliente, responda sim.',
      criteria: { true: 'Dá para responder pela conversa, sem decidir nada pela agência', false: 'É preço, prazo, decisão, reclamação, pedido de trabalho, ou precisaria inventar' },
    },
  };
  itens.forEach((item, i) => {
    q[`item_${i}`] = {
      type: 'noul',
      instructions: { pergunta: 'Lendo "conversa_do_assunto" inteira e em ordem, este ponto já está resolvido? Vale o que o cliente disse, o que mostrou em imagem (preço, data, nome escritos na arte ou no print) e o que o Almir confirmou; uma resposta curta como "sim", "isso" ou "os mesmos da imagem" se refere ao que veio antes. Também conta como resolvido quando a resposta torna o ponto desnecessário (ex.: disse que não vai ter recesso, então as datas do recesso não se aplicam).', ponto: item },
      criteria: { true: 'A conversa já responde o ponto (dito, mostrado em imagem ou confirmado pelo Almir) ou ele deixou de fazer sentido', false: 'O ponto ainda faz sentido e ninguém respondeu, ou ficou vago' },
    };
  });
  return q;
}

export function lerNotas(r: ResultadoJev, n: number): Notas {
  const rel = r.answers.relacao?.choice as Relacao | undefined;
  return {
    relacao: rel && rel in RELACOES ? rel : 'outro_assunto',
    itens: Array.from({ length: n }, (_, i) => probabilidadeNoul(r.answers[`item_${i}`]) ?? 0),
    humano: probabilidadeNoul(r.answers.humano) ?? 0,
    quem_e: probabilidadeNoul(r.answers.quem_e) ?? 0,
    encerra: probabilidadeNoul(r.answers.encerra) ?? 0,
    // Sem nota de alçada, na dúvida o assistente não responde no grupo (encaminha).
    alcada: probabilidadeNoul(r.answers.alcada) ?? 0,
  };
}

const dentro = (x: number) => x >= FAIXA_DE_DUVIDA[0] && x <= FAIXA_DE_DUVIDA[1];
/** Alguma nota que decide ficou perto do corte: vale pedir mais duas e usar a mediana. */
// 2.49: encerra e alçada perto dos cortes deles (0,7 e 0,8) também pedem a mediana de 3.
const perto = (x: number | undefined, corte: number) => x !== undefined && Math.abs(x - corte) <= 0.1;
export const precisaDeMediana = (n: Notas) => n.itens.some(dentro) || dentro(n.humano) || dentro(n.quem_e) || perto(n.encerra, CORTE_DO_ENCERRA) || perto(n.alcada, CORTE_DA_ALCADA);

const mediana = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
export function combinarNotas(lista: Notas[]): Notas {
  const conta = new Map<Relacao, number>();
  for (const n of lista) conta.set(n.relacao, (conta.get(n.relacao) ?? 0) + 1);
  const relacao = [...conta.entries()].sort((a, b) => b[1] - a[1])[0][0];
  return {
    relacao,
    itens: lista[0].itens.map((_, i) => mediana(lista.map((n) => n.itens[i]))),
    humano: mediana(lista.map((n) => n.humano)),
    quem_e: mediana(lista.map((n) => n.quem_e)),
    encerra: mediana(lista.map((n) => n.encerra ?? 0)),
    alcada: mediana(lista.map((n) => n.alcada ?? 0)),
  };
}

export function decidir(
  a: { o_que_conta: string[]; pode_perguntar_de_volta: boolean; perguntou_de_volta: boolean; envios_ao_cliente: number },
  n: Notas,
): { acao: Acao; item?: string; faltam: string[] } {
  // Reação sozinha ("👍", "ok") só fecha com nota alta: um joinha para "manda as fotos?" não entrega as fotos.
  const corte = n.relacao === 'reacao' ? CORTE_DA_REACAO : CORTE;
  const faltam = a.o_que_conta.filter((_, i) => (n.itens[i] ?? 0) < corte);
  const cobriuAlgum = faltam.length < a.o_que_conta.length;
  // 30/11: conversa de outro assunto nunca vira "é com o Almir" deste assunto (o Almir lê o grupo e marcação do
  // assistente tem caminho próprio). Antes, a tabela do cardápio fechou o retorno da semana como precisa_do_almir.
  // Fora do assunto o assistente fica calado no grupo; se o cliente pediu algo que é do Almir, só ele é avisado.
  if (n.relacao === 'outro_assunto') {
    if (n.quem_e >= CORTE) return { acao: 'quem_e', faltam };
    if (n.humano >= CORTE) return { acao: 'avisar_almir', faltam };
    // Pedido de trabalho no meio de outro assunto ("muda a arte de ontem"): calado no grupo, recado ao time.
    return { acao: (n.alcada ?? 1) < CORTE_DO_PEDIDO_FORA ? 'avisar_time' : 'esperar', faltam };
  }
  if (n.humano >= CORTE) return { acao: 'humano', faltam };
  if (n.quem_e >= CORTE) return { acao: 'quem_e', faltam };
  // Pergunta do cliente sobre o assunto: só responde no grupo o que está na alçada; o resto vai a quem decide.
  if (n.relacao === 'pergunta_ao_assistente') return { acao: (n.alcada ?? 0) >= CORTE_DA_ALCADA ? 'responder' : 'fora_da_alcada', faltam };
  if (faltam.length === 0) return { acao: 'fechar', faltam };
  const falou = n.relacao === 'responde' || n.relacao === 'responde_parte';
  // 30/11 (Mirante, Skyfleet): quem já deu o quadro que tem ("não fechou nenhuma", "ainda é cedo") não é perguntado
  // de novo pelo detalhe; fecha com o que veio.
  if (falou && (n.encerra ?? 0) >= CORTE_DO_ENCERRA) return { acao: 'fechar_parcial', faltam };
  const respondeu = falou && cobriuAlgum;
  if (!respondeu) return { acao: 'esperar', faltam };
  // Precisa sobrar espaço para a de volta E para o fechamento depois dela.
  const cabeDeVolta = a.pode_perguntar_de_volta && !a.perguntou_de_volta && a.envios_ao_cliente + 2 <= MAXIMO_AO_CLIENTE;
  return cabeDeVolta ? { acao: 'de_volta', item: faltam[0], faltam } : { acao: 'fechar_parcial', faltam };
}

/** O texto efetivo de uma mensagem ouvida (áudio pela transcrição, imagem pela descrição). */
export function conteudoDe(m: { tipo: string | null; texto: string | null; transcricao: string | null; transcricao_status: string | null; descricao_midia: string | null }): string {
  const partes: string[] = [];
  if (m.tipo === 'audio') partes.push(m.transcricao_status === 'ok' && m.transcricao ? `[áudio] ${m.transcricao}` : '[áudio sem transcrição]');
  else if (m.texto) partes.push(m.texto);
  if (m.descricao_midia) partes.push(`[${m.tipo ?? 'mídia'}: ${m.descricao_midia}]`);
  if (!partes.length && m.tipo && m.tipo !== 'texto') partes.push(`[${m.tipo} sem legenda]`);
  return partes.join(' ').slice(0, 2000);
}
