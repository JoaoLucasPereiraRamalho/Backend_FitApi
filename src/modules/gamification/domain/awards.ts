import type { BadgeEvaluation } from './badge-rules/index.js';
import type { BadgeAward } from './model.js';

/**
 * Badges a conceder agora: atingidos e que o aluno ainda não tem. Nunca devolve remoção, então um
 * badge concedido continua mesmo se os dados mudarem depois (RN09).
 */
export function newAwards(
  evaluations: ReadonlyMap<string, BadgeEvaluation>,
  owned: ReadonlySet<string>,
  unlockedAt: Date,
): BadgeAward[] {
  return [...evaluations].flatMap(([badgeKey, evaluation]) =>
    evaluation.reached && evaluation.origin && !owned.has(badgeKey)
      ? [{ badgeKey, unlockedAt, origin: evaluation.origin, evidence: evaluation.evidence }]
      : [],
  );
}
