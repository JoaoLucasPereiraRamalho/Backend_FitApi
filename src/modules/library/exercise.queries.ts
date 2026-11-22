import { Injectable } from '@nestjs/common';
import { UnitOfWork } from '../../platform/database/index.js';
import { FileQueries } from '../files/index.js';
import type { CatalogItem } from './exercise.mapper.js';
import { ExercisesRepository } from './exercises.repository.js';

/** Resumo do exercício para outros módulos (a ficha mostra sem uma chamada por exercício). */
export interface ExerciseCard {
  id: string;
  name: string;
  thumbnailUrl: string | null;
  muscleGroup: CatalogItem;
  equipment: CatalogItem;
  /** null = exercício base. */
  ownerId: string | null;
  archived: boolean;
}

/** Consultas da biblioteca para outros módulos (API pública, via index.ts). */
@Injectable()
export class ExerciseQueries {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly exercises: ExercisesRepository,
    private readonly files: FileQueries,
  ) {}

  /** Exercícios por id, inclusive arquivados; quem chama decide a visibilidade. */
  async cards(ids: string[]): Promise<Map<string, ExerciseCard>> {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return new Map();
    const rows = await this.uow.run((tx) => this.exercises.findByIdsIncludingArchived(tx, unique));
    const media = await this.files.signedMedia(
      rows.flatMap((row) => (row.mediaFileId ? [row.mediaFileId] : [])),
    );
    return new Map(
      rows.map((row) => {
        const file = row.mediaFileId ? media.get(row.mediaFileId) : undefined;
        return [
          row.id,
          {
            id: row.id,
            name: row.name,
            thumbnailUrl: file?.contentType.startsWith('image/') ? file.url : null,
            muscleGroup: { key: row.muscleGroup.key, label: row.muscleGroup.label },
            equipment: { key: row.equipment.key, label: row.equipment.label },
            ownerId: row.ownerId,
            archived: row.deletedAt !== null,
          },
        ];
      }),
    );
  }

  /** badgeKey dos exercícios base de força (RN10); exercício sem badgeKey não aparece. */
  async badgeKeys(exerciseIds: string[]): Promise<Map<string, string>> {
    const unique = [...new Set(exerciseIds)];
    if (unique.length === 0) return new Map();
    const rows = await this.uow.run((tx) => this.exercises.findBadgeKeys(tx, unique));
    return new Map(rows.flatMap((row) => (row.badgeKey ? [[row.id, row.badgeKey]] : [])));
  }

  /**
   * Alternativas aprovadas por exercício: as da base e as de quem prescreveu (o treinador, ou o
   * próprio aluno autônomo). É a lista que vale para a troca durante o treino.
   */
  async alternativeIds(exerciseIds: string[], approverId: string): Promise<Map<string, string[]>> {
    const unique = [...new Set(exerciseIds)];
    const result = new Map<string, string[]>(unique.map((id) => [id, []]));
    if (unique.length === 0) return result;
    const rows = await this.uow.run((tx) =>
      this.exercises.findAlternativeIds(tx, unique, [null, approverId]),
    );
    for (const row of rows) result.get(row.exerciseId)?.push(row.alternativeId);
    return result;
  }

  /** Quando algum destes exercícios mudou pela última vez (o app rebaixa o treino). */
  lastChangedAt(ids: string[]): Promise<Date | null> {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return Promise.resolve(null);
    return this.uow.run((tx) => this.exercises.lastChangedAt(tx, unique));
  }
}
