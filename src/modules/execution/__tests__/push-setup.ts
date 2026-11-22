import { FixedClock } from '../../../platform/clock-and-ids/index.js';
import type { DomainEvent, OutboxWriter } from '../../../platform/outbox/index.js';
import type { TransactionContext, UnitOfWork } from '../../../platform/database/index.js';
import type { IdentityQueries } from '../../identity/index.js';
import type { ExerciseQueries } from '../../library/index.js';
import type { PrescribedSessionInfo, PrescribedSessionQuery } from '../../prescription/index.js';
import { DeleteSessionUseCase } from '../application/delete-session.use-case.js';
import { DeleteSetUseCase } from '../application/delete-set.use-case.js';
import { FinishSessionUseCase } from '../application/finish-session.use-case.js';
import { LogSetUseCase } from '../application/log-set.use-case.js';
import type { MutationHandler } from '../application/mutation.js';
import { NoteExerciseUseCase } from '../application/note-exercise.use-case.js';
import {
  NOT_EVALUATED,
  type SessionFinishedHook,
} from '../application/ports/session-finished.hook.js';
import { PushMutationsUseCase, type PushInput } from '../application/push-mutations.use-case.js';
import { SessionAccess } from '../application/session-access.js';
import { SessionPlans } from '../application/session-plans.js';
import { SkipExerciseUseCase } from '../application/skip-exercise.use-case.js';
import { StartSessionUseCase } from '../application/start-session.use-case.js';
import { SwapExerciseUseCase } from '../application/swap-exercise.use-case.js';
import { InMemoryExecutedSessions, InMemorySyncedMutations } from './in-memory-execution.js';

const uuid = (prefix: string, n: number) =>
  `00000000-0000-7000-${prefix}-${String(n).padStart(12, '0')}`;

export const STUDENT = uuid('8000', 3);
export const OTHER_STUDENT = uuid('8000', 4);
export const TRAINER = uuid('8000', 1);
export const DEVICE = uuid('a100', 1);
export const PRESCRIBED = uuid('9e00', 1);
export const PRESCRIBED_B = uuid('9e00', 2);
export const ITEM_C = uuid('9e10', 3);
export const ITEM_A = uuid('9e10', 1);
export const ITEM_B = uuid('9e10', 2);
export const BENCH = uuid('9000', 1);
export const DB_BENCH = uuid('9000', 2);
export const ROW = uuid('9000', 3);
export const NOW = new Date('2026-11-22T21:30:00Z');

/** Ficha ativa de um aluno com 2 exercícios (3 + 2 séries); o supino tem alternativa aprovada. */
export const prescribedSession: PrescribedSessionInfo = {
  prescribedSessionId: PRESCRIBED,
  name: 'Treino A',
  subtitle: null,
  order: 1,
  estimatedMinutes: 12,
  mesocycleId: uuid('9e60', 1),
  mesocycleName: 'Hipertrofia',
  mesocycleStatus: 'ACTIVE',
  ownerId: TRAINER,
  studentId: STUDENT,
  items: [
    {
      prescribedItemId: ITEM_A,
      order: 1,
      exerciseId: BENCH,
      sets: 3,
      repsMin: 8,
      repsMax: 12,
      restSeconds: 90,
      cadence: null,
      note: null,
      group: null,
    },
    {
      prescribedItemId: ITEM_B,
      order: 2,
      exerciseId: ROW,
      sets: 2,
      repsMin: 10,
      repsMax: 10,
      restSeconds: 60,
      cadence: null,
      note: null,
      group: null,
    },
  ],
};

export const prescribedSessionB: PrescribedSessionInfo = {
  ...prescribedSession,
  prescribedSessionId: PRESCRIBED_B,
  name: 'Treino B',
  order: 2,
  items: [{ ...prescribedSession.items[1]!, prescribedItemId: ITEM_C, order: 1 }],
};

/** Fuso e nome do aluno nos testes (o de Tóquio vira o dia antes de São Paulo). */
export const students = new Map([
  [STUDENT, { id: STUDENT, name: 'Ana Souza', timezone: 'America/Sao_Paulo' }],
  [OTHER_STUDENT, { id: OTHER_STUDENT, name: 'Kenji', timezone: 'Asia/Tokyo' }],
]);

/** O savepoint do gancho da gamificação roda SQL cru; aqui ele não tem efeito. */
export const fakeTx = {
  $executeRawUnsafe: () => Promise.resolve(0),
} as unknown as TransactionContext;

