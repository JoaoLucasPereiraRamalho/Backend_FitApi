import { Inject, Injectable } from '@nestjs/common';
import type { NotificationType } from '../../generated/prisma/client.js';
import {
  CLOCK,
  ID_GENERATOR,
  type Clock,
  type IdGenerator,
} from '../../platform/clock-and-ids/index.js';
import { UnitOfWork } from '../../platform/database/index.js';
import { OutboxWriter } from '../../platform/outbox/index.js';
import { NOTIFICATION_CREATED, type NotificationCreatedPayload } from './events.js';
import { NotificationsRepository } from './notifications.repository.js';

export interface NotifyCommand {
  userId: string;
  type: NotificationType;
  title: string;
  body?: string | null;
  /** Tela que o app abre ao tocar: `{ screen, params }`. */
  target: { screen: string; params?: Record<string, string> };
  /** Evento que originou: a mesma entrega duas vezes cria uma notificação só. */
  sourceEventId?: string;
  /** false: só dentro do app (ex.: o destinatário já viu pelo WebSocket). Padrão: true. */
  push?: boolean;
}

/**
 * Interface pública para outros módulos e para os consumidores de eventos pedirem notificação
 * (ESTRUTURA.md: "Quem envia a push? notifications"). Cria a notificação do app e pede a push
 * (PushDelivery), que respeita as preferências do usuário.
 */
@Injectable()
export class Notifier {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly notifications: NotificationsRepository,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(ID_GENERATOR) private readonly ids: IdGenerator,
    private readonly outbox: OutboxWriter,
  ) {}

  /** Devolve false quando o evento já tinha gerado a notificação. */
  notify(command: NotifyCommand): Promise<boolean> {
    const id = this.ids.next();
    return this.uow.run(async (tx) => {
      const created = await this.notifications.createOnce(tx, {
        id,
        userId: command.userId,
        type: command.type,
        title: command.title,
        body: command.body ?? null,
        target: {
          screen: command.target.screen,
          params: command.target.params ?? {},
        },
        createdAt: this.clock.now(),
        sourceEventId: command.sourceEventId ?? null,
      });
      // A push sai depois do commit, pelo outbox: falha do provedor tenta de novo sem duplicar a
      // notificação do app.
      if (created) {
        if (command.push !== false) {
          const payload: NotificationCreatedPayload = {
            notificationId: id,
            userId: command.userId,
            type: command.type,
          };
          await this.outbox.append(tx, { type: NOTIFICATION_CREATED, payload });
        }
      }
      return created;
    });
  }

  /** Não lidas do usuário (para o pull do app). */
  unreadCountOf(userId: string): Promise<number> {
    return this.uow.run((tx) => this.notifications.unreadCount(tx, userId));
  }
}
