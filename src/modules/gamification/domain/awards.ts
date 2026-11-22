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

const sameOrigin = (a: BadgeAward['origin'], b: BadgeAward['origin']) =>
  a.type === 'SESSION' && b.type === 'SESSION'
    ? a.sessionId === b.sessionId
    : a.type === 'WEEK' && b.type === 'WEEK' && a.weekStart === b.weekStart;

/**
 * Badges já concedidos cuja origem mudou porque chegou um fato anterior (ex.: sessão sincronizada
 * depois). Os que não estão mais atingidos ficam como estão: nada é revogado.
 */
export function changedOrigins(
  evaluations: ReadonlyMap<string, BadgeEvaluation>,
  owned: readonly BadgeAward[],
): Pick<BadgeAward, 'badgeKey' | 'origin' | 'evidence'>[] {
  return owned.flatMap((award) => {
    const evaluation = evaluations.get(award.badgeKey);
    if (!evaluation?.reached || !evaluation.origin) return [];
    const unchanged =
      sameOrigin(award.origin, evaluation.origin) &&
      JSON.stringify(award.evidence) === JSON.stringify(evaluation.evidence);
    return unchanged
      ? []
      : [{ badgeKey: award.badgeKey, origin: evaluation.origin, evidence: evaluation.evidence }];
  });
}
