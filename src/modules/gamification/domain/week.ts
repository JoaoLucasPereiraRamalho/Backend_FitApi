import { addDays, weekStartOf } from '../../../shared-kernel/time/index.js';
import type { LocalDate } from '../../../shared-kernel/types/index.js';
import type { WeekProgress } from './model.js';

/**
 * Semana de segunda a domingo (RN07). As datas já são locais (o dia da sessão foi calculado no fuso
 * do aluno quando ela começou), então aqui só há calendário: nem fuso, nem relógio.
 */
export function weekRange(localDate: LocalDate): { weekStart: LocalDate; weekEnd: LocalDate } {
  const weekStart = weekStartOf(localDate);
  return { weekStart, weekEnd: addDays(weekStart, 6) };
}

/** Semana concluída: ao menos `goalDays` dias distintos válidos (meta da configuração, padrão 5). */
export function weekCompleted(validDays: readonly LocalDate[], goalDays: number): boolean {
  return new Set(validDays).size >= goalDays;
}

/** Dia válido e o primeiro instante em que uma sessão daquele dia passou a contar. */
export interface ValidDay {
  localDate: LocalDate;
  countedAt: Date;
}

/**
 * Agrupa os dias válidos por semana. A semana vira concluída no instante em que o aluno atinge a
 * meta (ERS 5.2): `completedAt` é o fim da sessão que fez o dia da meta valer, então depende só dos
 * fatos. `goalOf` dá a meta de cada semana (a gravada quando ela começou, ou a vigente).
 */
export function weeksOf(
  days: readonly ValidDay[],
  goalOf: (weekStart: LocalDate) => number,
): WeekProgress[] {
  const byWeek = new Map<LocalDate, ValidDay[]>();
  for (const day of days) {
    const { weekStart } = weekRange(day.localDate);
    byWeek.set(weekStart, [...(byWeek.get(weekStart) ?? []), day]);
  }
  return [...byWeek.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([weekStart, weekDays]) => {
      const earliestByDay = new Map<LocalDate, Date>();
      for (const day of weekDays) {
        const known = earliestByDay.get(day.localDate);
        if (!known || day.countedAt < known) earliestByDay.set(day.localDate, day.countedAt);
      }
      const trainedDays = [...earliestByDay.keys()].sort();
      const goalDays = goalOf(weekStart);
      const completed = weekCompleted(trainedDays, goalDays);
      const reachedAt = [...earliestByDay.values()].sort((a, b) => a.getTime() - b.getTime());
      return {
        weekStart,
        weekEnd: addDays(weekStart, 6),
        trainedDays,
        goalDays,
        completed,
        completedAt: completed ? (reachedAt[goalDays - 1] ?? null) : null,
      };
    });
}
