import { z } from 'zod';

/** GET /sessions/timeline */
export const timelineQuerySchema = z.object({
  studentId: z.uuid().optional(),
  cursor: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type TimelineQuery = z.infer<typeof timelineQuerySchema>;
