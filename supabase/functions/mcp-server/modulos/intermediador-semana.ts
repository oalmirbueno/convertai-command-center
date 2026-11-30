/**
 * MCP 2.49.0 (30/11/2026): o Intermediador lembra a semana.
 *
 * Pedido do Almir: "os agentes que perguntam quando leads fecharam têm que ser inteligentes: não repetir a mesma
 * pergunta na semana, entender os resultados de cada semana e ter memória para não ficar robótico". Aqui ficam as
 * regras puras: (1) o Jev decide se um pedido novo é o mesmo assunto de um pedido dos últimos 7 dias (nada de comparar
 * texto); (2) quando um assunto de resultado fecha, o escritor do painel extrai os números em JSON, o Jev confere cada
 * campo contra a conversa e o resultado vai ao cérebro do cliente e ao agente que pede.
 */

import { z } from 'https://esm.sh/zod@3.23.8';
import type { PerguntaJev, ResultadoJev } from '../../_shared/jev.ts';
import { probabilidadeNoul } from '../../_shared/jev.ts';

export const JANELA_DA_SEMANA_MS = 7 * 86_400_000;
/** Confiança mínima do Jev para dizer que é o mesmo assunto (na dúvida, abre o pedido novo). */
export const CORTE_DO_MESMO_ASSUNTO = 0.6;
/** Até quando o resultado de uma semana ainda serve de contexto para o escritor ("semana passada vocês..."). */
export const MEMORIA_DO_RESULTADO_MS = 21 * 86_400_000;
export const CORTE_DO_CAMPO = 0.7;

export interface Candidato { id: string; tema: string; pergunta: string; estado: string; criado_em: string }

/** Escolha do Jev entre os pedidos da semana (até 8, os mais recentes) e "nenhum". */
export function perguntasDoMesmoAssunto(novo: { tema: string; pergunta: string; o_que_conta: string[] }, candidatos: Candidato[]): { state: unknown; questions: Record<string, PerguntaJev> } {
  const lista = candidatos.slice(-8);
  const criteria: Record<string, string> = {};
  lista.forEach((c, i) => {
    criteria[`a${i}`] = `É o mesmo assunto do pedido ${i + 1} ("${c.tema}"): o cliente já foi ou vai ser perguntado sobre isso, e responder um responde o outro.`;
  });
  criteria.nenhum = 'Nenhum: o pedido novo pergunta outra coisa (outro tema, outro material, outro período), mesmo que pareça.';
  return {
    state: {
      pedido_novo: novo,
      pedidos_da_semana: lista.map((c, i) => ({ n: i + 1, tema: c.tema, pergunta: c.pergunta, quando: c.criado_em.slice(0, 10) })),
    },
    questions: {
      mesmo: {
        type: 'choice',
        instructions: 'Um agente quer perguntar ao cliente o que está em "pedido_novo". Em "pedidos_da_semana" estão os pedidos ao mesmo cliente nos últimos 7 dias. O pedido novo pergunta o mesmo que algum deles (ex.: dois pedidos pelo retorno dos contatos da mesma semana)? Resultado de outra semana, outra peça ou outro material é outro assunto.',
        criteria,
      },
    },
  };
}

export function lerMesmoAssunto<C extends Candidato>(r: ResultadoJev, candidatos: C[]): C | null {
  const lista = candidatos.slice(-8);
  const c = r.answers.mesmo?.choice;
  const conf = r.answers.mesmo?.confidence ?? 0;
  if (!c || c === 'nenhum' || conf < CORTE_DO_MESMO_ASSUNTO) return null;
  const i = Number(c.slice(1));
  return Number.isInteger(i) ? lista[i] ?? null : null;
}

/** Segunda a domingo da semana anterior à data (fuso de São Paulo). */
export function semanaAnterior(iso: string): { inicio: string; fim: string; rotulo: string } {
  const dia = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(iso));
  const d = new Date(`${dia}T12:00:00Z`);
  const desdeSegunda = (d.getUTCDay() + 6) % 7;
  const segunda = new Date(d.getTime() - (desdeSegunda + 7) * 86_400_000);
  const domingo = new Date(segunda.getTime() + 6 * 86_400_000);
  const f = (x: Date) => x.toISOString().slice(0, 10);
  const dm = (x: Date) => `${String(x.getUTCDate()).padStart(2, '0')}/${String(x.getUTCMonth() + 1).padStart(2, '0')}`;
  return { inicio: f(segunda), fim: f(domingo), rotulo: `${dm(segunda)} a ${dm(domingo)}` };
}

// ─── Resultado da semana ─────────────────────────────────────────

/** O assunto pergunta pelo resultado comercial (contatos, cotações, vendas, reservas, fechamentos)? */
export function perguntaEhResultado(): Record<string, PerguntaJev> {
  return {
    e_resultado: {
      type: 'noul',
      instructions: 'O assunto em "assunto" pergunta ao cliente pelo resultado comercial dele (quantos contatos, leads, cotações, pedidos, orçamentos, vendas, reservas ou fechamentos, valor vendido, motivo de não fechar)? Pedido de foto, vídeo, horário, logo ou informação do negócio NÃO conta.',
      criteria: { true: 'Pergunta pelo resultado comercial do cliente', false: 'Pergunta outra coisa' },
    },
  };
}

