import { z } from 'zod';

/** POST /invites/accept: o inviteId vem do GET /invites/resolve. */
export const acceptInviteSchema = z.object({ inviteId: z.uuid() });

export type AcceptInviteInput = z.infer<typeof acceptInviteSchema>;
