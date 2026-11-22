import { z } from 'zod';

/** GET /me/sessions: dia local AAAA-MM-DD (fuso do aluno) e cursor opaco. */
export const listSessionsQuerySchema = z.object({
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  cursor: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

/** :sessionId */
export const sessionIdSchema = z.uuid();

export type ListSessionsQuery = z.infer<typeof listSessionsQuerySchema>;
