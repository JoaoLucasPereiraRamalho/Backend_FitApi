import { addDays } from '../../../../shared-kernel/time/index.js';
import type { LocalDate } from '../../../../shared-kernel/types/index.js';
import type { BadgeEvaluation, BadgeFacts } from './types.js';
import { completedWeeksOf, notReached, progress } from './types.js';

/**
 * Marco de sequência: N semanas concluídas seguidas em algum momento do histórico. Uma vez
 * atingido, quebrar a sequência depois não desfaz (RN09). O progresso é a sequência atual.
 */
export function consecutiveWeeks(facts: BadgeFacts, criterion: { weeks: number }): BadgeEvaluation {
  const target = criterion.weeks;
  let run = 0;
  let previous: LocalDate | null = null;
  for (const week of completedWeeksOf(facts)) {
    run = previous !== null && addDays(previous, 7) === week.weekStart ? run + 1 : 1;
    previous = week.weekStart;
    if (run === target) {
      return {
        reached: true,
        progress: progress(target, target, 'WEEKS'),
        origin: { type: 'WEEK', weekStart: week.weekStart },
        evidence: { weeks: target },
      };
    }
  }
  return notReached(facts.currentStreak, target, 'WEEKS');
}
