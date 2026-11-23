import { Injectable } from '@nestjs/common';
import type { Notification, NotificationType, Prisma } from '../../generated/prisma/client.js';
import { isUniqueViolation, type TransactionContext } from '../../platform/database/index.js';

export interface NewNotification {
  id: string;
  userId: string;
  type: NotificationType;
  title: string;
  body: string | null;
  target: Prisma.InputJsonValue;
  createdAt: Date;
  sourceEventId: string | null;
}

@Injectable()
export class NotificationsRepository {
  /**
   * Cria; se a notificação daquele evento já existe (entrega repetida do outbox), não faz nada
   * e devolve false.
   */
  async createOnce(tx: TransactionContext, notification: NewNotification): Promise<boolean> {
    try {
      await tx.notification.create({ data: notification });
      return true;
    } catch (error) {
      if (isUniqueViolation(error, 'source_event_id')) return false;
      throw error;
    }
  }

  /** Mais recentes primeiro; lê `limit + 1` para saber se há próxima página. */
  list(
    tx: TransactionContext,
    userId: string,
    options: { unread?: boolean; after?: { createdAt: Date; id: string }; limit: number },
  ): Promise<Notification[]> {
    const { unread, after, limit } = options;
    return tx.notification.findMany({
      where: {
        userId,
        ...(unread && { readAt: null }),
        ...(after && {
          OR: [
            { createdAt: { lt: after.createdAt } },
            { createdAt: after.createdAt, id: { lt: after.id } },
          ],
        }),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
    });
  }

  unreadCount(tx: TransactionContext, userId: string): Promise<number> {
    return tx.notification.count({ where: { userId, readAt: null } });
  }

  /** Marca como lidas só as do próprio usuário; `ids` ausente marca todas. */
  async markRead(
    tx: TransactionContext,
    userId: string,
    ids: string[] | 'all',
    now: Date,
  ): Promise<number> {
    const { count } = await tx.notification.updateMany({
      where: { userId, readAt: null, ...(ids !== 'all' && { id: { in: ids } }) },
      data: { readAt: now },
    });
    return count;
  }

  findById(tx: TransactionContext, id: string): Promise<Notification | null> {
    return tx.notification.findUnique({ where: { id } });
  }

  /** Marca a push como tratada só se ainda não estava; devolve se marcou agora. */
  async markPushed(tx: TransactionContext, id: string, at: Date): Promise<boolean> {
    const { count } = await tx.notification.updateMany({
      where: { id, pushedAt: null },
      data: { pushedAt: at },
    });
    return count > 0;
  }
}
