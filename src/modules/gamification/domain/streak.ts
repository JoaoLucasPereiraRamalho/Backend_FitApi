import { addDays, weekStartOf } from '../../../shared-kernel/time/index.js';
import type { LocalDate } from '../../../shared-kernel/types/index.js';
import type { Streak } from './model.js';

/**
 * Sequência de semanas concluídas consecutivas (RN08), olhando a partir de hoje:
 * - a semana atual concluída já conta; incompleta não conta nem quebra (ainda pode ser concluída);
 * - a primeira semana passada (fechada) incompleta encerra a sequência atual;
 * - `best` é a maior sequência do histórico, inclusive a atual.
 */
export function computeStreak(
  weeks: readonly { weekStart: LocalDate; completed: boolean }[],
  today: LocalDate,
): Streak {
  const currentWeek = weekStartOf(today);
  const completed = new Set(
    weeks
      .filter((week) => week.completed && week.weekStart <= currentWeek)
      .map((week) => weekStartOf(week.weekStart)),
  );

  let current = completed.has(currentWeek) ? 1 : 0;
  for (let week = addDays(currentWeek, -7); completed.has(week); week = addDays(week, -7)) {
    current += 1;
  }

  let best = 0;
  let run = 0;
  let previous: LocalDate | null = null;
  for (const week of [...completed].sort()) {
    run = previous !== null && addDays(previous, 7) === week ? run + 1 : 1;
    best = Math.max(best, run);
    previous = week;
  }

  return { current, best: Math.max(best, current), completedWeeks: completed.size };
}
