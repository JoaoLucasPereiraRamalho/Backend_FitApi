import { Injectable } from '@nestjs/common';
import type { UserTokenPurpose } from '../../generated/prisma/client.js';
import type { TransactionContext } from '../../platform/database/index.js';

export interface NewUserToken {
  id: string;
  userId: string;
  purpose: UserTokenPurpose;
  tokenHash: string;
  createdAt: Date;
  expiresAt: Date;
}

@Injectable()
export class UserTokensRepository {
  async create(tx: TransactionContext, token: NewUserToken): Promise<void> {
    await tx.userToken.create({ data: token });
  }

  /** Marca como usados os tokens ainda válidos da mesma finalidade: só o link mais novo vale. */
  async invalidateActive(
    tx: TransactionContext,
    userId: string,
    purpose: UserTokenPurpose,
    now: Date,
  ): Promise<void> {
    await tx.userToken.updateMany({
      where: { userId, purpose, usedAt: null },
      data: { usedAt: now },
    });
  }

  /**
   * Consome o token se ele existe, é da finalidade, não venceu e não foi usado. A troca de
   * `usedAt` é condicional e atômica: dois cliques no mesmo link não passam os dois.
   * Devolve o dono do token, ou null.
   */
  async consume(
    tx: TransactionContext,
    tokenHash: string,
    purpose: UserTokenPurpose,
    now: Date,
  ): Promise<string | null> {
    const token = await tx.userToken.findUnique({
      where: { tokenHash },
      select: { id: true, userId: true, purpose: true },
    });
    if (!token || token.purpose !== purpose) return null;
    const { count } = await tx.userToken.updateMany({
      where: { id: token.id, usedAt: null, expiresAt: { gt: now } },
      data: { usedAt: now },
    });
    return count === 1 ? token.userId : null;
  }
}
