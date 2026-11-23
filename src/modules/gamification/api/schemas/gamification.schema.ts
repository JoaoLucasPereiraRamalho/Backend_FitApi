import { z } from 'zod';
import { pageQuerySchema } from '../../../../shared-kernel/http/index.js';

export const studentIdSchema = z.uuid();
export const weekStartSchema = z.iso.date();
export const badgeKeySchema = z.string().min(1).max(64);

/** GET /me/gamification/weeks */
export const weeksQuerySchema = pageQuerySchema;
export type WeeksQuery = z.infer<typeof weeksQuerySchema>;

/** GET /me/badges */
export const badgesQuerySchema = z.object({
  category: z.enum(['CONSISTENCY', 'VOLUME', 'STRENGTH']).optional(),
  state: z.enum(['LOCKED', 'IN_PROGRESS', 'UNLOCKED']).optional(),
});
export type BadgesQuery = z.infer<typeof badgesQuerySchema>;

/** GET /gamification/portfolio */
export const portfolioQuerySchema = pageQuerySchema.extend({
  atRisk: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional(),
  sort: z.enum(['currentStreak', 'bestStreak', 'latestBadgeAt']).default('currentStreak'),
});
export type PortfolioQuery = z.infer<typeof portfolioQuerySchema>;
