import type { Invite } from '../../../generated/prisma/client.js';
import type { TransactionContext } from '../../../platform/database/index.js';
import type { InvitePosition, InviteStatusView, NewInvite } from '../invites.repository.js';

/** Tabela de convites em memória com o mesmo contrato do InvitesRepository. */
export class InMemoryInvites {
  rows: Invite[] = [];

  readonly repository = {
    create: (_tx: TransactionContext, invite: NewInvite): Promise<Invite> => {
      const row: Invite = {
        ...invite,
        status: 'PENDING',
        usedAt: null,
        usedById: null,
        revokedAt: null,
      };
      this.rows.push(row);
      return Promise.resolve(row);
    },
    codeExists: (_tx: TransactionContext, code: string): Promise<boolean> =>
      Promise.resolve(this.rows.some((row) => row.code === code)),
    list: (
      _tx: TransactionContext,
      trainerId: string,
      options: { status?: InviteStatusView; after?: InvitePosition; limit: number; now: Date },
    ): Promise<Invite[]> => {
      const { status, after, limit, now } = options;
      const matches = (row: Invite) => {
        if (status === 'PENDING') return row.status === 'PENDING' && row.expiresAt > now;
        if (status === 'EXPIRED') return row.status === 'PENDING' && row.expiresAt <= now;
        return status ? row.status === status : true;
      };
      const isAfter = (row: Invite) =>
        !after ||
        row.createdAt < after.createdAt ||
        (row.createdAt.getTime() === after.createdAt.getTime() && row.id < after.id);
      return Promise.resolve(
        this.rows
          .filter((row) => row.trainerId === trainerId && matches(row) && isAfter(row))
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id))
          .slice(0, limit + 1),
      );
    },
    findOwned: (_tx: TransactionContext, id: string, trainerId: string): Promise<Invite | null> =>
      Promise.resolve(
        this.rows.find((row) => row.id === id && row.trainerId === trainerId) ?? null,
      ),
    findByTokenHash: (_tx: TransactionContext, tokenHash: string): Promise<Invite | null> =>
      Promise.resolve(this.rows.find((row) => row.tokenHash === tokenHash) ?? null),
    findById: (_tx: TransactionContext, id: string): Promise<Invite | null> =>
      Promise.resolve(this.rows.find((row) => row.id === id) ?? null),
    claim: (
      _tx: TransactionContext,
      id: string,
      studentId: string,
      now: Date,
    ): Promise<boolean> => {
      const row = this.rows.find(
        (invite) => invite.id === id && invite.status === 'PENDING' && invite.expiresAt > now,
      );
      if (!row) return Promise.resolve(false);
      Object.assign(row, { status: 'USED', usedAt: now, usedById: studentId });
      return Promise.resolve(true);
    },
    findByCode: (_tx: TransactionContext, code: string): Promise<Invite | null> =>
      Promise.resolve(this.rows.find((row) => row.code === code) ?? null),
    revoke: (_tx: TransactionContext, id: string, now: Date): Promise<boolean> => {
      const row = this.rows.find((invite) => invite.id === id && invite.status === 'PENDING');
      if (!row) return Promise.resolve(false);
      Object.assign(row, { status: 'REVOKED', revokedAt: now });
      return Promise.resolve(true);
    },
  };

  /** Marca como usado, como o aceite (FT-13) fará. */
  markUsed(id: string, studentId: string, now: Date): void {
    const row = this.rows.find((invite) => invite.id === id);
    if (row) Object.assign(row, { status: 'USED', usedAt: now, usedById: studentId });
  }
}
