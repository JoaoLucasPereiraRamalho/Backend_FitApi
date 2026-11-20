import { z } from 'zod';

/** Parâmetro `:sessionId` de DELETE /auth/sessions/:sessionId. */
export const sessionIdSchema = z.uuid();
