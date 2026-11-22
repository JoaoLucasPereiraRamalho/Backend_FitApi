import type { BadgeEvaluation, BadgeFacts } from './types.js';
import { notReached, progress } from './types.js';

/**
 * Força (RN10): uma série com carga mínima no exercício base ligado ao badge pelo badgeKey.
 * Exercício sem badgeKey (inclusive o personalizado do treinador) nunca chega aqui: a execução só
 * entrega séries de exercícios base. A conquista vem da primeira série, na ordem em que foi feita.
 */
export function exerciseLoad(
  facts: BadgeFacts,
  criterion: { exerciseBadgeKey: string; loadKg: number },
): BadgeEvaluation {
  const target = criterion.loadKg;
  const sets = facts.countedSessions
    .flatMap((session) =>
      session.strengthSets
        .filter((set) => set.exerciseBadgeKey === criterion.exerciseBadgeKey && set.reps >= 1)
        .map((set) => ({ ...set, sessionId: session.sessionId })),
    )
    .sort(
      (a, b) => a.completedAt.getTime() - b.completedAt.getTime() || a.setId.localeCompare(b.setId),
    );
  const first = sets.find((set) => set.loadKg >= target);
  if (!first) return notReached(Math.max(0, ...sets.map((set) => set.loadKg)), target, 'KG');
  return {
    reached: true,
    progress: progress(target, target, 'KG'),
    origin: { type: 'SESSION', sessionId: first.sessionId },
    evidence: { setId: first.setId, loadKg: first.loadKg, reps: first.reps },
  };
}
