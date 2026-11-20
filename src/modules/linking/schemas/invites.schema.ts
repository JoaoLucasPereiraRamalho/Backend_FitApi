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

/** GET /invites/resolve: exatamente um entre o token do link e o código digitado. */
export const resolveInviteQuerySchema = z
  .object({
    token: z.string().min(1).max(128).optional(),
    code: z.string().min(1).max(32).optional(),
  })
  .refine((query) => (query.token === undefined) !== (query.code === undefined), {
    message: 'Informe token ou code (um dos dois).',
    path: ['token'],
  });

export type ResolveInviteQuery = z.infer<typeof resolveInviteQuerySchema>;
