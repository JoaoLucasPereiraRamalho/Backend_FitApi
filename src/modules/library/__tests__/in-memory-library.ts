import type {
  Equipment,
  ExerciseAlternative,
  MuscleGroup,
} from '../../../generated/prisma/client.js';
import type { TransactionContext } from '../../../platform/database/index.js';
import type { ExerciseFilters, ExerciseRow } from '../exercises.repository.js';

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
  };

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
