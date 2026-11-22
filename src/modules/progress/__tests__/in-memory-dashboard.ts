import type { InMemoryExecutedSessions } from '../../execution/__tests__/in-memory-execution.js';
import type { DashboardReader, RecentSessionRow } from '../application/ports/dashboard.reader.js';

/** As leituras do painel sobre linhas prontas (unitário) ou o fake de execution (HTTP). */
export class InMemoryDashboardReader implements DashboardReader {
  constructor(private readonly source: { rows: RecentSessionRow[] } | InMemoryExecutedSessions) {}

  private rows(): RecentSessionRow[] {
    if ('rows' in this.source && Array.isArray(this.source.rows)) return this.source.rows;
    return (this.source as InMemoryExecutedSessions)
      .list()
      .filter((s) => s.status === 'FINISHED' && !s.deletedAt && s.finishedAt)
      .map((s) => ({
        sessionId: s.id,
        studentId: s.studentId,
        localDate: s.localDate,
        finishedAt: s.finishedAt ?? new Date(0),
        rpe: s.rpe,
      }));
  }

  lastWorkouts(studentIds: string[]): Promise<Map<string, Date>> {
    const last = new Map<string, Date>();
    for (const row of this.rows()) {
      if (!studentIds.includes(row.studentId)) continue;
      const previous = last.get(row.studentId);
      if (!previous || row.finishedAt > previous) last.set(row.studentId, row.finishedAt);
    }
    return Promise.resolve(last);
  }

  recentSessions(studentIds: string[], since: Date): Promise<RecentSessionRow[]> {
    return Promise.resolve(
      this.rows()
        .filter((r) => studentIds.includes(r.studentId) && r.finishedAt >= since)
        .sort((a, b) => b.finishedAt.getTime() - a.finishedAt.getTime()),
    );
  }
}
