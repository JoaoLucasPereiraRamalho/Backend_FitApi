import { Inject, Injectable } from '@nestjs/common';
import type { NotificationType } from '../../generated/prisma/client.js';
import {
  CLOCK,
  ID_GENERATOR,
  type Clock,
  type IdGenerator,
} from '../../platform/clock-and-ids/index.js';
import { UnitOfWork } from '../../platform/database/index.js';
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
}

/**
 * Interface pública para outros módulos e para os consumidores de eventos pedirem notificação
 * (ESTRUTURA.md: "Quem envia a push? notifications"). Por enquanto, só dentro do app; a push
 * entra na Sprint 8.
 */
@Injectable()
export class Notifier {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly notifications: NotificationsRepository,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(ID_GENERATOR) private readonly ids: IdGenerator,
  ) {}

  /** Devolve false quando o evento já tinha gerado a notificação. */
  notify(command: NotifyCommand): Promise<boolean> {
    return this.uow.run((tx) =>
      this.notifications.createOnce(tx, {
        id: this.ids.next(),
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
      }),
    );
  }

  /** Não lidas do usuário (para o pull do app). */
  unreadCountOf(userId: string): Promise<number> {
    return this.uow.run((tx) => this.notifications.unreadCount(tx, userId));
  }
}
