import { z } from 'zod';
import { pageQuerySchema } from '../../../shared-kernel/http/index.js';

/** GET /students */
export const listStudentsQuerySchema = pageQuerySchema.extend({
  search: z.string().trim().max(100).optional(),
  status: z.enum(['ACTIVE', 'ALERT', 'INACTIVE']).optional(),
  sort: z.enum(['name', 'lastAccessAt', 'lastWorkoutAt', 'status']).default('name'),
});

export type ListStudentsQuery = z.infer<typeof listStudentsQuerySchema>;
