import { z } from 'zod';

/** GET /me/workouts */
export const listWorkoutsQuerySchema = z.object({
  search: z.string().max(100).optional(),
});

/** :prescribedSessionId */
export const prescribedSessionIdSchema = z.uuid();

export type ListWorkoutsQuery = z.infer<typeof listWorkoutsQuerySchema>;
