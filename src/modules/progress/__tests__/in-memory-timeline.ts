import type { InMemoryExecutedSessions } from '../../execution/__tests__/in-memory-execution.js';
import type { InMemoryMesocycles } from '../../prescription/__tests__/in-memory-mesocycles.js';
import type { TimelineReader, TimelineRow } from '../application/ports/timeline.reader.js';

/** A mesma leitura do Prisma, sobre os fakes de execution e prescription (testes HTTP). */
export class InMemoryTimelineReader implements TimelineReader {
  constructor(
    private readonly sessions: InMemoryExecutedSessions,
    private readonly mesocycles: InMemoryMesocycles,
  ) {}

  timeline(
    studentIds: string[],
    after: { finishedAt: Date; sessionId: string } | null,
    limit: number,
  ): Promise<TimelineRow[]> {
    const names = new Map(
      [...this.mesocycles.rows.values()].flatMap((m) => m.sessions.map((s) => [s.id, s.name])),
    );
    const rows = this.sessions
      .list()
      .filter(
        (s) =>
          studentIds.includes(s.studentId) &&
          s.status === 'FINISHED' &&
          !s.deletedAt &&
          s.finishedAt,
      )
      .map((s) => ({
        sessionId: s.id,
        studentId: s.studentId,
        workoutName: names.get(s.prescribedSessionId) ?? 'Treino',
        finishedAt: s.finishedAt ?? new Date(0),
        localDate: s.localDate,
        durationSeconds: s.totals?.durationSeconds ?? null,
        volumeKg: s.totals?.volumeKg ?? null,
        rpe: s.rpe,
        hasSubstitutions: s.items.some((i) => i.substituteExerciseId !== null),
        hasNotes: s.items.some((i) => i.note !== null),
      }))
      .sort(
        (a, b) =>
          b.finishedAt.getTime() - a.finishedAt.getTime() || (a.sessionId < b.sessionId ? 1 : -1),
      )
      .filter(
        (r) =>
          !after ||
          r.finishedAt < after.finishedAt ||
          (r.finishedAt.getTime() === after.finishedAt.getTime() && r.sessionId < after.sessionId),
      );
    return Promise.resolve(rows.slice(0, limit + 1));
  }
}
