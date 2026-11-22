import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import type { Notification } from '../../generated/prisma/client.js';
import { CLOCK, type Clock } from '../../platform/clock-and-ids/index.js';
import { UnitOfWork } from '../../platform/database/index.js';
import type { AuthenticatedUser } from '../../shared-kernel/auth/index.js';
import { buildPage, decodeCursor, type PageEnvelope } from '../../shared-kernel/http/index.js';
import { NotificationsRepository } from './notifications.repository.js';
import type { ListNotificationsQuery, MarkReadInput } from './schemas/notifications.schema.js';

export interface NotificationResponse {
  id: string;
  type: Notification['type'];
  title: string;
  body: string | null;
  createdAt: string;
  readAt: string | null;
  target: { screen: string; params: Record<string, string> };
}

const cursorSchema = z.object({ createdAt: z.iso.datetime(), id: z.uuid() });
const targetSchema = z
  .object({ screen: z.string(), params: z.record(z.string(), z.string()).default({}) })
  .catch({ screen: 'HOME', params: {} });

function toResponse(row: Notification): NotificationResponse {
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    body: row.body,
    createdAt: row.createdAt.toISOString(),
    readAt: row.readAt?.toISOString() ?? null,
    target: targetSchema.parse(row.target),
  };
}

/** O sino do app e do painel: lista, contador e marcar como lida. */
@Injectable()
export class NotificationsService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly notifications: NotificationsRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async list(
    user: AuthenticatedUser,
    query: ListNotificationsQuery,
  ): Promise<PageEnvelope<NotificationResponse>> {
    const after = query.cursor ? decodeCursor(query.cursor, cursorSchema) : undefined;
    const rows = await this.uow.run((tx) =>
      this.notifications.list(tx, user.id, {
        unread: query.unread,
        after: after && { createdAt: new Date(after.createdAt), id: after.id },
        limit: query.limit,
      }),
    );
    return buildPage(rows, query.limit, toResponse, (row) => ({
      createdAt: row.createdAt.toISOString(),
      id: row.id,
    }));
  }

  async unreadCount(user: AuthenticatedUser): Promise<{ unread: number }> {
    return { unread: await this.uow.run((tx) => this.notifications.unreadCount(tx, user.id)) };
  }

  async markRead(user: AuthenticatedUser, input: MarkReadInput): Promise<{ marked: number }> {
    const ids = 'all' in input ? 'all' : input.ids;
    const marked = await this.uow.run((tx) =>
      this.notifications.markRead(tx, user.id, ids, this.clock.now()),
    );
    return { marked };
  }
}
