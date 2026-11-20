import { z } from 'zod';

/** POST /auth/refresh: o mobile manda o refresh no corpo; a web manda corpo vazio e o cookie. */
export const refreshSchema = z
  .object({ refreshToken: z.string().min(1).max(256).optional() })
  .default({});

export type RefreshInput = z.infer<typeof refreshSchema>;
