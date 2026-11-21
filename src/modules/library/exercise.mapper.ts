import type { SignedMedia } from '../files/index.js';
import type { ExerciseRow } from './exercises.repository.js';

export interface CatalogItem {
  key: string;
  label: string;
}

export interface ExerciseSummary {
  id: string;
  name: string;
  muscleGroup: CatalogItem;
  equipment: CatalogItem;
  scope: 'BASE' | 'CUSTOM';
}

export interface ExerciseResponse extends ExerciseSummary {
  thumbnailUrl: string | null;
  videoUrl: string | null;
  mediaUrl: string | null;
  mediaType: string | null;
  instructions: string[];
  badgeKey: string | null;
  /** Em ficha ativa: só a prescrição sabe; liga na Sprint 4 (porta ExerciseUsage). */
  inUse: boolean;
}

export interface ExerciseDetailResponse extends ExerciseResponse {
  alternatives: ExerciseSummary[];
}

export function toExerciseSummary(row: ExerciseRow): ExerciseSummary {
  return {
    id: row.id,
    name: row.name,
    muscleGroup: { key: row.muscleGroup.key, label: row.muscleGroup.label },
    equipment: { key: row.equipment.key, label: row.equipment.label },
    scope: row.ownerId === null ? 'BASE' : 'CUSTOM',
  };
}

export function toExerciseResponse(
  row: ExerciseRow,
  media: SignedMedia | undefined,
  inUse = false,
): ExerciseResponse {
  return {
    ...toExerciseSummary(row),
    thumbnailUrl: media?.contentType.startsWith('image/') ? media.url : null,
    videoUrl: row.videoUrl,
    mediaUrl: media?.url ?? null,
    mediaType: media?.contentType ?? null,
    instructions: row.instructions,
    badgeKey: row.badgeKey,
    inUse,
  };
}
