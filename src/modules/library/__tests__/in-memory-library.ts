import type {
  Equipment,
  ExerciseAlternative,
  MuscleGroup,
} from '../../../generated/prisma/client.js';
import type { TransactionContext } from '../../../platform/database/index.js';
import type {
  ExerciseChanges,
  ExerciseFilters,
  ExerciseRow,
  NewExercise,
} from '../exercises.repository.js';
import { ExerciseNameTakenError } from '../library.errors.js';

export const MUSCLE_GROUPS: MuscleGroup[] = [
  { key: 'CHEST', label: 'Peito', sortOrder: 0 },
  { key: 'BACK', label: 'Costas', sortOrder: 1 },
  { key: 'LEGS', label: 'Pernas', sortOrder: 2 },
];
export const EQUIPMENT: Equipment[] = [
  { key: 'BARBELL', label: 'Barra', sortOrder: 0 },
  { key: 'DUMBBELL', label: 'Halteres', sortOrder: 1 },
  { key: 'MACHINE', label: 'Máquina', sortOrder: 2 },
];

const NOW = new Date('2026-11-21T12:00:00Z');
let sequence = 0;

/** Exercício pronto para os testes; base quando `ownerId` não é informado. */
export function exercise(
  name: string,
  extra: Partial<Omit<ExerciseRow, 'muscleGroup' | 'equipment'>> = {},
): ExerciseRow {
  sequence += 1;
  const muscleGroupKey = extra.muscleGroupKey ?? 'CHEST';
  const equipmentKey = extra.equipmentKey ?? 'BARBELL';
  return {
    id: `00000000-0000-7000-9000-${String(sequence).padStart(12, '0')}`,
    ownerId: null,
    name,
    instructions: ['Posicione-se.', 'Execute com controle.'],
    videoUrl: null,
    mediaFileId: null,
    badgeKey: null,
    seedKey: null,
    createdAt: NOW,
    updatedAt: NOW,
    deletedAt: null,
    ...extra,
    muscleGroupKey,
    equipmentKey,
    muscleGroup: MUSCLE_GROUPS.find((group) => group.key === muscleGroupKey)!,
    equipment: EQUIPMENT.find((item) => item.key === equipmentKey)!,
  };
}

/** Biblioteca em memória, com o mesmo contrato dos repositórios de library. */
export class InMemoryLibrary {
  exercises: ExerciseRow[] = [];
  alternatives: ExerciseAlternative[] = [];

  readonly catalogRepository = {
    muscleGroups: (_tx: TransactionContext) => Promise.resolve([...MUSCLE_GROUPS]),
    equipment: (_tx: TransactionContext) => Promise.resolve([...EQUIPMENT]),
    muscleGroupExists: (_tx: TransactionContext, key: string) =>
      Promise.resolve(MUSCLE_GROUPS.some((group) => group.key === key)),
    equipmentExists: (_tx: TransactionContext, key: string) =>
      Promise.resolve(EQUIPMENT.some((item) => item.key === key)),
  };

