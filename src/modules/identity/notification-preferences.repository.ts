import { Injectable } from '@nestjs/common';
import type { NotificationPreference } from '../../generated/prisma/client.js';
import type { TransactionContext } from '../../platform/database/index.js';

@Injectable()
export class NotificationPreferencesRepository {
  find(tx: TransactionContext, userId: string): Promise<NotificationPreference | null> {
    return tx.notificationPreference.findUnique({ where: { userId } });
  }

  findMany(tx: TransactionContext, userIds: string[]): Promise<NotificationPreference[]> {
    return tx.notificationPreference.findMany({ where: { userId: { in: userIds } } });
  }

  save(tx: TransactionContext, row: NotificationPreference): Promise<NotificationPreference> {
    const { userId, ...values } = row;
    return tx.notificationPreference.upsert({
      where: { userId },
      create: row,
      update: values,
    });
  }

  /** Quem tem lembrete de treino ligado, em ordem de id, depois de `after`. */
  withReminder(
    tx: TransactionContext,
    after: string | null,
    limit: number,
  ): Promise<(NotificationPreference & { user: { timezone: string } })[]> {
    return tx.notificationPreference.findMany({
      where: {
        workoutReminder: true,
        reminderTime: { not: null },
        user: { role: 'STUDENT', deletedAt: null },
        ...(after && { userId: { gt: after } }),
      },
      include: { user: { select: { timezone: true } } },
      orderBy: { userId: 'asc' },
      take: limit,
    });
  }

  /** Marca o lembrete do dia só se ainda não foi enviado; devolve se marcou agora. */
  async markReminderSent(
    tx: TransactionContext,
    userId: string,
    localDate: Date,
  ): Promise<boolean> {
    const { count } = await tx.notificationPreference.updateMany({
      where: {
        userId,
        OR: [{ reminderSentOn: null }, { reminderSentOn: { lt: localDate } }],
      },
      data: { reminderSentOn: localDate },
    });
    return count > 0;
  }
}
