import type { ExecutedSession } from '../domain/executed-session.js';
import {
  SESSION_CORRECTED,
  SESSION_FINISHED,
  type SessionCorrectedPayload,
  type SessionFinishedPayload,
} from '../domain/events.js';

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

export function sessionCorrectedEvent(session: ExecutedSession): {
  type: typeof SESSION_CORRECTED;
  payload: SessionCorrectedPayload;
} {
  const s = session.snapshot;
  return {
    type: SESSION_CORRECTED,
    payload: {
      sessionId: s.id,
      studentId: s.studentId,
      localDate: s.localDate,
      deleted: s.deletedAt !== null,
    },
  };
}
