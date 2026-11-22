import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { isUniqueViolation, type TransactionContext } from '../../platform/database/index.js';
import { ExerciseNameTakenError } from './library.errors.js';

const withCatalogs = { muscleGroup: true, equipment: true } as const;

/** Exercício com os rótulos do grupamento e do equipamento. */
export type ExerciseRow = Prisma.ExerciseGetPayload<{ include: typeof withCatalogs }>;

export interface NewExercise {
  id: string;
  ownerId: string;
  name: string;
  muscleGroupKey: string;
  equipmentKey: string;
  instructions: string[];
  videoUrl: string | null;
  mediaFileId: string | null;
  createdAt: Date;
}

export type ExerciseChanges = Partial<
  Pick<
    NewExercise,
    'name' | 'muscleGroupKey' | 'equipmentKey' | 'instructions' | 'videoUrl' | 'mediaFileId'
  >
>;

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

  /** Última mudança entre estes exercícios (inclusive arquivamento), ou null. */
  async lastChangedAt(tx: TransactionContext, ids: string[]): Promise<Date | null> {
    const row = await tx.exercise.aggregate({
      where: { id: { in: ids } },
      _max: { updatedAt: true, deletedAt: true },
    });
    const times = [row._max.updatedAt, row._max.deletedAt].filter((d): d is Date => d !== null);
    return times.length > 0 ? new Date(Math.max(...times.map((d) => d.getTime()))) : null;
  }

  /** Ids das alternativas aprovadas (base ou por um dos aprovadores), por exercício. */
  async findAlternativeIds(
    tx: TransactionContext,
    exerciseIds: string[],
    approvers: (string | null)[],
  ): Promise<{ exerciseId: string; alternativeId: string }[]> {
    const ids = approvers.filter((approver): approver is string => approver !== null);
    return tx.exerciseAlternative.findMany({
      where: {
        exerciseId: { in: exerciseIds },
        alternative: { deletedAt: null },
        OR: [
          ...(approvers.includes(null) ? [{ approvedById: null }] : []),
          ...(ids.length > 0 ? [{ approvedById: { in: ids } }] : []),
        ],
      },
      select: { exerciseId: true, alternativeId: true },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
  }

  /** Nome repetido do mesmo dono (índice exercises_custom_name_per_owner) vira 409. */
  async create(tx: TransactionContext, exercise: NewExercise): Promise<ExerciseRow> {
    try {
      return await tx.exercise.create({
        data: { ...exercise, updatedAt: exercise.createdAt },
        include: withCatalogs,
      });
    } catch (error) {
      if (isUniqueViolation(error, 'exercises_custom_name_per_owner')) {
        throw new ExerciseNameTakenError();
      }
      throw error;
    }
  }

  async update(
    tx: TransactionContext,
    id: string,
    changes: ExerciseChanges,
    now: Date,
  ): Promise<ExerciseRow> {
    try {
      return await tx.exercise.update({
        where: { id },
        data: { ...changes, updatedAt: now },
        include: withCatalogs,
      });
    } catch (error) {
      if (isUniqueViolation(error, 'exercises_custom_name_per_owner')) {
        throw new ExerciseNameTakenError();
      }
      throw error;
    }
  }

  /** Exclusão lógica: fichas antigas continuam apontando para o exercício (RN05). */
  async archive(tx: TransactionContext, id: string, now: Date): Promise<void> {
    await tx.exercise.updateMany({ where: { id, deletedAt: null }, data: { deletedAt: now } });
  }

  /** Exercícios visíveis a quem consulta (base ou do próprio dono), dentre os ids informados. */
  findVisibleByIds(
    tx: TransactionContext,
    ids: string[],
    viewerId: string,
  ): Promise<ExerciseRow[]> {
    return tx.exercise.findMany({
      where: { id: { in: ids }, deletedAt: null, OR: [{ ownerId: null }, { ownerId: viewerId }] },
      include: withCatalogs,
    });
  }

  /**
   * Troca a lista de alternativas aprovadas por esse treinador (as da base ficam). A ordem é a
   * da lista: as linhas recebem ids em sequência (UUID v7) e o mesmo instante.
   */
  async replaceAlternatives(
    tx: TransactionContext,
    input: {
      exerciseId: string;
      approvedById: string;
      alternatives: { id: string; alternativeId: string }[];
      now: Date;
    },
  ): Promise<void> {
    await tx.exerciseAlternative.deleteMany({
      where: { exerciseId: input.exerciseId, approvedById: input.approvedById },
    });
    if (input.alternatives.length === 0) return;
    await tx.exerciseAlternative.createMany({
      data: input.alternatives.map(({ id, alternativeId }) => ({
        id,
        exerciseId: input.exerciseId,
        alternativeId,
        approvedById: input.approvedById,
        createdAt: input.now,
      })),
    });
  }

  /** Por id, inclusive arquivados: fichas antigas continuam mostrando o exercício (RN05). */
  findByIdsIncludingArchived(tx: TransactionContext, ids: string[]): Promise<ExerciseRow[]> {
    return tx.exercise.findMany({ where: { id: { in: ids } }, include: withCatalogs });
  }

  /** Exercícios base ligados aos badges de força (RN10), entre os pedidos. */
  findBadgeKeys(
    tx: TransactionContext,
    ids: string[],
  ): Promise<{ id: string; badgeKey: string | null }[]> {
    return tx.exercise.findMany({
      where: { id: { in: ids }, badgeKey: { not: null } },
      select: { id: true, badgeKey: true },
    });
  }
}
