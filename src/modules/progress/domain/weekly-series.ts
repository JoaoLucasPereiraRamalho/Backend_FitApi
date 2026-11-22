import type { DatedValue } from './performed-set.js';

export type Aggregate = 'SUM' | 'MAX';

export interface WeeklyPoint {
  weekStart: string;
  label: string;
  /** null quando não há dado na semana (carga); volume sem treino é 0. */
  value: number | null;
}

/**
 * Agrupa valores diários nas semanas pedidas (segunda-feira em AAAA-MM-DD, em ordem). `weekOf`
 * diz a semana de um dia local; quem chama usa a semana do fuso do aluno.
 */
export function weeklySeries(
  daily: readonly DatedValue[],
  weeks: readonly string[],
  weekOf: (localDate: string) => string,
  aggregate: Aggregate,
): WeeklyPoint[] {
  const byWeek = new Map<string, number[]>();
  for (const day of daily) {
    const week = weekOf(day.localDate);
    byWeek.set(week, [...(byWeek.get(week) ?? []), day.value]);
  }
  return weeks.map((weekStart, index) => {
    const values = byWeek.get(weekStart) ?? [];
    const value =
      values.length === 0
        ? aggregate === 'SUM'
          ? 0
          : null
        : aggregate === 'SUM'
          ? Math.round(values.reduce((a, b) => a + b, 0) * 100) / 100
          : Math.max(...values);
    return { weekStart, label: `Sem ${index + 1}`, value };
  });
}

/**
 * Variação do período contra o anterior de mesmo tamanho: soma (volume) ou máximo (carga). Sem
 * dado no anterior (ou anterior zero), null, para não inventar percentual.
 */
export function variationPercent(
  current: readonly (number | null)[],
  previous: readonly (number | null)[],
  aggregate: Aggregate,
): number | null {
  const reduce = (values: readonly (number | null)[]) => {
    const present = values.filter((v): v is number => v !== null);
    if (present.length === 0) return null;
    return aggregate === 'SUM' ? present.reduce((a, b) => a + b, 0) : Math.max(...present);
  };
  const now = reduce(current);
  const before = reduce(previous);
  if (now === null || before === null || before === 0) return null;
  return Math.round(((now - before) / before) * 1000) / 10;
}
