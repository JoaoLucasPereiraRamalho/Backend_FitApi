import { z } from 'zod';

/** POST /auth/refresh (mobile). */
export const refreshSchema = z.object({ refreshToken: z.string().min(1).max(256) });

export type RefreshInput = z.infer<typeof refreshSchema>;
