import type {
  FinishedSessionRow,
  SessionFactsReader,
} from '../application/ports/session-facts.reader.js';
import type { TransactionContext } from '../../../platform/database/index.js';
import type { LocalDate } from '../../../shared-kernel/types/index.js';
import type { ExecutedSessionRepository } from '../application/ports/executed-session.repository.js';
import type {
  PreviousSet,
  SessionChange,
  SessionChangesRepository,
  SessionHistoryRepository,
  WorkoutActivity,
  WorkoutActivityRepository,
} from '../application/ports/session-history.repository.js';
import type {
  MutationKey,
  SyncedMutationRepository,
} from '../application/ports/synced-mutation.repository.js';
import { ActiveSessionExistsError } from '../domain/errors.js';
import { ExecutedSession, type ExecutedSessionProps } from '../domain/executed-session.js';

/** Sessões executadas em memória, com cópias (o teste não compartilha referência com o fake). */
export class InMemoryExecutedSessions
  implements
    ExecutedSessionRepository,
    SessionFactsReader,
    SessionHistoryRepository,
    SessionChangesRepository,
    WorkoutActivityRepository
{
  rows = new Map<string, ExecutedSessionProps>();

  findById(_tx: TransactionContext, id: string): Promise<ExecutedSession | null> {
    const row = this.rows.get(id);
    return Promise.resolve(row ? ExecutedSession.restore(structuredClone(row)) : null);
  }

  findInProgressForStudent(
    _tx: TransactionContext,
    studentId: string,
  ): Promise<ExecutedSession | null> {
    const row = [...this.rows.values()].find(
      (r) => r.studentId === studentId && r.status === 'IN_PROGRESS' && !r.deletedAt,
    );
    return Promise.resolve(row ? ExecutedSession.restore(structuredClone(row)) : null);
  }

  staleInProgress(
    _tx: TransactionContext,
    idleSince: Date,
    limit: number,
  ): Promise<{ id: string; studentId: string }[]> {
    return Promise.resolve(
      [...this.rows.values()]
        .filter((r) => r.status === 'IN_PROGRESS' && !r.deletedAt && r.lastActivityAt <= idleSince)
        .slice(0, limit)
        .map((r) => ({ id: r.id, studentId: r.studentId })),
    );
  }

  finishedOf(
    _tx: TransactionContext,
    studentId: string,
    range?: { from: LocalDate; to: LocalDate },
  ): Promise<FinishedSessionRow[]> {
    const rows = [...this.rows.values()]
      .filter(
        (r) =>
          r.studentId === studentId &&
          r.status === 'FINISHED' &&
          !r.deletedAt &&
          (!range || (r.localDate >= range.from && r.localDate <= range.to)),
      )
      .sort(
        (a, b) =>
          (a.finishedAt?.getTime() ?? 0) - (b.finishedAt?.getTime() ?? 0) ||
          a.id.localeCompare(b.id),
      );
    return Promise.resolve(
      rows.map((r) => ({
        sessionId: r.id,
        localDate: r.localDate,
        timezone: r.timezone,
        finishedAt: r.finishedAt ?? r.startedAt,
        receivedAt: r.finishReceivedAt ?? r.finishedAt ?? r.startedAt,
        durationSeconds: r.totals?.durationSeconds ?? 0,
        completedSets: r.totals?.completedSets ?? 0,
        prescribedSets: r.totals?.prescribedSets ?? 0,
        volumeKg: r.totals?.volumeKg ?? 0,
        sets: r.sets.map((set) => ({
          setId: set.id,
          exerciseId: set.exerciseId,
          loadKg: set.loadKg,
          reps: set.reps,
          completedAt: set.completedAt,
        })),
      })),
    );
  }

  studentsWithFinished(
    _tx: TransactionContext,
    after: string | null,
    limit: number,
  ): Promise<string[]> {
    const ids = new Set(
      [...this.rows.values()]
        .filter((r) => r.status === 'FINISHED' && !r.deletedAt && (!after || r.studentId > after))
        .map((r) => r.studentId),
    );
    return Promise.resolve([...ids].sort().slice(0, limit));
  }

  recordGamificationResult(
    _tx: TransactionContext,
    sessionId: string,
    result: { counted: boolean; reason: string | null },
  ): Promise<void> {
    const row = this.rows.get(sessionId);
    if (row) row.gamification = { ...result };
    return Promise.resolve();
  }

  sessionIdOfSet(_tx: TransactionContext, setId: string): Promise<string | null> {
    const row = [...this.rows.values()].find((r) => r.sets.some((set) => set.id === setId));
    return Promise.resolve(row?.id ?? null);
  }

  save(_tx: TransactionContext, session: ExecutedSession): Promise<void> {
    const next = structuredClone({ ...session.snapshot });
    const clash = [...this.rows.values()].some(
      (r) =>
        r.id !== next.id &&
        r.studentId === next.studentId &&
        r.status === 'IN_PROGRESS' &&
        !r.deletedAt &&
        next.status === 'IN_PROGRESS' &&
        !next.deletedAt,
    );
    if (clash) return Promise.reject(new ActiveSessionExistsError(null));
    this.rows.set(next.id, next);
    return Promise.resolve();
  }

  private byChange(studentId: string, until: Date): ExecutedSessionProps[] {
    return [...this.rows.values()]
      .filter((r) => r.studentId === studentId && r.updatedAt <= until)
      .sort((a, b) => a.updatedAt.getTime() - b.updatedAt.getTime() || (a.id < b.id ? -1 : 1));
  }

  changesSince(
    _tx: TransactionContext,
    studentId: string,
    after: { updatedAt: Date; id: string } | null,
    until: Date,
    limit: number,
  ): Promise<SessionChange[]> {
    const rows = this.byChange(studentId, until).filter(
      (r) =>
        !after ||
        r.updatedAt > after.updatedAt ||
        (r.updatedAt.getTime() === after.updatedAt.getTime() && r.id > after.id),
    );
    return Promise.resolve(
      rows.slice(0, limit + 1).map((r) => ({
        sessionId: r.id,
        status: r.status,
        closedBy: r.closedBy,
        finishedAt: r.finishedAt,
        deleted: r.deletedAt !== null,
        updatedAt: r.updatedAt,
      })),
    );
  }

  latestChange(_tx: TransactionContext, studentId: string, until: Date) {
    const last = this.byChange(studentId, until).at(-1);
    return Promise.resolve(last ? { updatedAt: last.updatedAt, id: last.id } : null);
  }

  activityOf(
    _tx: TransactionContext,
    studentIds: string[],
    highRpe: { minRpe: number; since: Date },
  ): Promise<Map<string, WorkoutActivity>> {
    const result = new Map<string, WorkoutActivity>();
    for (const studentId of studentIds) {
      const done = this.finished(studentId).filter((r) => r.finishedAt);
      if (done.length === 0) continue;
      const max = (rows: ExecutedSessionProps[]) =>
        rows.length === 0
          ? null
          : new Date(Math.max(...rows.map((r) => r.finishedAt?.getTime() ?? 0)));
      result.set(studentId, {
        lastWorkoutAt: max(done),
        lastHighRpeAt: max(
          done.filter(
            (r) => (r.rpe ?? 0) >= highRpe.minRpe && (r.finishedAt ?? new Date(0)) >= highRpe.since,
          ),
        ),
      });
    }
    return Promise.resolve(result);
  }

  list(): ExecutedSessionProps[] {
    return [...this.rows.values()];
  }

  private finished(studentId: string): ExecutedSessionProps[] {
    return [...this.rows.values()]
      .filter((r) => r.studentId === studentId && r.status === 'FINISHED' && !r.deletedAt)
      .sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime() || (a.id < b.id ? 1 : -1));
  }

  listFinished(
    _tx: TransactionContext,
    studentId: string,
    options: {
      from?: LocalDate;
      to?: LocalDate;
      after?: { startedAt: Date; id: string };
      limit: number;
    },
  ): Promise<ExecutedSession[]> {
    const { from, to, after, limit } = options;
    const rows = this.finished(studentId).filter(
      (r) =>
        (!from || r.localDate >= from) &&
        (!to || r.localDate <= to) &&
        (!after ||
          r.startedAt < after.startedAt ||
          (r.startedAt.getTime() === after.startedAt.getTime() && r.id < after.id)),
    );
    return Promise.resolve(
      rows.slice(0, limit + 1).map((r) => ExecutedSession.restore(structuredClone(r))),
    );
  }

  lastFinishedOf(
    _tx: TransactionContext,
    studentId: string,
    prescribedSessionIds: string[],
  ): Promise<ExecutedSession | null> {
    const row = this.finished(studentId).find((r) =>
      prescribedSessionIds.includes(r.prescribedSessionId),
    );
    return Promise.resolve(row ? ExecutedSession.restore(structuredClone(row)) : null);
  }

  trainedDays(
    _tx: TransactionContext,
    studentId: string,
    from: LocalDate,
    to: LocalDate,
  ): Promise<LocalDate[]> {
    return Promise.resolve([
      ...new Set(
        this.finished(studentId)
          .map((r) => r.localDate)
          .filter((d) => d >= from && d <= to),
      ),
    ]);
  }

  previousSets(
    _tx: TransactionContext,
    studentId: string,
    exerciseIds: string[],
  ): Promise<Map<string, PreviousSet[]>> {
    const result = new Map<string, PreviousSet[]>();
    for (const exerciseId of exerciseIds) {
      const session = this.finished(studentId)
        .filter((r) => r.sets.some((set) => set.exerciseId === exerciseId && !set.isExtra))
        .sort(
          (a, b) =>
            Math.max(...b.sets.map((s) => s.completedAt.getTime())) -
            Math.max(...a.sets.map((s) => s.completedAt.getTime())),
        )[0];
      if (!session) continue;
      result.set(
        exerciseId,
        session.sets
          .filter((set) => set.exerciseId === exerciseId && !set.isExtra)
          .sort((a, b) => a.setNumber - b.setNumber)
          .map((set) => ({ setNumber: set.setNumber, loadKg: set.loadKg, reps: set.reps })),
      );
    }
    return Promise.resolve(result);
  }
}

export class InMemorySyncedMutations implements SyncedMutationRepository {
  keys = new Map<string, MutationKey>();

  record(_tx: TransactionContext, key: MutationKey): Promise<boolean> {
    if (this.keys.has(key.clientMutationId)) return Promise.resolve(false);
    this.keys.set(key.clientMutationId, { ...key });
    return Promise.resolve(true);
  }
}
