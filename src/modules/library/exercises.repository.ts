import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import type { TransactionContext } from '../../platform/database/index.js';

const withCatalogs = { muscleGroup: true, equipment: true } as const;

/** Exercício com os rótulos do grupamento e do equipamento. */
export type ExerciseRow = Prisma.ExerciseGetPayload<{ include: typeof withCatalogs }>;

export interface ExerciseFilters {
  /** Quem consulta: vê os exercícios base e os próprios. */
  viewerId: string;
  scope: 'BASE' | 'CUSTOM' | 'ALL';
  search?: string;
  muscleGroup?: string;
  equipment?: string;
  after?: { name: string; id: string };
  limit: number;
}

/** Onde o exercício é visível para quem consulta, já sem os excluídos. */
export function exerciseWhere(filters: ExerciseFilters): Prisma.ExerciseWhereInput {
  const owner =
    filters.scope === 'BASE'
      ? { ownerId: null }
      : filters.scope === 'CUSTOM'
        ? { ownerId: filters.viewerId }
        : { OR: [{ ownerId: null }, { ownerId: filters.viewerId }] };
  return {
    AND: [
      { deletedAt: null },
      owner,
      ...(filters.search
        ? [{ name: { contains: filters.search, mode: 'insensitive' as const } }]
        : []),
      ...(filters.muscleGroup ? [{ muscleGroupKey: filters.muscleGroup }] : []),
      ...(filters.equipment ? [{ equipmentKey: filters.equipment }] : []),
      ...(filters.after
        ? [
            {
              OR: [
                { name: { gt: filters.after.name } },
                { name: filters.after.name, id: { gt: filters.after.id } },
              ],
            },
          ]
        : []),
    ],
  };
}

@Injectable()
export class ExercisesRepository {
  /** Por nome e id; lê `limit + 1` para saber se há próxima página. */
  list(tx: TransactionContext, filters: ExerciseFilters): Promise<ExerciseRow[]> {
    return tx.exercise.findMany({
      where: exerciseWhere(filters),
      include: withCatalogs,
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      take: filters.limit + 1,
    });
  }

  findById(tx: TransactionContext, id: string): Promise<ExerciseRow | null> {
    return tx.exercise.findFirst({ where: { id, deletedAt: null }, include: withCatalogs });
  }

  /**
   * Alternativas do exercício aprovadas por um dos aprovadores (`null` = da base), na ordem em
   * que foram definidas, sem as excluídas.
   */
  async findAlternatives(
    tx: TransactionContext,
    exerciseId: string,
    approvers: (string | null)[],
  ): Promise<ExerciseRow[]> {
    const ids = approvers.filter((approver): approver is string => approver !== null);
    const rows = await tx.exerciseAlternative.findMany({
      where: {
        exerciseId,
        alternative: { deletedAt: null },
        OR: [
          ...(approvers.includes(null) ? [{ approvedById: null }] : []),
          ...(ids.length > 0 ? [{ approvedById: { in: ids } }] : []),
        ],
      },
      include: { alternative: { include: withCatalogs } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return rows.map((row) => row.alternative);
  }
}
