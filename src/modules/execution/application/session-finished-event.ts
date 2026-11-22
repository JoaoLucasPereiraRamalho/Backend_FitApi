import type { ExecutedSession } from '../domain/executed-session.js';
import { SESSION_FINISHED, type SessionFinishedPayload } from '../domain/events.js';

/** O evento carrega só ids e fatos (ESTRUTURA.md, "Eventos entre módulos"). */
export function sessionFinishedEvent(session: ExecutedSession): {
  type: typeof SESSION_FINISHED;
  payload: SessionFinishedPayload;
} {
  const s = session.snapshot;
  if (!s.finishedAt || !s.closedBy) throw new Error('A sessão ainda não foi finalizada.');
  return {
    type: SESSION_FINISHED,
    payload: {
      sessionId: s.id,
      studentId: s.studentId,
      prescribedSessionId: s.prescribedSessionId,
      localDate: s.localDate,
      finishedAt: s.finishedAt.toISOString(),
      closedBy: s.closedBy,
    },
  };
}
