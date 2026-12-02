/** ISO 8601 com data, hora e fuso explícito (Z ou +hh:mm / -hh:mm). Sem fuso, não vale. */
const DATA_HORA_COM_FUSO = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,6})?)?(Z|[+-]\d{2}:\d{2})$/;

export const LIMITE_DO_TITULO = 200;
export const LIMITE_DA_LEGENDA_DO_RASCUNHO = 2200;

/** O instante (ms) de uma data e hora com fuso explícito; null se o texto não vale. */
export function instanteComFuso(valor: string): number | null {
  const texto = String(valor ?? '').trim();
  const m = texto.match(DATA_HORA_COM_FUSO);
  if (!m) return null;
  const [, , mes, dia, hora, minuto, segundo, fuso] = m;
  if (Number(mes) < 1 || Number(mes) > 12 || Number(dia) < 1 || Number(dia) > 31) return null;
  if (Number(hora) > 23 || Number(minuto) > 59 || (segundo !== undefined && Number(segundo) > 59)) return null;
  if (fuso !== 'Z') {
    const [fh, fm] = fuso.slice(1).split(':').map(Number);
    if (fh > 14 || fm > 59) return null;
  }
  const t = Date.parse(texto);
  if (Number.isNaN(t)) return null;
  // 31 de fevereiro e afins: o Date.parse de alguns motores "rola" o dia. Confere o dia no próprio fuso.
  const local = new Date(t + deslocamentoEmMs(fuso));
  if (local.getUTCDate() !== Number(dia) || local.getUTCMonth() + 1 !== Number(mes)) return null;
  return t;
}

function deslocamentoEmMs(fuso: string): number {
  if (fuso === 'Z') return 0;
  const sinal = fuso[0] === '-' ? -1 : 1;
  const [h, m] = fuso.slice(1).split(':').map(Number);
  return sinal * (h * 60 + m) * 60_000;
}
