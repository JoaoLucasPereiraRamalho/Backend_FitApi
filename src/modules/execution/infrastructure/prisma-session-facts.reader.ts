import { Injectable } from '@nestjs/common';
import type { TransactionContext } from '../../../platform/database/index.js';
import type { LocalDate } from '../../../shared-kernel/types/index.js';
import type {
  FinishedSessionRow,
  SessionFactsReader,
} from '../application/ports/session-facts.reader.js';

const day = (value: LocalDate) => new Date(`${value}T00:00:00Z`);
const toLocalDate = (value: Date) => value.toISOString().slice(0, 10) as LocalDate;

@Injectable()
export class PrismaSessionFactsReader implements SessionFactsReader {
  async finishedOf(
    tx: TransactionContext,
    studentId: string,
    range?: { from: LocalDate; to: LocalDate },
  ): Promise<FinishedSessionRow[]> {
    const rows = await tx.executedSession.findMany({
      where: {
        studentId,
        status: 'FINISHED',
        deletedAt: null,
        ...(range && { localDate: { gte: day(range.from), lte: day(range.to) } }),
      },
      select: {
        id: true,
        localDate: true,
        timezone: true,
        startedAt: true,
        finishedAt: true,
        finishReceivedAt: true,
        durationSeconds: true,
        completedSets: true,
        prescribedSets: true,
        volumeKg: true,
        sets: {
          select: { id: true, exerciseId: true, loadKg: true, reps: true, completedAt: true },
          orderBy: [{ completedAt: 'asc' }, { id: 'asc' }],
        },
      },
      orderBy: [{ finishedAt: 'asc' }, { id: 'asc' }],
    });
    return rows.map((row) => ({
      sessionId: row.id,
      localDate: toLocalDate(row.localDate),
      timezone: row.timezone,
      finishedAt: row.finishedAt ?? row.startedAt,
      receivedAt: row.finishReceivedAt ?? row.finishedAt ?? row.startedAt,
      durationSeconds: row.durationSeconds ?? 0,
      completedSets: row.completedSets ?? 0,
      prescribedSets: row.prescribedSets ?? 0,
      volumeKg: row.volumeKg?.toNumber() ?? 0,
      sets: row.sets.map((set) => ({
        setId: set.id,
        exerciseId: set.exerciseId,
        loadKg: set.loadKg.toNumber(),
        reps: set.reps,
        completedAt: set.completedAt,
      })),
    }));
  }

  async studentsWithFinished(
    tx: TransactionContext,
    after: string | null,
    limit: number,
  ): Promise<string[]> {
    const rows = await tx.$queryRaw<{ student_id: string }[]>`
      SELECT DISTINCT student_id FROM executed_sessions
      WHERE status = 'FINISHED' AND deleted_at IS NULL
        AND (${after}::uuid IS NULL OR student_id > ${after}::uuid)
      ORDER BY student_id
      LIMIT ${limit}`;
    return rows.map((row) => row.student_id);
  }
}
