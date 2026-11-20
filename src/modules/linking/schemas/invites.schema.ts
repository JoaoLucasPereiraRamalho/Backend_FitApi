import { z } from 'zod';
import { pageQuerySchema } from '../../../shared-kernel/http/index.js';

/** POST /invites: o e-mail é opcional; sem ele o treinador compartilha link ou código. */
export const createInviteSchema = z.object({ email: z.email().max(254).optional() }).default({});

/** GET /invites */
export const listInvitesQuerySchema = pageQuerySchema.extend({
  status: z.enum(['PENDING', 'USED', 'EXPIRED', 'REVOKED']).optional(),
});

/** :inviteId */
export const inviteIdSchema = z.uuid();

export type CreateInviteInput = z.infer<typeof createInviteSchema>;
export type ListInvitesQuery = z.infer<typeof listInvitesQuerySchema>;
