import { addDays, weekStartOf } from '../../../shared-kernel/time/index.js';
import type { LateSync, SessionFact } from './model.js';

/**
 * Sincronização tardia (ERS 5.2): sessão recebida depois da semana dela ainda conta se chegou até
 * `windowDays` dias depois do dia em que foi feita (reabre a semana e pode conceder badge). Depois
 * disso fica registrada no histórico, mas não mexe em dia, semana, sequência nem badge.
 */
export function lateSyncOf(
  session: Pick<SessionFact, 'localDate' | 'receivedLocalDate'>,
  windowDays: number,
): LateSync {
  if (weekStartOf(session.receivedLocalDate) <= weekStartOf(session.localDate)) return 'ON_TIME';
  return session.receivedLocalDate <= addDays(session.localDate, windowDays)
    ? 'LATE_ACCEPTED'
    : 'LATE_REJECTED';
}
