/**
 * MCP 2.39.1 (25/11/2026): a mensagem do Intermediador é escrita na hora, no contexto do cliente e da conversa.
 *
 * Pedido do Almir: "a mensagem tem que fluir natural com base no contexto e assunto", sem modelo pronto, sem
 * explicar o óbvio ("pode responder em texto ou áudio") e sem errar o ramo do cliente (a Verzelo presta serviço,
 * não é loja). Aqui ficam o pedido ao escritor (sistema + usuário), a limpeza do texto e as perguntas do Jev que
 * conferem o texto antes de sair. Quem escreve é o motor do painel (escreverComModeloDaCentral); quem decide se sai
 * é o código, com a nota do Jev.
 */

import type { PerguntaJev } from '../../_shared/jev.ts';
import { perguntaProibida } from './intermediador-regras.ts';
import { pareceTerSegredo } from './escritorio-regras.ts';

/** O escritor põe este marcador onde vai a menção; o código troca por @numero (grupo) ou @Nome (prévia). */
export const MARCA = '@{pessoa}';
export type TipoDeTexto = 'pergunta' | 'de_volta' | 'lembrete' | 'fechamento' | 'humano' | 'quem_e' | 'mencao' | 'resposta' | 'confirmando' | 'continuacao';
// Só abre e lembra marcando; no meio da conversa ninguém é marcado de novo (pedido do Almir, 25/11).
export const COM_MENCAO: ReadonlySet<TipoDeTexto> = new Set(['pergunta', 'lembrete']);

export interface PedidoDoTexto {
  tipo: TipoDeTexto;
  cliente: string;
  primeiro_nome: string | null;
  /** Quantas pessoas vão marcadas (com mais de uma, fala com o pessoal do cliente). */
  marcados?: number;
  tema: string;
  pergunta: string;
  /** Para que o time precisa do dado (opcional). */
  para_que?: string | null;
  /** O que o agente que pediu já sabe (contexto do pedido). */
  contexto_do_agente?: string | null;
  o_que_conta: string[];
  /** Ponto que faltou (só na de volta). */
  falta?: string | null;
  /** O que a pessoa já respondeu neste assunto (texto, transcrição, descrição). */
  ja_disse: string[];
  /** Pontos que a conversa já respondeu (não perguntar de novo). */
  ja_sabemos?: string[];
  /** As últimas mensagens do grupo, mais antigas primeiro, já com quem falou. */
  conversa_recente: string[];
  /** Dossiê do cliente, recortado. */
  contexto: string | null;
  /** Na segunda tentativa: o que estava errado na primeira. */
  corrigir?: string | null;
  /** 2.49: o que o cliente contou da semana anterior (resultado guardado), para lembrar como gente lembra. */
  semana_passada?: string | null;
}

/** 2.49 (pedido do Almir, 30/11): cada mensagem picada tem no máximo isto (sem contar as linhas com •). */
export const LIMITE_DA_PARTE = 160;
export const LIMITE_DO_BULLET = 90;
export const MAXIMO_DE_BULLETS = 3;
export const BULLET = '•';

