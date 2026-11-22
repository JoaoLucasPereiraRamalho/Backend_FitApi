import type { InMemoryExecutedSessions } from '../../execution/__tests__/in-memory-execution.js';
import type {
  PerformedSetRow,
  PerformedSetsReader,
} from '../application/ports/performed-sets.reader.js';

type Filter = { exerciseId?: string; muscleGroup?: string };

/** Séries executadas a partir de linhas prontas (unitário) ou dos fakes de execution (HTTP). */
export class InMemoryPerformedSetsReader implements PerformedSetsReader {
  constructor(
    private readonly source:
      | { rows: PerformedSetRow[] }
      | {
          sessions: InMemoryExecutedSessions;
          exercise: (id: string) => { name: string; muscleGroupKey: string } | undefined;
        },
  ) {}

  private all(studentId: string): PerformedSetRow[] {
    if ('rows' in this.source) return this.source.rows;
    const { sessions, exercise } = this.source;
    return sessions
      .list()
      .filter((s) => s.studentId === studentId && s.status === 'FINISHED' && !s.deletedAt)
      .flatMap((s) =>
        s.sets.map((set) => ({
          sessionId: s.id,
          localDate: s.localDate,
          exerciseId: set.exerciseId,
          exerciseName: exercise(set.exerciseId)?.name ?? 'Exercício',
          muscleGroupKey: exercise(set.exerciseId)?.muscleGroupKey ?? 'CHEST',
          loadKg: set.loadKg,
          reps: set.reps,
          isExtra: set.isExtra,
        })),
      );
  }

  private filtered(studentId: string, filter: Filter) {
    return this.all(studentId).filter(
      (r) =>
        (!filter.exerciseId || r.exerciseId === filter.exerciseId) &&
        (!filter.muscleGroup || r.muscleGroupKey === filter.muscleGroup),
    );
  }

  setsOf(studentId: string, from: string | null, filter: Filter): Promise<PerformedSetRow[]> {
    return Promise.resolve(
      this.filtered(studentId, filter).filter((r) => !from || r.localDate >= from),
    );
  }

  exercisesDone(studentId: string, limit: number): Promise<{ id: string; name: string }[]> {
    const seen = new Map<string, { id: string; name: string; last: string }>();
    for (const row of this.all(studentId)) {
      const previous = seen.get(row.exerciseId);
      if (!previous || row.localDate > previous.last) {
        seen.set(row.exerciseId, {
          id: row.exerciseId,
          name: row.exerciseName,
          last: row.localDate,
        });
      }
    }
    return Promise.resolve(
      [...seen.values()]
        .sort((a, b) => b.last.localeCompare(a.last))
        .slice(0, limit)
        .map(({ id, name }) => ({ id, name })),
    );
  }

  finishedSessions(studentId: string, from: string, to: string): Promise<number> {
    const sessions = new Set(
      this.all(studentId)
        .filter((r) => r.localDate >= from && r.localDate <= to)
        .map((r) => r.sessionId),
    );
    return Promise.resolve(sessions.size);
  }

  firstDate(studentId: string, filter: Filter): Promise<string | null> {
    const dates = this.filtered(studentId, filter)
      .map((r) => r.localDate)
      .sort();
    return Promise.resolve(dates[0] ?? null);
  }
}
