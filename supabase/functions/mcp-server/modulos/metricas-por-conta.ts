/**
 * Números semanais do Instagram separados por conta. Puro: não lê banco nem rede.
 *
 * A semana vai de segunda a domingo no fuso de Brasília. A semana corrente é
 * parcial e nunca entra na comparação. A variação usa só as duas últimas semanas
 * encerradas do calendário: se faltar uma delas, ou o campo, ou se o retrato foi
 * gravado antes do fim da semana, o resultado é null.
 */

import {
  coberturaDaSemana, ehParcial, linhaComparavel, segundaCorrente, semanasComparadas, somarDias,
} from '../../_shared/semana-brasilia.ts';

export type LinhaSemanal = Record<string, unknown>;

export const CAMPOS_COMPARADOS = ['followers', 'reach', 'total_interactions'] as const;
export type Variacao = Record<(typeof CAMPOS_COMPARADOS)[number], number | null>;

const CAMPOS_NUMERICOS = [
  'followers', 'media_count', 'reach', 'profile_views', 'accounts_engaged', 'total_interactions',
] as const;

/** Número de verdade, ou null. Zero continua zero. */
export function numeroOuNulo(valor: unknown): number | null {
  if (valor === null || valor === undefined || valor === '') return null;
  const n = Number(valor);
  return Number.isFinite(n) ? n : null;
}

function variacaoPct(atual: unknown, anterior: unknown): number | null {
  const a = numeroOuNulo(atual);
  const b = numeroOuNulo(anterior);
  if (a === null || b === null || b === 0) return null;
  return Number((((a - b) / b) * 100).toFixed(1));
}

export const semVariacao = (): Variacao => ({ followers: null, reach: null, total_interactions: null });

/**
 * Separa as linhas por vínculo (cliente + plataforma + conta). `linhas` pode vir
 * em qualquer ordem; a saída vai da semana mais recente para a mais antiga.
 */
export function metricasPorConta(linhas: LinhaSemanal[], agora: Date, semanas: number) {
  const corrente = segundaCorrente(agora);
  const comparadas = semanasComparadas(agora);
  // `semanas` conta a corrente: 1 é só a semana de agora.
  const primeira = somarDias(corrente, -7 * (semanas - 1));

  const contas = new Map<string, LinhaSemanal[]>();
  const vistas = new Set<string>();
  const ordenadas = linhas
    .filter((l) => String(l.week_start) <= corrente)
    .map((l) => {
      const coverage = coberturaDaSemana(l, agora);
      const limpa: LinhaSemanal = { ...l, coverage, partial: ehParcial(coverage) };
      for (const campo of CAMPOS_NUMERICOS) limpa[campo] = l[campo] ?? null;
      return limpa;
    })
    .sort((a, b) =>
      String(b.week_start).localeCompare(String(a.week_start))
      || String(a.external_account_id).localeCompare(String(b.external_account_id)));

  const unicas: LinhaSemanal[] = [];
  for (const l of ordenadas) {
    const chave = [l.client_id, l.platform, l.external_account_id].join('|');
    // Uma inserção entre duas páginas pode repetir a linha; ela conta uma vez.
    const linha = `${chave}|${l.week_start}`;
    if (vistas.has(linha)) continue;
    vistas.add(linha);
    unicas.push(l);
    const lista = contas.get(chave);
    if (lista) lista.push(l);
    else contas.set(chave, [l]);
  }

  const naJanela = (l: LinhaSemanal) => String(l.week_start) >= primeira;
  const by_account = [...contas.values()].map((lista) => {
    const atual = linhaComparavel(lista, comparadas.current, agora);
    const base = linhaComparavel(lista, comparadas.previous, agora);
    const weeks = lista.filter(naJanela);
    const change_pct = semVariacao();
    for (const campo of CAMPOS_COMPARADOS) change_pct[campo] = variacaoPct(atual?.[campo], base?.[campo]);
    return {
      client_id: lista[0].client_id ?? null,
      platform: lista[0].platform ?? null,
      external_account_id: lista[0].external_account_id ?? null,
      weeks,
      latest: weeks[0] ?? null,
      // Há número parcial nesta série: semana corrente ou gravada antes do fim.
      partial: weeks.some((l) => l.partial === true),
      change_pct,
    };
  });

  return {
    weeks: unicas.filter(naJanela),
    by_account,
    current_week_start: corrente,
    compared_weeks: comparadas,
  };
}
