import type { BadgeEvaluation, BadgeFacts } from './types.js';
import { notReached, progress } from './types.js';

/** Volume numa única sessão. O progresso é o maior volume de sessão até agora. */
export function sessionVolume(facts: BadgeFacts, criterion: { volumeKg: number }): BadgeEvaluation {
  const target = criterion.volumeKg;
  const first = facts.countedSessions.find((session) => session.volumeKg >= target);
  if (!first) {
    const best = Math.max(0, ...facts.countedSessions.map((session) => session.volumeKg));
    return notReached(best, target, 'KG');
  }
  return {
    reached: true,
    progress: progress(target, target, 'KG'),
    origin: { type: 'SESSION', sessionId: first.sessionId },
    evidence: { volumeKg: first.volumeKg },
  };
}
