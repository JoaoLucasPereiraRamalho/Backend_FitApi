import { Injectable } from '@nestjs/common';
import type { ClientKind, LoginSession } from '../../generated/prisma/client.js';
import type { TransactionContext } from '../../platform/database/index.js';

export type SessionRevokeReason =
  'LOGOUT' | 'LOGOUT_ALL' | 'REUSE' | 'PASSWORD_RESET' | 'ACCOUNT_DELETED';

export interface NewLoginSession {
  id: string;
  userId: string;
  client: ClientKind;
  userAgent: string | null;
  now: Date;
  expiresAt: Date;
}

@Injectable()
export class LoginSessionsRepository {
  async create(tx: TransactionContext, session: NewLoginSession): Promise<void> {
    await tx.loginSession.create({
      data: {
        id: session.id,
        userId: session.userId,
        client: session.client,
        userAgent: session.userAgent,
        createdAt: session.now,
        lastUsedAt: session.now,
        expiresAt: session.expiresAt,
      },
    });
  }

  /** Sessão ainda aberta e dentro do prazo. */
  findActive(tx: TransactionContext, id: string, now: Date): Promise<LoginSession | null> {
    return tx.loginSession.findFirst({ where: { id, revokedAt: null, expiresAt: { gt: now } } });
  }

  listActive(tx: TransactionContext, userId: string, now: Date): Promise<LoginSession[]> {
    return tx.loginSession.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: now } },
      orderBy: { lastUsedAt: 'desc' },
    });
  }

  /** Uso renovado: a sessão vale por mais um período de inatividade. */
  async touch(tx: TransactionContext, id: string, now: Date, expiresAt: Date): Promise<void> {
    await tx.loginSession.update({ where: { id }, data: { lastUsedAt: now, expiresAt } });
  }

  /** Revoga uma sessão do usuário; devolve false se ela não é dele ou já estava encerrada. */
  async revoke(
    tx: TransactionContext,
    { id, userId }: { id: string; userId: string },
    reason: SessionRevokeReason,
    now: Date,
  ): Promise<boolean> {
    const { count } = await tx.loginSession.updateMany({
      where: { id, userId, revokedAt: null },
      data: { revokedAt: now, revokeReason: reason },
    });
    return count === 1;
  }

  /** Revoga todas as sessões abertas do usuário; o refresh delas deixa de valer. */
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
