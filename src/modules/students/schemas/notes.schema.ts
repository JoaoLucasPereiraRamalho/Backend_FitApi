import { z } from 'zod';

/** POST e PATCH /students/:id/notes */
export const noteBodySchema = z.object({ content: z.string().trim().min(1).max(5000) });

/** :noteId */
export const noteIdSchema = z.uuid();

export type NoteBody = z.infer<typeof noteBodySchema>;
