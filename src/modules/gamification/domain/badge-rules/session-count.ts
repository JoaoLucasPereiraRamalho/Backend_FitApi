import type { BadgeEvaluation, BadgeFacts } from './types.js';
import { notReached, progress } from './types.js';

/** N sessões que contam (primeiros passos e constância). A conquista vem da N-ésima sessão. */
export function sessionCount(facts: BadgeFacts, criterion: { sessions: number }): BadgeEvaluation {
  const target = criterion.sessions;
  const nth = facts.countedSessions[target - 1];
  if (!nth) return notReached(facts.countedSessions.length, target, 'SESSIONS');
  return {
    reached: true,
    progress: progress(target, target, 'SESSIONS'),
    origin: { type: 'SESSION', sessionId: nth.sessionId },
    evidence: { sessions: target },
  };
}
