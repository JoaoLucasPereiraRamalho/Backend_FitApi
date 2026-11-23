import { addDays } from '../../../shared-kernel/time/index.js';
import type { LocalDate } from '../../../shared-kernel/types/index.js';
import type { BadgeEvaluation, BadgeProgress } from './badge-rules/index.js';
import type { BadgeDefinition } from './model.js';

/** Percentual inteiro do progresso, de 0 a 100. */
export const percentOf = (progress: Pick<BadgeProgress, 'current' | 'target'>) =>
  progress.target <= 0
    ? 100
    : Math.min(100, Math.floor((progress.current * 100) / progress.target));

export type BadgeState = 'LOCKED' | 'IN_PROGRESS' | 'UNLOCKED';

/** Conquistado nunca volta (RN09); sem conquista, há progresso quando algo já conta. */
export function badgeState(owned: boolean, evaluation: BadgeEvaluation | undefined): BadgeState {
  if (owned) return 'UNLOCKED';
  return (evaluation?.progress.current ?? 0) > 0 ? 'IN_PROGRESS' : 'LOCKED';
}

/** Próximo marco de sequência ainda não conquistado, do menor para o maior. */
export function nextStreakGoal(
  catalog: readonly BadgeDefinition[],
  owned: ReadonlySet<string>,
  currentStreak: number,
): { badgeKey: string; name: string; targetWeeks: number; progressPercent: number } | null {
  const goal = catalog
    .flatMap((badge) =>
      badge.criterion.type === 'CONSECUTIVE_WEEKS' && !owned.has(badge.key)
        ? [{ badge, weeks: badge.criterion.weeks }]
        : [],
    )
    .sort((a, b) => a.weeks - b.weeks)[0];
  if (!goal) return null;
  return {
    badgeKey: goal.badge.key,
    name: goal.badge.name,
    targetWeeks: goal.weeks,
    progressPercent: percentOf({ current: currentStreak, target: goal.weeks }),
  };
}

export type TrackState = 'COMPLETED' | 'CURRENT' | 'FUTURE';

/** Mais semanas futuras do que isto não cabem na trilha (o resto vem pelas semanas paginadas). */
const MAX_FUTURE_WEEKS = 12;

/**
 * Trilha da tela: as semanas da sequência atual, a semana corrente e as futuras até a próxima
 * meta. `weekNumber` é a posição na sequência.
 */
export function buildTrack(input: {
  currentWeek: LocalDate;
  currentWeekCompleted: boolean;
  currentStreak: number;
  targetWeeks: number | null;
}): { weekNumber: number; weekStart: LocalDate; state: TrackState }[] {
  const previous = input.currentStreak - (input.currentWeekCompleted ? 1 : 0);
  const track: { weekNumber: number; weekStart: LocalDate; state: TrackState }[] = [];
  for (let i = 0; i < previous; i += 1) {
    track.push({
      weekNumber: i + 1,
      weekStart: addDays(input.currentWeek, -7 * (previous - i)),
      state: 'COMPLETED',
    });
  }
  const currentNumber = previous + 1;
  track.push({
    weekNumber: currentNumber,
    weekStart: input.currentWeek,
    state: input.currentWeekCompleted ? 'COMPLETED' : 'CURRENT',
  });
  const lastNumber = Math.min(
    Math.max(input.targetWeeks ?? currentNumber + 1, currentNumber + 1),
    currentNumber + MAX_FUTURE_WEEKS,
  );
  for (let number = currentNumber + 1; number <= lastNumber; number += 1) {
    track.push({
      weekNumber: number,
      weekStart: addDays(input.currentWeek, 7 * (number - currentNumber)),
      state: 'FUTURE',
    });
  }
  return track;
}