  readonly exercisesRepository = {
    list: (_tx: TransactionContext, filters: ExerciseFilters): Promise<ExerciseRow[]> => {
      const search = filters.search?.toLowerCase();
      const rows = this.exercises
        .filter((row) => row.deletedAt === null)
        .filter((row) =>
          filters.scope === 'BASE'
            ? row.ownerId === null
            : filters.scope === 'CUSTOM'
              ? row.ownerId === filters.viewerId
              : row.ownerId === null || row.ownerId === filters.viewerId,
        )
        .filter((row) => !search || row.name.toLowerCase().includes(search))
        .filter((row) => !filters.muscleGroup || row.muscleGroupKey === filters.muscleGroup)
        .filter((row) => !filters.equipment || row.equipmentKey === filters.equipment)
        .filter(
          (row) =>
            !filters.after ||
            row.name > filters.after.name ||
            (row.name === filters.after.name && row.id > filters.after.id),
        )
        .sort((a, b) => (a.name === b.name ? (a.id < b.id ? -1 : 1) : a.name < b.name ? -1 : 1));
      return Promise.resolve(rows.slice(0, filters.limit + 1));
    },
    findById: (_tx: TransactionContext, id: string) =>
      Promise.resolve(
        this.exercises.find((row) => row.id === id && row.deletedAt === null) ?? null,
      ),
    findAlternatives: (
      _tx: TransactionContext,
      exerciseId: string,
      approvers: (string | null)[],
    ): Promise<ExerciseRow[]> =>
      Promise.resolve(
        this.alternatives
          .filter((link) => link.exerciseId === exerciseId && approvers.includes(link.approvedById))
          .map((link) => this.exercises.find((row) => row.id === link.alternativeId))
          .filter((row): row is ExerciseRow => row !== undefined && row.deletedAt === null),
      ),
    lastChangedAt: (_tx: TransactionContext, ids: string[]): Promise<Date | null> => {
      const times = this.exercises
        .filter((row) => ids.includes(row.id))
        .flatMap((row) => [row.updatedAt, row.deletedAt])
        .filter((d): d is Date => d instanceof Date)
        .map((d) => d.getTime());
      return Promise.resolve(times.length > 0 ? new Date(Math.max(...times)) : null);
    },
    findAlternativeIds: (
      _tx: TransactionContext,
      exerciseIds: string[],
      approvers: (string | null)[],
    ) =>
      Promise.resolve(
        this.alternatives
          .filter(
            (link) =>
              exerciseIds.includes(link.exerciseId) &&
              approvers.includes(link.approvedById) &&
              this.exercises.some((row) => row.id === link.alternativeId && row.deletedAt === null),
          )
          .map((link) => ({ exerciseId: link.exerciseId, alternativeId: link.alternativeId })),
      ),
    create: (_tx: TransactionContext, input: NewExercise): Promise<ExerciseRow> => {
      this.assertNameFree(input.ownerId, input.name);
      const row = exercise(input.name, { ...input, updatedAt: input.createdAt });
      this.exercises.push(row);
      return Promise.resolve(row);
    },
    update: (
      _tx: TransactionContext,
      id: string,
      changes: ExerciseChanges,
      now: Date,
    ): Promise<ExerciseRow> => {
      const index = this.exercises.findIndex((row) => row.id === id);
      const current = this.exercises[index]!;
      if (changes.name) this.assertNameFree(current.ownerId, changes.name, id);
      const { muscleGroup: _group, equipment: _equipment, ...fields } = current;
      const next = exercise(changes.name ?? current.name, {
        ...fields,
        ...changes,
        updatedAt: now,
      });
      this.exercises[index] = next;
      return Promise.resolve(next);
    },
    findVisibleByIds: (_tx: TransactionContext, ids: string[], viewerId: string) =>
      Promise.resolve(
        this.exercises.filter(
          (row) =>
            ids.includes(row.id) &&
            row.deletedAt === null &&
            (row.ownerId === null || row.ownerId === viewerId),
        ),
      ),
    findByIdsIncludingArchived: (_tx: TransactionContext, ids: string[]) =>
      Promise.resolve(this.exercises.filter((row) => ids.includes(row.id))),
    replaceAlternatives: (
      _tx: TransactionContext,
      input: {
        exerciseId: string;
        approvedById: string;
        alternatives: { id: string; alternativeId: string }[];
        now: Date;
      },
    ): Promise<void> => {
      this.alternatives = this.alternatives.filter(
        (link) =>
          !(link.exerciseId === input.exerciseId && link.approvedById === input.approvedById),
      );
      for (const { id, alternativeId } of input.alternatives) {
        this.alternatives.push({
          id,
          exerciseId: input.exerciseId,
          alternativeId,
          approvedById: input.approvedById,
          createdAt: input.now,
        });
      }
      return Promise.resolve();
    },
    archive: (_tx: TransactionContext, id: string, now: Date): Promise<void> => {
      const row = this.exercises.find((item) => item.id === id && item.deletedAt === null);
      if (row) row.deletedAt = now;
      return Promise.resolve();
    },
    findBadgeKeys: (_tx: TransactionContext, ids: string[]) =>
      Promise.resolve(
        this.exercises
          .filter((row) => ids.includes(row.id) && row.badgeKey !== null)
          .map((row) => ({ id: row.id, badgeKey: row.badgeKey })),
      ),
  };

  /** Imita o índice exercises_custom_name_per_owner (nome sem maiúsculas, por dono). */
  private assertNameFree(ownerId: string | null, name: string, exceptId?: string) {
    const taken = this.exercises.some(
      (row) =>
        row.ownerId === ownerId &&
        row.deletedAt === null &&
        row.id !== exceptId &&
        row.name.toLowerCase() === name.toLowerCase(),
    );
    if (taken) throw new ExerciseNameTakenError();
  }

  addAlternative(exerciseId: string, alternativeId: string, approvedById: string | null = null) {
    this.alternatives.push({
      id: `alt-${this.alternatives.length + 1}`,
      exerciseId,
      alternativeId,
      approvedById,
      createdAt: NOW,
    });
  }
}
