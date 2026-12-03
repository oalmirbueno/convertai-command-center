/**
 * A semana das métricas: segunda a domingo, no horário de Brasília. Puro, sem
 * banco nem rede; usado pelo MCP e pelo painel para a regra ser uma só.
 */

const formatoBrasilia = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
});

/** Data AAAA-MM-DD mais `dias`, sem depender do fuso da máquina. */
export function somarDias(iso: string, dias: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

/** A segunda-feira da semana de `agora`, no dia de Brasília. */
export function segundaCorrente(agora: Date): string {
  const hoje = formatoBrasilia.format(agora);
  const diaDaSemana = new Date(`${hoje}T12:00:00Z`).getUTCDay();
  return somarDias(hoje, -((diaDaSemana + 6) % 7));
}

/** As duas últimas semanas encerradas do calendário, escolhidas antes de olhar qualquer campo. */
export function semanasComparadas(agora: Date): { current: string; previous: string } {
  const corrente = segundaCorrente(agora);
  return { current: somarDias(corrente, -7), previous: somarDias(corrente, -14) };
}

/**
 * Quanto da semana a linha cobre:
 * - em_andamento: a semana ainda não acabou;
 * - capturada_antes_do_fim: a última gravação veio antes do fim, número parcial com certeza;
 * - sem_data: não dá para saber quando foi gravada;
 * - nao_confirmada: gravada depois do fim. É o melhor que a base permite afirmar:
 *   `captured_at` é um só por linha e muda quando qualquer métrica é gravada.
 */
export type Cobertura = 'em_andamento' | 'capturada_antes_do_fim' | 'sem_data' | 'nao_confirmada';

export function coberturaDaSemana(
  linha: { week_start?: unknown; captured_at?: unknown },
  agora: Date,
): Cobertura {
  const inicio = linha.week_start;
  if (typeof inicio !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(inicio)) return 'sem_data';
  if (inicio >= segundaCorrente(agora)) return 'em_andamento';
  const captura = Date.parse(String(linha.captured_at ?? ''));
  if (!Number.isFinite(captura)) return 'sem_data';
  return formatoBrasilia.format(captura) < somarDias(inicio, 7) ? 'capturada_antes_do_fim' : 'nao_confirmada';
}

/** Retrato que não pode ser lido como a semana inteira. */
export const ehParcial = (cobertura: Cobertura): boolean => cobertura !== 'nao_confirmada';

/** A linha que serve de base para comparar: a segunda pedida, até domingo, sem retrato parcial. */
export function linhaComparavel<T extends { week_start?: unknown; week_end?: unknown; captured_at?: unknown }>(
  linhas: readonly T[],
  segunda: string,
  agora: Date,
): T | null {
  return linhas.find((l) =>
    l.week_start === segunda
    && l.week_end === somarDias(segunda, 6)
    && !ehParcial(coberturaDaSemana(l, agora))) ?? null;
}

export const LIMITE_DA_COBERTURA =
  'captured_at é um só por linha e muda quando qualquer métrica é gravada, inclusive por resposta atrasada. '
  + 'Semana gravada antes do fim é parcial e fica fora da comparação. Gravada depois do fim (nao_confirmada), '
  + 'entra na comparação, mas a base não prova que cada métrica cobre os sete dias.';