export function pushWorld(
  hook: SessionFinishedHook = { onSessionFinished: () => Promise.resolve(NOT_EVALUATED) },
) {
  const sessions = new InMemoryExecutedSessions();
  const keys = new InMemorySyncedMutations();
  const clock = new FixedClock(NOW);
  const events: DomainEvent[] = [];
  const outbox = {
    append: (_tx: unknown, event: DomainEvent) => {
      events.push(event);
      return Promise.resolve(`evento-${events.length}`);
    },
  } as unknown as OutboxWriter;
  // Como a transação real: se o trabalho falha, nada do que ele gravou fica.
  const uow = {
    run: async <T>(work: (tx: TransactionContext) => Promise<T>) => {
      const saved = { keys: new Map(keys.keys), rows: structuredClone(sessions.rows) };
      try {
        return await work(fakeTx);
      } catch (error) {
        keys.keys = saved.keys;
        sessions.rows = saved.rows;
        throw error;
      }
    },
  } as unknown as UnitOfWork;
  const sessionsOf = (studentId: string) =>
    [prescribedSession, prescribedSessionB].map((session) => ({
      ...structuredClone(session),
      studentId,
    }));
  const prescriptions = {
    forStudent: (studentId: string, id: string) =>
      Promise.resolve(
        students.has(studentId)
          ? (sessionsOf(studentId).find((s) => s.prescribedSessionId === id) ?? null)
          : null,
      ),
    activeForStudent: (studentId: string) =>
      Promise.resolve(
        students.has(studentId)
          ? {
              mesocycleId: prescribedSession.mesocycleId,
              mesocycleName: prescribedSession.mesocycleName,
              sessions: sessionsOf(studentId),
            }
          : null,
      ),
    sessionNames: (ids: string[]) =>
      Promise.resolve(
        new Map(
          [prescribedSession, prescribedSessionB]
            .filter((s) => ids.includes(s.prescribedSessionId))
            .map((s) => [s.prescribedSessionId, s.name]),
        ),
      ),
  } as unknown as PrescribedSessionQuery;
  const exercises = {
    cards: (ids: string[]) =>
      Promise.resolve(
        new Map(
          ids.map((id) => [
            id,
            {
              id,
              name: id === BENCH ? 'Supino reto' : id === ROW ? 'Remada' : 'Supino halteres',
              thumbnailUrl: null,
            },
          ]),
        ),
      ),
    alternativeIds: (ids: string[]) =>
      Promise.resolve(new Map(ids.map((id) => [id, id === BENCH ? [DB_BENCH] : []]))),
  } as unknown as ExerciseQueries;
  const identity = {
    getStudentCards: (ids: string[]) =>
      Promise.resolve(
        new Map(ids.flatMap((id) => (students.has(id) ? [[id, students.get(id)!]] : []))),
      ),
    getExecutionSettings: () =>
      Promise.resolve({ sessionEditWindowHours: 24, sessionAutoCloseInactivityHours: 4 }),
  } as unknown as IdentityQueries;
  const plans = new SessionPlans(prescriptions, exercises);
  const access = new SessionAccess(sessions, plans);
  const deps = {
    sessions,
    plans,
    access,
    clock,
    uow,
    prescriptions,
    exercises,
    identity,
    outbox,
    events,
  };
  const handlers: MutationHandler[] = [
    new StartSessionUseCase(sessions, plans),
    new LogSetUseCase(sessions, access, outbox),
    new DeleteSetUseCase(sessions, access, outbox),
    new NoteExerciseUseCase(sessions, access),
    new SkipExerciseUseCase(sessions, access),
    new SwapExerciseUseCase(sessions, access),
    new FinishSessionUseCase(sessions, access, hook, outbox),
    new DeleteSessionUseCase(sessions, outbox),
  ];
  const push = new PushMutationsUseCase(uow, keys, handlers, identity, clock);
  return { ...deps, keys, push };
}

let counter = 0;
const nextId = (prefix: string) => uuid(prefix, ++counter);

type Mutation = PushInput['mutations'][number];

/** Monta mutações no formato do aparelho, com clientMutationId e ids gerados na escrita. */
export const m = {
  start: (
    sessionId: string,
    at = '2026-11-22T20:00:00Z',
    prescribedSessionId = PRESCRIBED,
  ): Mutation => ({
    clientMutationId: nextId('b000'),
    type: 'SESSION_START',
    occurredAt: at,
    payload: { sessionId, prescribedSessionId },
  }),
  set: (
    sessionId: string,
    overrides: Record<string, unknown> = {},
    at = '2026-11-22T20:10:00Z',
  ): Mutation => ({
    clientMutationId: nextId('b000'),
    type: 'SET_UPSERT',
    occurredAt: at,
    payload: {
      sessionId,
      setId: nextId('ac00'),
      prescribedItemId: ITEM_A,
      exerciseId: BENCH,
      setNumber: 1,
      loadKg: 80,
      reps: 10,
      actualRestSeconds: 90,
      isExtra: false,
      completedAt: at,
      ...overrides,
    },
  }),
  finish: (sessionId: string, rpe = 8, at = '2026-11-22T20:50:00Z'): Mutation => ({
    clientMutationId: nextId('b000'),
    type: 'SESSION_FINISH',
    occurredAt: at,
    payload: { sessionId, rpe },
  }),
  of: (type: Mutation['type'], payload: Record<string, unknown>, at = '2026-11-22T20:20:00Z') => ({
    clientMutationId: nextId('b000'),
    type,
    occurredAt: at,
    payload,
  }),
};

export const newSessionId = () => nextId('a000');
export const batch = (...mutations: Mutation[]): PushInput => ({ deviceId: DEVICE, mutations });