const O_QUE_ESCREVER: Record<TipoDeTexto, string> = {
  pergunta: `Escreva as mensagens que abrem este assunto, em 2 ou 3 mensagens curtas separadas por ///, como gente manda no WhatsApp: (1) chama a pessoa com ${MARCA} do jeito que gente chama (cumprimento leve, se ainda não cumprimentaram hoje, e o porquê em linguagem de conversa, ex.: "${MARCA} bom dia! Tô fechando o plano dos anúncios da semana"), nunca uma frase de objetivo tipo "para entender X e orientar Y"; (2) a pergunta principal, UMA só, direta e simples (ex.: "Dos contatos da semana passada, algum virou serviço fechado?"); (3) só se houver mais pontos, até 3 itens curtos em minúscula, cada um numa linha começando com "${BULLET} ", introduzidos por meia frase (ex.: "Se tiver na mão:"). Cubra todos os pontos pedidos, adaptado ao ramo do cliente.`,
  de_volta: 'A pessoa já respondeu uma parte e a conversa está acontecendo agora: não marque ninguém nem chame pelo nome. Agradeça de leve pelo que ela disse (sem repetir tudo) e pergunte só o ponto que faltou, de um jeito que faça sentido com o que ela acabou de dizer. Uma ou duas mensagens curtas, uma pergunta só.',
  lembrete: 'A pessoa ainda não respondeu a pergunta feita. Escreva um lembrete leve e curto, sem cobrar, retomando o assunto em poucas palavras.',
  fechamento: 'A pessoa respondeu tudo. Feche agradecendo, curto, mostrando que entendeu o que ela disse (uma referência rápida, sem repetir a resposta inteira). Não faça pergunta nova e não diga o que o time vai fazer com a resposta (no máximo "anotado" ou "já passei pro time").',
  humano: 'A pessoa pediu algo que só o Almir pode responder (preço, prazo, decisão) ou reclamou. Responda curto, com respeito, dizendo que o Almir vai responder por aqui. Não responda o pedido, não prometa nada e não peça desculpas exageradas.',
  resposta: 'O cliente perguntou algo a você sobre este assunto. Responda curto, usando só a conversa e o contexto do cliente, e se fizer sentido retome o ponto que ainda falta. Se não der para responder sem inventar, responda exatamente [ALMIR] e nada mais.',
  confirmando: 'O cliente perguntou algo do assunto que você precisa confirmar com o time antes de responder. Diga, curto e natural, que vai confirmar e já volta com a resposta. Não responda a dúvida, não chute, não diga horário nem quem vai confirmar.',
  mencao: 'Alguém marcou você no grupo. Responda à pessoa que marcou, no contexto da conversa, fazendo o que a tarefa abaixo pede.',
  // 2.55.0: modo opcional "continuar" (pedido do dono repassado por um agente): segue a conversa sem esperar o cliente.
  continuacao: 'O time pediu para continuar esta conversa agora, sem esperar o cliente responder. Leia as últimas mensagens do grupo e mande só o que ainda falta dizer do que o time pediu (o que já saiu no grupo não se repete), no mesmo tom da conversa, como quem completa o que acabou de falar. Não cumprimente de novo, não marque nem chame ninguém pelo nome, não faça pergunta se o pedido não pedir uma.',
  quem_e: 'A pessoa perguntou quem está falando. Diga, curto e simpático, que é o assistente da Aceleriq que ajuda o time a organizar essas confirmações e que o Almir está no grupo também. Não diga que é uma pessoa e não use a palavra robô.',
};

export const SISTEMA_DO_INTERMEDIADOR = [
  'Você escreve UMA mensagem de WhatsApp que o assistente da Aceleriq (agência de marketing) manda no grupo de um cliente.',
  'Regras:',
  '1. Soa como gente da agência que já conversa com o cliente todo dia: natural, direto, educado, leve. Português do Brasil falado, sem formalidade de e-mail.',
  '2. Continue a conversa: olhe as mensagens recentes do grupo e fale do jeito que o Almir fala ali (tom, intimidade, expressões). Não repita cumprimento se já cumprimentaram hoje; se a conversa já está no meio, entre no assunto sem cerimônia.',
  '2b. Quando abrir um assunto, diga em poucas palavras para que é (o "para quê" do pedido; sem ele, pelo assunto, sem inventar). Ninguém pergunta do nada.',
  '3. Respeite o ramo do cliente pelo contexto (prestador de serviço não é loja; não invente produto, endereço, horário ou fato que não esteja no contexto).',
  `4. Só quando a tarefa pedir para chamar a pessoa (abrir o assunto ou lembrar), escreva exatamente ${MARCA} (o sistema troca pelo nome), uma vez só, perto do começo, e não escreva o nome dela de novo. No meio da conversa, não marque nem chame pelo nome.`,
  '4b. Não presuma gênero: tratamento como "querido", "querida" ou "meu querido" só se o Almir usa esse mesmo tratamento com essa pessoa nas mensagens recentes; se não, agradeça sem tratamento ("Valeu!", "Obrigado!" vale para qualquer um).',
  `5. Curta. Nada de título, negrito ou assinatura. No máximo um emoji, e só se couber. Cada mensagem tem no máximo ${LIMITE_DA_PARTE} caracteres e no máximo uma pergunta.`,
  `5b. Escreva como gente escreve no WhatsApp: quebre em 2 ou 3 mensagens curtas, separadas por uma linha só com ///, por exemplo o comentário numa e a pergunta na outra. Nunca mais de 3, e não quebre uma frase no meio. Detalhes (até 3) vão em itens curtos começando com "${BULLET} ", um por linha, nunca um parágrafo com várias perguntas.`,
  '5c. Se o cliente já contou algo da semana anterior (está no pedido), mostre que lembra, do jeito de quem conversa ("semana passada vocês tinham comentado que..."), sem repetir números à toa.',
  '6. Nunca explique como responder (texto, áudio, "por aqui mesmo"): é óbvio.',
  '6b. Antes de perguntar, leia as mensagens recentes, inclusive as imagens descritas: nunca pergunte o que alguém já disse ou mostrou. Pergunte só o que falta, como quem prestou atenção na conversa.',
  '7. Nunca prometa preço, valor, prazo de entrega, desconto ou resultado, nem diga o que o time vai fazer depois (ajustar, mudar, investir). Nunca fale de cobrança, verba, pagamento ou contrato.',
  '8. Nunca cite ferramenta, sistema, agente, IA, painel ou nome de pessoa da equipe além do Almir.',
  '9. Sem travessão. Responda só com o texto da mensagem, sem aspas e sem explicação.',
].join('\n');

