import { Injectable } from '@nestjs/common';
import type { TransactionContext } from '../../platform/database/index.js';

export type SessionRevokeReason = 'PASSWORD_RESET';

@Injectable()
export class LoginSessionsRepository {
  /** Revoga todas as sessões abertas do usuário; o refresh delas deixa de valer (FT-10). */
  async revokeAll(
    tx: TransactionContext,
    userId: string,
    reason: SessionRevokeReason,
    now: Date,
  ): Promise<number> {
    const { count } = await tx.loginSession.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: now, revokeReason: reason },
    });
    return count;
  }
}
