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