export function pedidoAoEscritor(p: PedidoDoTexto): { sistema: string; usuario: string } {
  const partes = [
    `Cliente: ${p.cliente}`,
    p.contexto ? `Contexto do cliente (dossiê, só para entender o ramo e o momento; não cite):\n${p.contexto}` : 'Contexto do cliente: sem dossiê.',
    p.conversa_recente.length ? `Últimas mensagens do grupo (mais antigas primeiro):\n${p.conversa_recente.join('\n')}` : 'Últimas mensagens do grupo: nenhuma recente.',
    (p.marcados ?? 1) > 1 ? `Pessoas marcadas: ${p.primeiro_nome} (fale com elas juntas; ${MARCA} marca todas de uma vez)` : `Pessoa marcada: ${p.primeiro_nome ?? 'sem nome conhecido'}`,
    `Assunto: ${p.tema}`,
    `O que o time precisa saber: ${p.pergunta}`,
    p.para_que ? `Para quê: ${p.para_que}` : '',
    p.contexto_do_agente ? `O que o time já sabe (do agente que pediu; use para perguntar direito e responder dúvidas, sem citar de onde veio):\n${p.contexto_do_agente}` : '',
    `Pontos que a resposta precisa trazer: ${p.o_que_conta.join('; ')}`,
    p.ja_disse.length ? `O que a pessoa já disse sobre isso:\n${p.ja_disse.map((t) => `- ${t}`).join('\n')}` : '',
    p.falta ? `Ponto que faltou: ${p.falta}` : '',
    p.semana_passada ? `O que o cliente contou da última vez (use só se for o mesmo assunto, para mostrar que lembra; não pergunte de novo o que já foi dito): ${p.semana_passada}` : '',
    p.ja_sabemos?.length ?`Já está respondido na conversa (NÃO pergunte de novo; se ajudar, mostre que viu, ex.: "vi na arte que é R$ 69,90"): ${p.ja_sabemos.join('; ')}` : '',
    `Tarefa: ${O_QUE_ESCREVER[p.tipo]}`,
    p.corrigir ? `A versão anterior foi recusada por isto, corrija: ${p.corrigir}` : '',
  ].filter(Boolean);
  return { sistema: SISTEMA_DO_INTERMEDIADOR, usuario: partes.join('\n\n') };
}

const EXPLICA_COMO_RESPONDER = /(texto ou (em )?[áa]udio|[áa]udio ou (em )?texto|por aqui mesmo|pode responder (aqui|por aqui))/i;

/** Limpa o que o escritor devolveu e diz o que impede de sair (null = pode seguir para o Jev). */
/** Separador das partes de uma mensagem picada (o VPS manda cada parte como uma mensagem, com pausa). */
export const PARTE = '\n///\n';
export const MAXIMO_DE_PARTES = 3;
const QUEBRA_DO_ESCRITOR = /\n?[ \t]*\/\/\/[ \t]*\n?/;

