import type { Notification } from '../../../generated/prisma/client.js';
import type { TransactionContext } from '../../../platform/database/index.js';
import type { NewNotification } from '../notifications.repository.js';

/** Tabela notifications em memória, com o índice único de source_event_id. */
export class InMemoryNotifications {
  rows: Notification[] = [];

  readonly repository = {
    findById: (_tx: TransactionContext, id: string) =>
      Promise.resolve(this.rows.find((row) => row.id === id) ?? null),
    markPushed: (_tx: TransactionContext, id: string, at: Date) => {
      const row = this.rows.find((item) => item.id === id);
      if (!row || row.pushedAt) return Promise.resolve(false);
      row.pushedAt = at;
      return Promise.resolve(true);
    },
    createOnce: (_tx: TransactionContext, notification: NewNotification): Promise<boolean> => {
      if (
        notification.sourceEventId &&
        this.rows.some((row) => row.sourceEventId === notification.sourceEventId)
      ) {
        return Promise.resolve(false);
      }
      this.rows.push({
        ...notification,
        target: notification.target as Notification['target'],
        readAt: null,
        pushedAt: null,
      });
      return Promise.resolve(true);
    },
    list: (
      _tx: TransactionContext,
      userId: string,
      options: { unread?: boolean; after?: { createdAt: Date; id: string }; limit: number },
    ) =>
      Promise.resolve(
        this.rows
          .filter((row) => row.userId === userId && (!options.unread || row.readAt === null))
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1))
          .filter(
            (row) =>
              !options.after ||
              row.createdAt < options.after.createdAt ||
              (row.createdAt.getTime() === options.after.createdAt.getTime() &&
                row.id < options.after.id),
          )
          .slice(0, options.limit + 1),
      ),
    unreadCount: (_tx: TransactionContext, userId: string) =>
      Promise.resolve(
        this.rows.filter((row) => row.userId === userId && row.readAt === null).length,
      ),
    markRead: (_tx: TransactionContext, userId: string, ids: string[] | 'all', now: Date) => {
      let count = 0;
      for (const row of this.rows) {
        if (
          row.userId === userId &&
          row.readAt === null &&
          (ids === 'all' || ids.includes(row.id))
        ) {
          row.readAt = now;
          count += 1;
        }
      }
      return Promise.resolve(count);
    },
  };
}
