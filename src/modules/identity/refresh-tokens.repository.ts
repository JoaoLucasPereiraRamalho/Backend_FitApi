import { Injectable } from '@nestjs/common';
import type { TransactionContext } from '../../platform/database/index.js';

export interface StoredRefreshToken {
  id: string;
  sessionId: string;
  userId: string;
  expiresAt: Date;
  usedAt: Date | null;
}

@Injectable()
export class RefreshTokensRepository {
  async create(
    tx: TransactionContext,
    token: { id: string; sessionId: string; tokenHash: string; now: Date; expiresAt: Date },
  ): Promise<void> {
    await tx.refreshToken.create({
      data: {
        id: token.id,
        sessionId: token.sessionId,
        tokenHash: token.tokenHash,
        createdAt: token.now,
        expiresAt: token.expiresAt,
      },
    });
  }

  async findByHash(tx: TransactionContext, tokenHash: string): Promise<StoredRefreshToken | null> {
    const row = await tx.refreshToken.findUnique({
      where: { tokenHash },
      include: { session: { select: { userId: true } } },
    });
    return row
      ? {
          id: row.id,
          sessionId: row.sessionId,
          userId: row.session.userId,
          expiresAt: row.expiresAt,
          usedAt: row.usedAt,
        }
      : null;
  }

  /**
   * Marca o refresh como usado se ninguém o usou antes. Condicional e atômico: de duas
   * renovações com o mesmo refresh, só uma passa; a outra é tratada como reuso.
   */
  async consume(tx: TransactionContext, id: string, now: Date): Promise<boolean> {
    const { count } = await tx.refreshToken.updateMany({
      where: { id, usedAt: null },
      data: { usedAt: now },
    });
    return count === 1;
  }
}
