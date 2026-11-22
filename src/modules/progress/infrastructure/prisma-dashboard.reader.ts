import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../platform/database/index.js';
import type { DashboardReader, RecentSessionRow } from '../application/ports/dashboard.reader.js';

@Injectable()
export class PrismaDashboardReader implements DashboardReader {
  constructor(private readonly prisma: PrismaService) {}

  async lastWorkouts(studentIds: string[]): Promise<Map<string, Date>> {
    if (studentIds.length === 0) return new Map();
    const rows = await this.prisma.$queryRaw<{ student_id: string; finished_at: Date }[]>`
      SELECT DISTINCT ON (student_id) student_id, finished_at
      FROM executed_sessions
      WHERE student_id = ANY(${studentIds}::uuid[]) AND status = 'FINISHED' AND deleted_at IS NULL
      ORDER BY student_id, finished_at DESC`;
    return new Map(rows.map((row) => [row.student_id, row.finished_at]));
  }

  async recentSessions(studentIds: string[], since: Date): Promise<RecentSessionRow[]> {
    if (studentIds.length === 0) return [];
    const rows = await this.prisma.executedSession.findMany({
      where: {
        studentId: { in: studentIds },
        status: 'FINISHED',
        deletedAt: null,
        finishedAt: { gte: since },
      },
      select: { id: true, studentId: true, localDate: true, finishedAt: true, rpe: true },
      orderBy: [{ finishedAt: 'desc' }, { id: 'desc' }],
    });
    return rows.map((row) => ({
      sessionId: row.id,
      studentId: row.studentId,
      localDate: row.localDate.toISOString().slice(0, 10),
      finishedAt: row.finishedAt ?? since,
      rpe: row.rpe,
    }));
  }
}
