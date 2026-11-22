import type { BadgeEvaluation, BadgeFacts } from './types.js';
import { completedWeeksOf, notReached, progress } from './types.js';

/** N semanas concluídas no total, sem exigir sequência. A conquista vem da N-ésima semana. */
export function completedWeeks(facts: BadgeFacts, criterion: { weeks: number }): BadgeEvaluation {
  const target = criterion.weeks;
  const weeks = completedWeeksOf(facts);
  const nth = weeks[target - 1];
  if (!nth) return notReached(weeks.length, target, 'WEEKS');
  return {
    reached: true,
    progress: progress(target, target, 'WEEKS'),
    origin: { type: 'WEEK', weekStart: nth.weekStart },
    evidence: { weeks: target },
  };
}
