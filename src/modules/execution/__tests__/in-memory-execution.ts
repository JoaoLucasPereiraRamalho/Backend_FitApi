import type { TransactionContext } from '../../../platform/database/index.js';
import type { ExecutedSessionRepository } from '../application/ports/executed-session.repository.js';
import type {
  MutationKey,
  SyncedMutationRepository,
} from '../application/ports/synced-mutation.repository.js';
import { ActiveSessionExistsError } from '../domain/errors.js';
import { ExecutedSession, type ExecutedSessionProps } from '../domain/executed-session.js';

/** Sessões executadas em memória, com cópias (o teste não compartilha referência com o fake). */
export class InMemoryExecutedSessions implements ExecutedSessionRepository {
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

  list(): ExecutedSessionProps[] {
    return [...this.rows.values()];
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
