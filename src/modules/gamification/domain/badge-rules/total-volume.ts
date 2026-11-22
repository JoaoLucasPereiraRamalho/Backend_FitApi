import type { BadgeEvaluation, BadgeFacts } from './types.js';
import { notReached, progress } from './types.js';

const round = (kg: number) => Math.round(kg * 100) / 100;

/** Volume acumulado (carga × repetições) nas sessões que contam. A conquista vem da sessão que cruzou. */
export function totalVolume(facts: BadgeFacts, criterion: { volumeKg: number }): BadgeEvaluation {
  const target = criterion.volumeKg;
  let total = 0;
  for (const session of facts.countedSessions) {
    total = round(total + session.volumeKg);
    if (total >= target) {
      return {
        reached: true,
        progress: progress(target, target, 'KG'),
        origin: { type: 'SESSION', sessionId: session.sessionId },
        evidence: { volumeKg: total },
      };
    }
  }
  return notReached(total, target, 'KG');
}