const numero = z.union([z.number(), z.string()]).nullable().optional().transform((v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).replace(/[^\d,.-]/g, '').replace(/\.(?=\d{3}\b)/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
});
const curto = z.string().trim().max(300).nullable().optional().transform((v) => (v ? v : null));

export const resultadoSchema = z.object({
  contatos: numero,
  cotacoes: numero,
  fechamentos: numero,
  valor: numero,
  motivo: curto,
  resumo: z.string().trim().min(5).max(400),
});
export type ResultadoDaSemana = z.infer<typeof resultadoSchema>;
export const CAMPOS_DO_RESULTADO = ['contatos', 'cotacoes', 'fechamentos', 'valor', 'motivo'] as const;

export const SISTEMA_DO_RESULTADO = [
  'Você lê a conversa de um grupo de WhatsApp entre uma agência de marketing e um cliente e anota o resultado comercial que o cliente contou.',
  'Responda SÓ com um JSON, sem texto antes ou depois:',
  '{"contatos": número ou null, "cotacoes": número ou null, "fechamentos": número ou null, "valor": número em reais ou null, "motivo": "texto curto" ou null, "resumo": "uma frase com o que o cliente contou"}',
  'Regras: só o que o cliente (ou o Almir) disse; número que ninguém disse fica null, nunca chute. "Nenhum", "zero", "não fechou nada" é 0.',
  '"cotacoes" vale para cotação, orçamento, pedido, simulação, avaliação, proposta ou visita, conforme o ramo. "fechamentos" vale para venda, reserva, contrato ou serviço fechado.',
  'O resumo é em português simples, sem travessão, ex.: "Nenhuma reserva fechada; os contatos pediram cotação para janeiro e fevereiro e dezembro segue sem reservas."',
].join('\n');

export function pedidoDoResultado(p: { cliente: string; tema: string; pergunta: string; semana: string; conversa: string[] }) {
  const usuario = [
    `Cliente: ${p.cliente}`,
    `Assunto: ${p.tema} (semana de ${p.semana})`,
    `O que a agência perguntou: ${p.pergunta}`,
    `Conversa (mais antigas primeiro):\n${p.conversa.join('\n')}`,
  ].join('\n\n');
  return { sistema: SISTEMA_DO_RESULTADO, usuario };
}

export function lerResultado(bruto: string | null | undefined): ResultadoDaSemana | null {
  const t = String(bruto ?? '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  const i = t.indexOf('{'), j = t.lastIndexOf('}');
  if (i < 0 || j <= i) return null;
  try {
    const r = resultadoSchema.safeParse(JSON.parse(t.slice(i, j + 1)));
    return r.success ? r.data : null;
  } catch {
    return null;
  }
}

const NOME_DO_CAMPO: Record<(typeof CAMPOS_DO_RESULTADO)[number], string> = {
  contatos: 'contatos recebidos', cotacoes: 'cotações, orçamentos ou pedidos', fechamentos: 'fechamentos (vendas, reservas, contratos)', valor: 'valor em reais fechado', motivo: 'motivo de não avançar',
};

/** Um Noul por campo preenchido: a conversa diz isso? (zero conta como dito quando o cliente disse "nenhum"). */
export function perguntasDoResultado(r: ResultadoDaSemana): Record<string, PerguntaJev> {
  const q: Record<string, PerguntaJev> = {};
  for (const c of CAMPOS_DO_RESULTADO) {
    if (r[c] === null) continue;
    q[`campo_${c}`] = {
      type: 'noul',
      instructions: { pergunta: 'Na conversa, o cliente (ou o Almir) disse isto? "Nenhum", "zero" ou "não fechou nada" vale 0. Não vale suposição.', campo: NOME_DO_CAMPO[c], valor: String(r[c]) },
      criteria: { true: 'Alguém disse isso na conversa', false: 'Ninguém disse, ou é suposição' },
    };
  }
  q.resumo = {
    type: 'noul',
    instructions: { pergunta: 'O resumo diz só o que o cliente contou na conversa, sem inventar?', resumo: r.resumo },
  };
  return q;
}

/** Tira o que o Jev não confirmou. null quando nem o resumo passou. */
export function conferirResultado(r: ResultadoDaSemana, res: ResultadoJev): ResultadoDaSemana | null {
  if ((probabilidadeNoul(res.answers.resumo) ?? 0) < CORTE_DO_CAMPO) return null;
  const out = { ...r };
  for (const c of CAMPOS_DO_RESULTADO) {
    if (out[c] === null) continue;
    if ((probabilidadeNoul(res.answers[`campo_${c}`]) ?? 0) < CORTE_DO_CAMPO) (out as Record<string, unknown>)[c] = null;
  }
  return out;
}

const reais = (v: number) => `R$ ${v.toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

/** Linha do cérebro do cliente: semana, números, motivo e fonte. */
export function textoDoResultado(r: ResultadoDaSemana, semana: string): string {
  const partes = [
    r.contatos !== null ? `contatos ${r.contatos}` : null,
    r.cotacoes !== null ? `cotações ${r.cotacoes}` : null,
    r.fechamentos !== null ? `fechamentos ${r.fechamentos}` : null,
    r.valor !== null ? `valor ${reais(r.valor)}` : null,
    r.motivo ? `motivo: ${r.motivo}` : null,
  ].filter(Boolean);
  return `Resultado da semana de ${semana}${partes.length ? ` (${partes.join('; ')})` : ''}: ${r.resumo}`.slice(0, 600);
}
