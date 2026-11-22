import type { Prisma } from '../../../../generated/prisma/client.js';
import type { LocalDate } from '../../../../shared-kernel/types/index.js';
import { Mesocycle } from '../../domain/mesocycle.js';

export const mesocycleTree = {
  sessions: {
    orderBy: { position: 'asc' },
    include: { items: { orderBy: { position: 'asc' } } },
  },
} as const satisfies Prisma.MesocycleInclude;

export type MesocycleRow = Prisma.MesocycleGetPayload<{ include: typeof mesocycleTree }>;

/** Coluna `date` vem como meia-noite UTC; a data local é só a parte AAAA-MM-DD. */
const toLocalDate = (value: Date | null) =>
  value ? (value.toISOString().slice(0, 10) as LocalDate) : null;
const fromLocalDate = (value: LocalDate | null) => (value ? new Date(`${value}T00:00:00Z`) : null);

export function toDomain(row: MesocycleRow): Mesocycle {
  return Mesocycle.restore({
    id: row.id,
    ownerId: row.ownerId,
    studentId: row.studentId,
    clonedFromId: row.clonedFromId,
    name: row.name,
    focus: row.focus,
    startsOn: toLocalDate(row.startsOn),
    endsOn: toLocalDate(row.endsOn),
    status: row.status,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    activatedAt: row.activatedAt,
    archivedAt: row.archivedAt,
    version: row.version,
    sessions: row.sessions.map((session) => ({
      id: session.id,
      name: session.name,
      subtitle: session.subtitle,
      position: session.position,
      items: session.items.map((item) => ({
        id: item.id,
        exerciseId: item.exerciseId,
        position: item.position,
        sets: item.sets,
        repsMin: item.repsMin,
        repsMax: item.repsMax,
        restSeconds: item.restSeconds,
        cadence: item.cadence,
        note: item.note,
        group:
          item.groupKey && item.groupType ? { key: item.groupKey, type: item.groupType } : null,
      })),
    })),
  });
}

export function toRootRow(mesocycle: Mesocycle): Prisma.MesocycleUncheckedCreateInput {
  const m = mesocycle.snapshot;
  return {
    id: m.id,
    ownerId: m.ownerId,
    studentId: m.studentId,
    clonedFromId: m.clonedFromId,
    name: m.name,
    focus: m.focus,
    startsOn: fromLocalDate(m.startsOn),
    endsOn: fromLocalDate(m.endsOn),
    status: m.status,
    createdAt: m.createdAt,
    updatedAt: m.updatedAt,
    activatedAt: m.activatedAt,
    archivedAt: m.archivedAt,
    version: m.version,
  };
}

export function toTreeRows(mesocycle: Mesocycle) {
  const m = mesocycle.snapshot;
  return {
    sessions: m.sessions.map((session) => ({
      id: session.id,
      mesocycleId: m.id,
      name: session.name,
      subtitle: session.subtitle,
      position: session.position,
    })),
    items: m.sessions.flatMap((session) =>
      session.items.map((item) => ({
        id: item.id,
        sessionId: session.id,
        exerciseId: item.exerciseId,
        position: item.position,
        sets: item.sets,
        repsMin: item.repsMin,
        repsMax: item.repsMax,
        restSeconds: item.restSeconds,
        cadence: item.cadence,
        note: item.note,
        groupKey: item.group?.key ?? null,
        groupType: item.group?.type ?? null,
      })),
    ),
  };
}
