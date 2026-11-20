import type { Invite } from '../../generated/prisma/client.js';
import type { InviteStatusView } from './invites.repository.js';

export interface InviteResponse {
  id: string;
  code: string;
  status: InviteStatusView;
  invitedEmail: string | null;
  expiresAt: Date;
  createdAt: Date;
}

/** Na criação vêm também o link e o conteúdo do QR; depois o token não existe mais em claro. */
export interface CreatedInviteResponse extends InviteResponse {
  url: string;
  qrPayload: string;
}

export function inviteStatus(invite: Invite, now: Date): InviteStatusView {
  if (invite.status === 'PENDING' && invite.expiresAt <= now) return 'EXPIRED';
  return invite.status;
}

export function toInviteResponse(invite: Invite, now: Date): InviteResponse {
  return {
    id: invite.id,
    code: invite.code,
    status: inviteStatus(invite, now),
    invitedEmail: invite.invitedEmail,
    expiresAt: invite.expiresAt,
    createdAt: invite.createdAt,
  };
}