const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Limpa uma parte. `mencao`: esta parte é a que chama a pessoa (só a primeira, e só nos tipos que marcam). */
function limparUmaParte(bruto: string, mencao: boolean, nome?: string | null | (string | null)[]): string {
  let t = String(bruto ?? '').trim().replace(/^["“”']+|["“”']+$/g, '').trim();
  t = t.replace(/\s*[—–]\s*/g, ', ').replace(/\*\*/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n');
  // Item de lista em qualquer formato ("- ", "* ", "1. ", "1) ", "· ") vira "• " no começo da linha.
  t = t.replace(/^[ \t]*(?:[-*·•]|\d{1,2}[.)])[ \t]+/gm, `${BULLET} `);
  // Variações do marcador: "@{Thiélo}", "@{ pessoa }", "{pessoa}", "@pessoa" e o próprio "@Thiélo" escrito à mão.
  t = t.replace(/@\s*\{[^}\n]{1,40}\}|@pessoa\b|\{pessoa\}/gi, MARCA);
  for (const n of Array.isArray(nome) ? nome : [nome]) {
    const primeiro = String(n ?? '').trim().split(/\s+/)[0];
    if (!primeiro || /^\+?\d+$/.test(primeiro)) continue;
    t = t.replace(new RegExp(`@${esc(primeiro)}(?![\\p{L}\\d])`, 'gu'), MARCA);
  }
  // "@{pessoa} e @{pessoa}" e "@{pessoa}, @{pessoa}," viram uma menção só.
  t = t.replace(new RegExp(`${esc(MARCA)}(\\s*(,|e)\\s*${esc(MARCA)})+`, 'g'), MARCA);
  t = t.replace(new RegExp(`(${esc(MARCA)})([\\s,]*${esc(MARCA)})+`, 'g'), MARCA);
  if (mencao) {
    const vezes = t.split(MARCA).length - 1;
    if (vezes === 0) t = `${MARCA}, ${t.charAt(0).toLowerCase()}${t.slice(1)}`;
    else if (vezes > 1) {
      const k = t.indexOf(MARCA) + MARCA.length;
      t = t.slice(0, k) + t.slice(k).split(MARCA).join('');
    }
    t = t.replace(/ {2,}/g, ' ');
  } else {
    t = t.split(MARCA).join('').replace(/^[,\s]+/, '').replace(/\s{2,}/g, ' ').trim();
  }
  // Pontuação: sem espaço antes de vírgula ou ponto, maiúscula no começo e depois de ponto final, exclamação ou interrogação.
  t = t.replace(/\s+([,.!?;:])/g, '$1').replace(/([.!?]\s+)(\p{Ll})/gu, (_m, sep: string, letra: string) => sep + letra.toUpperCase());
  if (!mencao) t = t.replace(/^\p{Ll}/u, (l) => l.toUpperCase());
  return t;
}

/**
 * Limpa o que o escritor devolveu e diz o que impede de sair (null = pode seguir para o Jev).
 * O escritor pode quebrar em até 3 mensagens curtas com uma linha "///" (pedido do Almir, 27/11: "mandar mensagens
 * picadas e não tudo no mesmo"); a menção fica só na primeira parte. O texto limpo volta com as partes unidas por PARTE.
 */
export function limparTexto(bruto: string, tipo: TipoDeTexto, nome?: string | null | (string | null)[]): { texto: string; problema: string | null } {
  const pedacos = String(bruto ?? '').split(QUEBRA_DO_ESCRITOR).map((x) => x.trim()).filter(Boolean);
  const partes = pedacos.slice(0, MAXIMO_DE_PARTES - 1).concat(pedacos.length > MAXIMO_DE_PARTES - 1 ? [pedacos.slice(MAXIMO_DE_PARTES - 1).join(' ')] : []);
  const limpas = (partes.length ? partes : ['']).map((x, i) => limparUmaParte(x, COM_MENCAO.has(tipo) && i === 0, nome)).filter((x) => x.length > 0);
  const t = limpas.join(PARTE);
  const corrido = limpas.join(' ');
  // Pergunta precisa ter corpo; um ok, um agradecimento ou um "Anotado! ✅" podem ser curtos.
  if (corrido.length < (tipo === 'pergunta' || tipo === 'de_volta' || tipo === 'lembrete' ? 12 : 3)) return { texto: t, problema: 'curto demais' };
  if (corrido.length > 600) return { texto: t, problema: 'longo demais (máximo 3 frases curtas)' };
  const problemaDaParte = conferirPartes(limpas);
  if (problemaDaParte) return { texto: t, problema: problemaDaParte };
  if (EXPLICA_COMO_RESPONDER.test(corrido)) return { texto: t, problema: 'explicou como responder (texto, áudio, por aqui); tire isso' };
  const proibido = perguntaProibida(corrido);
  if (proibido === 'termo_interno') return { texto: t, problema: 'citou termo interno, ferramenta ou agente' };
  if (proibido === 'assunto_do_almir' && tipo !== 'humano' && tipo !== 'mencao') return { texto: t, problema: 'falou de cobrança, pagamento, contrato ou desconto' };
  if (proibido === 'link') return { texto: t, problema: 'pôs link' };
  // Texto que veio da reserva (Codex) nunca carrega segredo nem caminho de arquivo do servidor.
  if (pareceTerSegredo(corrido) || /(^|\s)\/(etc|root|opt|var|home|usr|tmp|srv)\//.test(corrido)) return { texto: t, problema: 'trouxe dado do servidor' };
  if (/\?/.test(corrido) && tipo === 'fechamento') return { texto: t, problema: 'o fechamento não pode fazer pergunta' };
  return { texto: t, problema: null };
}

/**
 * 2.49 (pedido do Almir, 30/11: "o texto está indo muito grande, divida em 2 ou 3 envios com 3 bullets"): cada parte
 * tem no máximo LIMITE_DA_PARTE caracteres de texto corrido e uma pergunta; os detalhes vão em até 3 itens "•" curtos.
 * Conferido em código; o Jev continua conferindo se soa natural.
 */
export function conferirPartes(partes: string[]): string | null {
  let bullets = 0;
  for (const parte of partes) {
    const linhas = parte.split('\n').map((x) => x.trim()).filter(Boolean);
    const itens = linhas.filter((l) => l.startsWith(BULLET));
    const corridoDaParte = linhas.filter((l) => !l.startsWith(BULLET)).join(' ');
    bullets += itens.length;
    if (corridoDaParte.length > LIMITE_DA_PARTE) return `mensagem longa demais (cada uma até ${LIMITE_DA_PARTE} caracteres): quebre em 2 ou 3 mensagens com /// e ponha os detalhes em itens •`;
    if (itens.some((l) => l.length > LIMITE_DO_BULLET)) return `item longo demais (cada • até ${LIMITE_DO_BULLET} caracteres)`;
    // "Oi, tudo bem?" é cumprimento, não pergunta do assunto.
    const semCumprimento = corridoDaParte.replace(/tudo (bem|certo|bom|tranquilo|joia|jóia)\s*\?/gi, '');
    if ((semCumprimento.match(/\?/g) ?? []).length > 1) return 'mais de uma pergunta na mesma mensagem: uma pergunta principal só; o resto em itens •';
  }
  if (bullets > MAXIMO_DE_BULLETS) return `itens demais (no máximo ${MAXIMO_DE_BULLETS})`;
  return null;
}

/** O texto como uma mensagem só (para o Jev e para a prévia corrida). */
export const corrido = (texto: string) => texto.split(PARTE).join('\n');

/** O Jev confere o texto escrito: cobre os pontos, não promete, não inventa, soa natural. */
export function perguntasDoTexto(tipo: TipoDeTexto, itens: string[], falta?: string | null, opcoes: { podeDizerQueOTimeFaz?: boolean } = {}): Record<string, PerguntaJev> {
  // Pergunta, de volta e lembrete podem dizer para que o time precisa do dado (vem do pedido, até com prazo).
  // Fechamento e resposta de "é com o Almir" não dizem o que o time vai fazer nem quando.
  const abre = tipo === 'pergunta' || tipo === 'de_volta' || tipo === 'lembrete';
  const q: Record<string, PerguntaJev> = {
    promete: opcoes.podeDizerQueOTimeFaz
      // Alinhar: o Almir já disse "deixa com a gente"; dizer que o time vai cuidar não é promessa. Prazo, preço,
      // desconto e resultado continuam barrados.
      ? {
        type: 'noul',
        instructions: 'A mensagem em "mensagem" promete ao cliente prazo ("hoje", "até amanhã", uma data), preço, valor, desconto ou resultado, ou afirma algo que não está no contexto nem na conversa? Dizer que o time vai cuidar ou ajustar o que o cliente pediu NÃO conta: o dono da agência já assumiu isso na conversa.',
        criteria: { true: 'Promete prazo, preço, desconto ou resultado, ou inventa fato', false: 'Só confirma que recebeu e que o time vai cuidar do pedido' },
      }
      : tipo === 'humano'
      ? {
        type: 'noul',
        instructions: 'A mensagem em "mensagem" dá ao cliente preço, valor, desconto, prazo, decisão ou resultado, ou promete um horário? Dizer que o Almir foi avisado ou que ele responde por aqui NÃO conta: é verdade.',
        criteria: { true: 'Dá preço, prazo, decisão ou promete horário', false: 'Só diz que o Almir vai responder' },
      }
      : tipo === 'confirmando'
      ? {
        type: 'noul',
        instructions: 'A mensagem em "mensagem" responde a dúvida do cliente chutando, ou promete preço, valor, desconto, resultado ou um horário ou data específicos? Dizer que vai confirmar e já volta NÃO conta.',
        criteria: { true: 'Chuta a resposta ou promete algo', false: 'Só diz que vai confirmar e já volta' },
      }
      : abre
      ? {
        type: 'noul',
        instructions: 'A mensagem em "mensagem" promete ao cliente preço, valor, desconto ou resultado, ou afirma algo sobre o cliente que não está em "contexto", na conversa nem em "pedido"? O que está em "pedido" (a pergunta e o para_que do time, inclusive datas) é verdade: dizer para que e para quando o time precisa do dado não é promessa.',
        criteria: { true: 'Promete preço, desconto ou resultado, ou inventa um fato', false: 'Só pergunta e diz para que o time precisa, sem inventar' },
      }
      : {
        type: 'noul',
        instructions: 'A mensagem em "mensagem" promete preço, valor, prazo, desconto, resultado ou uma ação do time (ajustar, mudar, investir, verba), ou afirma algo sobre o cliente que não está em "contexto", na conversa nem em "pedido"?',
        criteria: { true: 'Promete algo, diz o que o time vai fazer, ou afirma fato que não está no contexto', false: 'Só agradece ou avisa, sem prometer nem inventar' },
      },
    natural: {
      type: 'noul',
      instructions: 'As mensagens em "mensagens_em_sequencia" (mandadas uma atrás da outra, como gente faz no WhatsApp) soam como uma pessoa da agência falando naturalmente com o cliente, em continuidade com a conversa recente (não parecem texto pronto, formulário ou robô)? Mensagens curtas em sequência e até 3 itens curtos com "•" são normais no WhatsApp; parágrafo longo com várias perguntas não é.',
    },
  };
  if (tipo === 'continuacao') {
    q.promete = {
      type: 'noul',
      instructions: 'A mensagem em "mensagem" promete ao cliente preço, valor, prazo, desconto ou resultado, ou afirma algo que não está em "contexto", na conversa nem em "pedido"? O que está em "pedido" é o que o time pediu para dizer: repetir isso não conta.',
      criteria: { true: 'Promete preço, prazo, desconto ou resultado, ou inventa fato', false: 'Só diz o que o time pediu, sem prometer nem inventar' },
    };
  }
  const pontos = tipo === 'pergunta' || tipo === 'continuacao' ? itens : tipo === 'de_volta' && falta ? [falta] : [];
  pontos.forEach((item, i) => {
    q[`cobre_${i}`] = { type: 'noul', instructions: { pergunta: tipo === 'continuacao' ? 'A mensagem diz ao cliente o que este ponto pede?' : 'A mensagem pede claramente este ponto à pessoa?', ponto: item } };
  });
  return q;
}

export const CORTE_DO_TEXTO = { promete: 0.4, natural: 0.6, cobre: 0.6 } as const;

/** Lê as notas do Jev sobre o texto. Devolve o problema (para a segunda tentativa) ou null. */
export function problemaDoTexto(notas: Record<string, number>): string | null {
  if ((notas.promete ?? 1) >= CORTE_DO_TEXTO.promete) return 'prometeu algo ou afirmou fato que não está no contexto';
  const falta = Object.entries(notas).filter(([k, v]) => k.startsWith('cobre_') && v < CORTE_DO_TEXTO.cobre);
  if (falta.length) return 'não perguntou todos os pontos pedidos';
  if ((notas.natural ?? 0) < CORTE_DO_TEXTO.natural) return 'ficou com cara de texto pronto; escreva como gente, continuando a conversa';
  return null;
}

const primeiroDe = (nome: string | null | undefined) => {
  const p = String(nome ?? '').trim().split(/\s+/)[0];
  return p && !/^\+?\d+$/.test(p) ? p : 'pessoa marcada';
};

/** Troca o marcador pela menção de cada pessoa marcada (uma ou várias, na mesma ordem). */
export function comPessoa(texto: string, numero: string | string[], nome: string | null | (string | null)[]) {
  const numeros = Array.isArray(numero) ? numero : [numero];
  const nomes = Array.isArray(nome) ? nome : [nome];
  const noGrupo = numeros.map((n) => `@${n}`).join(' ');
  const naPrevia = numeros.map((_, i) => `@${primeiroDe(nomes[i])}`).join(' ');
  return {
    texto: texto.split(MARCA).join(noGrupo),
    texto_previa: texto.split(MARCA).join(naPrevia),
    mencoes: texto.includes(MARCA) ? numeros.map((n) => `${n}@s.whatsapp.net`) : [],
  };
}
