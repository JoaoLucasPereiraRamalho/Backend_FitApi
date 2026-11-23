import type { Prisma } from '../../../../generated/prisma/client.js';
import type { LocalDate } from '../../../../shared-kernel/types/index.js';
import { ExecutedSession } from '../../domain/executed-session.js';

export const executedSessionTree = {
  items: true,
  sets: { orderBy: [{ prescribedItemId: 'asc' }, { setNumber: 'asc' }] },
} as const satisfies Prisma.ExecutedSessionInclude;

export type ExecutedSessionRow = Prisma.ExecutedSessionGetPayload<{
  include: typeof executedSessionTree;
}>;

/** Coluna `date` volta como meia-noite UTC; o dia local é a parte AAAA-MM-DD. */
const toLocalDate = (value: Date) => value.toISOString().slice(0, 10) as LocalDate;

export function toDomain(row: ExecutedSessionRow): ExecutedSession {
  return ExecutedSession.restore({
    id: row.id,
    studentId: row.studentId,
    prescribedSessionId: row.prescribedSessionId,
    status: row.status,
    startedAt: row.startedAt,
    lastActivityAt: row.lastActivityAt,
    finishedAt: row.finishedAt,
    finishReceivedAt: row.finishReceivedAt,
    closedBy: row.closedBy,
    timezone: row.timezone,
    localDate: toLocalDate(row.localDate),
    rpe: row.rpe,
    totals:
      row.durationSeconds !== null &&
      row.volumeKg !== null &&
      row.completedSets !== null &&
      row.prescribedSets !== null
        ? {
            durationSeconds: row.durationSeconds,
            volumeKg: row.volumeKg.toNumber(),
            completedSets: row.completedSets,
            prescribedSets: row.prescribedSets,
          }
        : null,
    gamification:
      row.countedForGamification === null
        ? null
        : { counted: row.countedForGamification, reason: row.notCountedReason },
    deletedAt: row.deletedAt,
    items: row.items.map((item) => ({
      prescribedItemId: item.prescribedItemId,
      skipped: item.skipped,
      substituteExerciseId: item.substituteExerciseId,
      note: item.note,
    })),
    sets: row.sets.map((set) => ({
      id: set.id,
      prescribedItemId: set.prescribedItemId,
      exerciseId: set.exerciseId,
      setNumber: set.setNumber,
      loadKg: set.loadKg.toNumber(),
      reps: set.reps,
      actualRestSeconds: set.actualRestSeconds,
      isExtra: set.isExtra,
      completedAt: set.completedAt,
    })),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  });
}

export function toRootRow(session: ExecutedSession): Prisma.ExecutedSessionUncheckedCreateInput {
  const s = session.snapshot;
  return {
    id: s.id,
    studentId: s.studentId,
    prescribedSessionId: s.prescribedSessionId,
    status: s.status,
    startedAt: s.startedAt,
    lastActivityAt: s.lastActivityAt,
    finishedAt: s.finishedAt,
    finishReceivedAt: s.finishReceivedAt,
    closedBy: s.closedBy,
    timezone: s.timezone,
    localDate: new Date(`${s.localDate}T00:00:00Z`),
    rpe: s.rpe,
    durationSeconds: s.totals?.durationSeconds ?? null,
    volumeKg: s.totals?.volumeKg ?? null,
    completedSets: s.totals?.completedSets ?? null,
    prescribedSets: s.totals?.prescribedSets ?? null,
    deletedAt: s.deletedAt,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
  };
}
