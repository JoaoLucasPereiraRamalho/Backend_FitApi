import type { ExecutedSession } from '../domain/executed-session.js';
import { localDateOf, weekStartOf } from '../../../shared-kernel/time/index.js';
import {
  SESSION_CORRECTED,
  SESSION_FINISHED,
  SESSION_LATE_SYNCED,
  type SessionCorrectedPayload,
  type SessionFinishedPayload,
  type SessionLateSyncedPayload,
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

/** Evento de sincronização tardia, quando a finalização chegou depois da semana da sessão. */
export function sessionLateSyncedEvent(
  session: ExecutedSession,
): { type: typeof SESSION_LATE_SYNCED; payload: SessionLateSyncedPayload } | null {
  const s = session.snapshot;
  if (!s.finishReceivedAt) return null;
  const receivedLocalDate = localDateOf(s.finishReceivedAt, s.timezone);
  if (weekStartOf(receivedLocalDate) <= weekStartOf(s.localDate)) return null;
  return {
    type: SESSION_LATE_SYNCED,
    payload: { sessionId: s.id, studentId: s.studentId, localDate: s.localDate, receivedLocalDate },
  };
}
