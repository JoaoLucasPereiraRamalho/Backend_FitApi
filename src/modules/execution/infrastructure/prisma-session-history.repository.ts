import { Injectable } from '@nestjs/common';
import type { TransactionContext } from '../../../platform/database/index.js';
import type { LocalDate } from '../../../shared-kernel/types/index.js';
import type {
  PreviousSet,
  SessionChange,
  SessionChangesRepository,
  SessionHistoryRepository,
} from '../application/ports/session-history.repository.js';
import type { ExecutedSession } from '../domain/executed-session.js';
import { executedSessionTree, toDomain } from './mappers/executed-session.mapper.js';

const day = (value: LocalDate) => new Date(`${value}T00:00:00Z`);
const finished = (studentId: string) => ({
  studentId,
  status: 'FINISHED' as const,
  deletedAt: null,
});

@Injectable()
export class PrismaSessionHistoryRepository
  implements SessionHistoryRepository, SessionChangesRepository
{
  async listFinished(
    tx: TransactionContext,
    studentId: string,
    options: {
      from?: LocalDate;
      to?: LocalDate;
      after?: { startedAt: Date; id: string };
      limit: number;
    },
  ): Promise<ExecutedSession[]> {
    const { from, to, after, limit } = options;
    const rows = await tx.executedSession.findMany({
      where: {
        ...finished(studentId),
        ...((from ?? to) && {
          localDate: { ...(from && { gte: day(from) }), ...(to && { lte: day(to) }) },
        }),
        ...(after && {
          OR: [
            { startedAt: { lt: after.startedAt } },
            { startedAt: after.startedAt, id: { lt: after.id } },
          ],
        }),
      },
      include: executedSessionTree,
      orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
    });
    return rows.map(toDomain);
  }

  async lastFinishedOf(
    tx: TransactionContext,
    studentId: string,
    prescribedSessionIds: string[],
  ): Promise<ExecutedSession | null> {
    const row = await tx.executedSession.findFirst({
      where: { ...finished(studentId), prescribedSessionId: { in: prescribedSessionIds } },
      include: executedSessionTree,
      orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
    });
    return row ? toDomain(row) : null;
  }

  async trainedDays(
    tx: TransactionContext,
    studentId: string,
    from: LocalDate,
    to: LocalDate,
  ): Promise<LocalDate[]> {
    const rows = await tx.executedSession.findMany({
      where: { ...finished(studentId), localDate: { gte: day(from), lte: day(to) } },
      select: { localDate: true },
      distinct: ['localDate'],
    });
    return rows.map((row) => row.localDate.toISOString().slice(0, 10) as LocalDate);
  }

  async previousSets(
    tx: TransactionContext,
    studentId: string,
    exerciseIds: string[],
  ): Promise<Map<string, PreviousSet[]>> {
    const result = new Map<string, PreviousSet[]>();
    for (const exerciseId of new Set(exerciseIds)) {
      const last = await tx.executedSet.findFirst({
        where: { exerciseId, isExtra: false, session: finished(studentId) },
        orderBy: [{ completedAt: 'desc' }, { id: 'desc' }],
        select: { sessionId: true },
      });
      if (!last) continue;
      const sets = await tx.executedSet.findMany({
        where: { sessionId: last.sessionId, exerciseId, isExtra: false },
        orderBy: [{ setNumber: 'asc' }, { completedAt: 'asc' }],
      });
      result.set(
        exerciseId,
        sets.map((set) => ({
          setNumber: set.setNumber,
          loadKg: set.loadKg.toNumber(),
          reps: set.reps,
        })),
      );
    }
    return result;
  }

  async changesSince(
    tx: TransactionContext,
    studentId: string,
    after: { updatedAt: Date; id: string } | null,
    until: Date,
    limit: number,
  ): Promise<SessionChange[]> {
    const rows = await tx.executedSession.findMany({
      where: {
        studentId,
        updatedAt: { lte: until },
        ...(after && {
          OR: [
            { updatedAt: { gt: after.updatedAt } },
            { updatedAt: after.updatedAt, id: { gt: after.id } },
          ],
        }),
      },
      select: {
        id: true,
        status: true,
        closedBy: true,
        finishedAt: true,
        deletedAt: true,
        updatedAt: true,
      },
      orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
      take: limit + 1,
    });
    return rows.map((row) => ({
      sessionId: row.id,
      status: row.status,
      closedBy: row.closedBy,
      finishedAt: row.finishedAt,
      deleted: row.deletedAt !== null,
      updatedAt: row.updatedAt,
    }));
  }

  async latestChange(
    tx: TransactionContext,
    studentId: string,
    until: Date,
  ): Promise<{ updatedAt: Date; id: string } | null> {
    const row = await tx.executedSession.findFirst({
      where: { studentId, updatedAt: { lte: until } },
      select: { id: true, updatedAt: true },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
    });
    return row;
  }
}
