import { z } from 'zod';

/** GET /me/progress e /students/{id}/progress */
export const progressQuerySchema = z.object({
  metric: z.enum(['VOLUME', 'LOAD', 'ONE_RM']).default('VOLUME'),
  period: z.enum(['4W', '3M', '6M', 'ALL']).default('4W'),
  exerciseId: z.uuid().optional(),
  muscleGroup: z.string().min(1).max(40).optional(),
});

/** :studentId */
export const studentIdSchema = z.uuid();

export type ProgressQuery = z.infer<typeof progressQuerySchema>;
