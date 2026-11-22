import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client.js';
import { ID_GENERATOR, type IdGenerator } from '../../../platform/clock-and-ids/index.js';
import type { TransactionContext } from '../../../platform/database/index.js';
import type { ExecutedSessionRepository } from '../application/ports/executed-session.repository.js';
import { ActiveSessionExistsError } from '../domain/errors.js';
import type { ExecutedSession } from '../domain/executed-session.js';
import { executedSessionTree, toDomain, toRootRow } from './mappers/executed-session.mapper.js';

@Injectable()
export class PrismaExecutedSessionRepository implements ExecutedSessionRepository {
  constructor(@Inject(ID_GENERATOR) private readonly ids: IdGenerator) {}

  async findById(tx: TransactionContext, id: string): Promise<ExecutedSession | null> {
    const row = await tx.executedSession.findUnique({
      where: { id },
      include: executedSessionTree,
    });
    return row ? toDomain(row) : null;
  }

  async findInProgressForStudent(
    tx: TransactionContext,
    studentId: string,
  ): Promise<ExecutedSession | null> {
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM executed_sessions
      WHERE student_id = ${studentId}::uuid AND status = 'IN_PROGRESS' AND deleted_at IS NULL
      FOR UPDATE`;
    const id = locked[0]?.id;
    return id ? this.findById(tx, id) : null;
  }

  staleInProgress(
    tx: TransactionContext,
    idleSince: Date,
    limit: number,
  ): Promise<{ id: string; studentId: string }[]> {
    return tx.executedSession.findMany({
      where: { status: 'IN_PROGRESS', deletedAt: null, lastActivityAt: { lte: idleSince } },
      select: { id: true, studentId: true },
      orderBy: [{ lastActivityAt: 'asc' }, { id: 'asc' }],
      take: limit,
    });
  }

  async sessionIdOfSet(tx: TransactionContext, setId: string): Promise<string | null> {
    const row = await tx.executedSet.findUnique({
      where: { id: setId },
      select: { sessionId: true },
    });
    return row?.sessionId ?? null;
  }

  async recordGamificationResult(
    tx: TransactionContext,
    sessionId: string,
    result: { counted: boolean; reason: string | null },
  ): Promise<void> {
    await tx.executedSession.update({
      where: { id: sessionId },
      data: { countedForGamification: result.counted, notCountedReason: result.reason },
    });
  }

  async save(tx: TransactionContext, session: ExecutedSession): Promise<void> {
    const { id, ...changes } = toRootRow(session);
    try {
      await tx.executedSession.upsert({
        where: { id },
        create: { id, ...changes },
        update: changes,
      });
    } catch (error) {
      // Índice parcial executed_sessions_one_in_progress_per_student: outra já começou.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ActiveSessionExistsError(null);
      }
      throw error;
    }
    const s = session.snapshot;
    const now = s.updatedAt;

    for (const item of s.items) {
      const values = {
        skipped: item.skipped,
        substituteExerciseId: item.substituteExerciseId,
        note: item.note,
        updatedAt: now,
      };
      await tx.executedItem.upsert({
        where: {
          sessionId_prescribedItemId: { sessionId: id, prescribedItemId: item.prescribedItemId },
        },
        create: {
          id: this.ids.next(),
          sessionId: id,
          prescribedItemId: item.prescribedItemId,
          ...values,
        },
        update: values,
      });
    }

    await tx.executedSet.deleteMany({
      where: { sessionId: id, id: { notIn: s.sets.map((set) => set.id) } },
    });
    for (const set of s.sets) {
      const values = {
        prescribedItemId: set.prescribedItemId,
        exerciseId: set.exerciseId,
        setNumber: set.setNumber,
        loadKg: set.loadKg,
        reps: set.reps,
        actualRestSeconds: set.actualRestSeconds,
        isExtra: set.isExtra,
        completedAt: set.completedAt,
        updatedAt: now,
      };
      await tx.executedSet.upsert({
        where: { id: set.id },
        create: { id: set.id, sessionId: id, createdAt: now, ...values },
        update: values,
      });
    }
  }
}
