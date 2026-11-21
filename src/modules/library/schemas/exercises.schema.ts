import { z } from 'zod';
import { pageQuerySchema } from '../../../shared-kernel/http/index.js';

const catalogKey = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z][A-Z0-9_]*$/, 'Chave de catálogo inválida.');

/** GET /exercises */
export const listExercisesQuerySchema = pageQuerySchema.extend({
  search: z.string().trim().max(100).optional(),
  muscleGroup: catalogKey.optional(),
  equipment: catalogKey.optional(),
  scope: z.enum(['BASE', 'CUSTOM', 'ALL']).default('ALL'),
});

/** :exerciseId */
export const exerciseIdSchema = z.uuid();

export type ListExercisesQuery = z.infer<typeof listExercisesQuerySchema>;

/** Link de vídeo externo aceito: YouTube ou Vimeo, por https (API.md, seção 5). */
const videoUrl = z.url({ protocol: /^https$/ }).refine((value) => {
  const host = new URL(value).hostname.replace(/^www\./, '').replace(/^m\./, '');
  return ['youtube.com', 'youtu.be', 'vimeo.com', 'player.vimeo.com'].includes(host);
}, 'Use um link do YouTube ou do Vimeo.');

const exerciseFields = {
  name: z.string().trim().min(2).max(120),
  muscleGroupKey: catalogKey,
  equipmentKey: catalogKey,
  instructions: z.array(z.string().trim().min(1).max(500)).max(20),
  videoUrl: videoUrl.nullable(),
  mediaFileId: z.uuid().nullable(),
};

/**
 * POST /exercises. Objeto estrito: campo desconhecido (como `badgeKey`, que só existe em
 * exercício base, RN10) é recusado com 422.
 */
export const createExerciseSchema = z.strictObject({
  ...exerciseFields,
  instructions: exerciseFields.instructions.default([]),
  videoUrl: exerciseFields.videoUrl.optional(),
  mediaFileId: exerciseFields.mediaFileId.optional(),
});

/** PATCH /exercises/:id: só o que mudou; `null` remove vídeo ou mídia. */
export const updateExerciseSchema = z
  .strictObject({
    name: exerciseFields.name.optional(),
    muscleGroupKey: exerciseFields.muscleGroupKey.optional(),
    equipmentKey: exerciseFields.equipmentKey.optional(),
    instructions: exerciseFields.instructions.optional(),
    videoUrl: exerciseFields.videoUrl.optional(),
    mediaFileId: exerciseFields.mediaFileId.optional(),
  })
  .refine((body) => Object.keys(body).length > 0, { message: 'Informe ao menos um campo.' });

export type CreateExerciseInput = z.infer<typeof createExerciseSchema>;
export type UpdateExerciseInput = z.infer<typeof updateExerciseSchema>;

/** PUT /exercises/:id/alternatives: lista ordenada, sem repetição. */
export const setAlternativesSchema = z.object({
  exerciseIds: z
    .array(z.uuid())
    .max(10)
    .refine((ids) => new Set(ids).size === ids.length, 'Não repita exercícios na lista.'),
});

export type SetAlternativesInput = z.infer<typeof setAlternativesSchema>;
