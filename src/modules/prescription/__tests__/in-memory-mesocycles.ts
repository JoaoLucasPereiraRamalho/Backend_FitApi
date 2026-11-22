import type { TransactionContext } from '../../../platform/database/index.js';
import type { MesocycleRepository } from '../application/ports/mesocycle.repository.js';
import { Mesocycle, type MesocycleProps, type MesocycleStatus } from '../domain/mesocycle.js';

/** Fichas em memória; guarda cópias para o teste não depender de referência compartilhada. */
export class InMemoryMesocycles implements MesocycleRepository {
  rows = new Map<string, MesocycleProps>();

  findById(_tx: TransactionContext, id: string): Promise<Mesocycle | null> {
    const row = this.rows.get(id);
    return Promise.resolve(row ? Mesocycle.restore(structuredClone(row)) : null);
  }

  listActiveOf(_tx: TransactionContext, studentIds: string[]) {
    return Promise.resolve(
      [...this.rows.values()]
        .filter((row) => studentIds.includes(row.studentId) && row.status === 'ACTIVE')
        .map((row) => ({
          id: row.id,
          studentId: row.studentId,
          name: row.name,
          endsOn: row.endsOn,
        })),
    );
  }

  sessionNames(_tx: TransactionContext, ids: string[]): Promise<Map<string, string>> {
    const sessions = [...this.rows.values()].flatMap((row) => row.sessions);
    return Promise.resolve(
      new Map(sessions.filter((s) => ids.includes(s.id)).map((s) => [s.id, s.name])),
    );
  }

  findByPrescribedSessionId(
    _tx: TransactionContext,
    prescribedSessionId: string,
  ): Promise<Mesocycle | null> {
    const row = [...this.rows.values()].find((item) =>
      item.sessions.some((session) => session.id === prescribedSessionId),
    );
    return Promise.resolve(row ? Mesocycle.restore(structuredClone(row)) : null);
  }

  findByIdForUpdate(tx: TransactionContext, id: string): Promise<Mesocycle | null> {
    return this.findById(tx, id);
  }

  listForStudent(
    _tx: TransactionContext,
    studentId: string,
    status?: MesocycleStatus,
  ): Promise<Mesocycle[]> {
    return Promise.resolve(
      [...this.rows.values()]
        .filter((row) => row.studentId === studentId && (!status || row.status === status))
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1))
        .map((row) => Mesocycle.restore(structuredClone(row))),
    );
  }

  findActiveForStudent(_tx: TransactionContext, studentId: string): Promise<Mesocycle | null> {
    const row = [...this.rows.values()].find(
      (item) => item.studentId === studentId && item.status === 'ACTIVE',
    );
    return Promise.resolve(row ? Mesocycle.restore(structuredClone(row)) : null);
  }

  save(_tx: TransactionContext, mesocycle: Mesocycle): Promise<void> {
    const next: MesocycleProps = { ...structuredClone(mesocycle.snapshot) };
    const others = [...this.rows.values()].filter((row) => row.id !== next.id);
    if (
      next.status === 'ACTIVE' &&
      others.some((row) => row.studentId === next.studentId && row.status === 'ACTIVE')
    ) {
      return Promise.reject(new Error('mesocycles_one_active_per_student'));
    }
    const previous = this.rows.get(next.id);
    // Como no banco: fora de rascunho só a raiz muda, a árvore fica como estava.
    if (previous && next.status !== 'DRAFT') next.sessions = previous.sessions;
    this.rows.set(next.id, next);
    return Promise.resolve();
  }

  delete(_tx: TransactionContext, id: string): Promise<void> {
    this.rows.delete(id);
    return Promise.resolve();
  }

  activeUsingExercise(_tx: TransactionContext, exerciseId: string) {
    return Promise.resolve(
      [...this.rows.values()]
        .filter(
          (row) =>
            row.status === 'ACTIVE' &&
            row.sessions.some((session) =>
              session.items.some((item) => item.exerciseId === exerciseId),
            ),
        )
        .map((row) => ({ mesocycleId: row.id, mesocycleName: row.name, studentId: row.studentId })),
    );
  }
}
