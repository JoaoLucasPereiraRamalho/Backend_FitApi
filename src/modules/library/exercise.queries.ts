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
}
