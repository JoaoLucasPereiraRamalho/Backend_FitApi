import { Inject, Injectable, Logger } from '@nestjs/common';
import { CLOCK, type Clock } from '../../platform/clock-and-ids/index.js';
import { UnitOfWork } from '../../platform/database/index.js';
import { PUSH_PROVIDER, type PushProvider } from '../../platform/push/index.js';
import { localMinuteOfDay } from '../../shared-kernel/time/index.js';
import { IdentityQueries } from '../identity/index.js';
import { NotificationsRepository } from './notifications.repository.js';
import { shouldNotify } from './should-notify.js';

const MESSAGE_TYPES = new Set(['TRAINER_MESSAGE', 'STUDENT_MESSAGE']);
const HIDDEN_MESSAGE = 'Você recebeu uma nova mensagem.';

export type PushResult = 'SENT' | 'SKIPPED' | 'ALREADY_HANDLED' | 'NO_DEVICE';

/**
 * Push de uma notificação já criada: confere a preferência (categoria e horário silencioso no fuso
 * do usuário), envia para os aparelhos e apaga os tokens que o provedor recusou. O conteúdo é o
 * título e o texto da notificação, que nunca carregam dado de saúde; com messagePreview desligado,
 * a mensagem do chat vai sem o texto.
 */
@Injectable()
export class PushDelivery {
  private readonly logger = new Logger(PushDelivery.name);

  constructor(
    private readonly uow: UnitOfWork,
    private readonly notifications: NotificationsRepository,
    private readonly identity: IdentityQueries,
    @Inject(PUSH_PROVIDER) private readonly push: PushProvider,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async deliver(notificationId: string): Promise<PushResult> {
    const notification = await this.uow.run((tx) =>
      this.notifications.findById(tx, notificationId),
    );
    if (!notification || notification.pushedAt) return 'ALREADY_HANDLED';
    const target = await this.identity.pushTargetOf(notification.userId);
    const now = this.clock.now();
    const decision = target
      ? shouldNotify(target.preferences, notification.type, localMinuteOfDay(now, target.timezone))
      : { push: false as const, reason: 'CATEGORY_OFF' as const };

    let result: PushResult = 'SKIPPED';
    if (target && decision.push && target.tokens.length === 0) result = 'NO_DEVICE';
    if (target && decision.push && target.tokens.length > 0) {
      const screen = screenOf(notification.target);
      const body =
        MESSAGE_TYPES.has(notification.type) && !target.preferences.messagePreview
          ? HIDDEN_MESSAGE
          : notification.body;
      const outcomes = await this.push.send(
        target.tokens.map((to) => ({
          to,
          title: notification.title,
          body,
          data: { notificationId: notification.id, ...screen },
        })),
      );
      await this.identity.removePushTokens(
        outcomes.filter((outcome) => outcome.status === 'INVALID_TOKEN').map((o) => o.token),
      );
      const failed = outcomes.filter((outcome) => outcome.status === 'FAILED');
      if (failed.length > 0) {
        this.logger.warn({ notificationId, failed: failed.length }, 'push recusada para aparelhos');
      }
      result = 'SENT';
    }
    await this.uow.run((tx) => this.notifications.markPushed(tx, notificationId, now));
    return result;
  }
}

/** A tela que o app abre ao tocar, em texto (o payload da push só aceita strings aqui). */
function screenOf(target: unknown): Record<string, string> {
  if (!target || typeof target !== 'object') return { screen: 'HOME' };
  const { screen, params } = target as { screen?: unknown; params?: unknown };
  const data: Record<string, string> = { screen: typeof screen === 'string' ? screen : 'HOME' };
  if (params && typeof params === 'object') {
    for (const [key, value] of Object.entries(params)) {
      if (typeof value === 'string') data[key] = value;
    }
  }
  return data;
}
