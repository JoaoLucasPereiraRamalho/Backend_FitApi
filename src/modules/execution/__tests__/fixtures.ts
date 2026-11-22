import type { LocalDate } from '../../../shared-kernel/types/index.js';
import { ExecutedSession, type SessionPlan } from '../domain/executed-session.js';
import type { ExecutedSet } from '../domain/executed-set.js';

export const T0 = new Date('2026-11-22T20:00:00Z');
export const at = (minutes: number) => new Date(T0.getTime() + minutes * 60_000);

export const BENCH = '00000000-0000-7000-9000-000000000001';
export const DB_BENCH = '00000000-0000-7000-9000-000000000002';
export const ROW = '00000000-0000-7000-9000-000000000003';

export const plan: SessionPlan = {
  prescribedSessionId: 'ps-1',
  items: [
    { prescribedItemId: 'pi-1', exerciseId: BENCH, sets: 3, alternativeIds: [DB_BENCH] },
    { prescribedItemId: 'pi-2', exerciseId: ROW, sets: 2, alternativeIds: [] },
  ],
};

export function started(now = T0): ExecutedSession {
  return ExecutedSession.start({
    id: 'es-1',
    studentId: 'st-1',
    plan,
    startedAt: T0,
    timezone: 'America/Sao_Paulo',
    localDate: '2026-11-22' as LocalDate,
    now,
  });
}

let counter = 0;
export function set(overrides: Partial<ExecutedSet> = {}): ExecutedSet {
  counter += 1;
  return {
    id: `set-${counter}`,
    prescribedItemId: 'pi-1',
    exerciseId: BENCH,
    setNumber: 1,
    loadKg: 80,
    reps: 10,
    actualRestSeconds: 90,
    isExtra: false,
    completedAt: at(5),
    ...overrides,
  };
}

export const ctx = (minutes: number, editWindowHours = 24) => ({
  now: at(minutes),
  editWindowHours,
});
