import type { BadgeCriterion, BadgeDefinition } from '../model.js';
import { completedWeeks } from './completed-weeks.js';
import { consecutiveWeeks } from './consecutive-weeks.js';
import { exerciseLoad } from './exercise-load.js';
import { sessionCount } from './session-count.js';
import { sessionVolume } from './session-volume.js';
import { totalVolume } from './total-volume.js';
import type { BadgeEvaluation, BadgeFacts } from './types.js';

export type { BadgeEvaluation, BadgeFacts, BadgeProgress, ProgressUnit } from './types.js';

/** O critério vem do catálogo (dado, não código); aqui só se escolhe a regra pelo tipo. */
export function evaluateCriterion(facts: BadgeFacts, criterion: BadgeCriterion): BadgeEvaluation {
  switch (criterion.type) {
    case 'SESSION_COUNT':
      return sessionCount(facts, criterion);
    case 'COMPLETED_WEEKS':
      return completedWeeks(facts, criterion);
    case 'CONSECUTIVE_WEEKS':
      return consecutiveWeeks(facts, criterion);
    case 'TOTAL_VOLUME':
      return totalVolume(facts, criterion);
    case 'SESSION_VOLUME':
      return sessionVolume(facts, criterion);
    case 'EXERCISE_LOAD':
      return exerciseLoad(facts, criterion);
  }
}

/** Avalia o catálogo inteiro, na ordem do catálogo. */
export function evaluateBadges(
  catalog: readonly BadgeDefinition[],
  facts: BadgeFacts,
): Map<string, BadgeEvaluation> {
  return new Map(catalog.map((badge) => [badge.key, evaluateCriterion(facts, badge.criterion)]));
}
