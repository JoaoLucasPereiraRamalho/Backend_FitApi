import { Module } from '@nestjs/common';
import { z } from 'zod';
import {
  BADGE_UNLOCKED,
  STREAK_AT_RISK,
  WEEK_CLOSED,
  recalculateOnLateSync,
  recalculateOnSessionCorrected,
  recalculateOnSessionFinished,
} from './modules/gamification/index.js';
import {
  NOTIFICATION_CREATED,
  NotificationsModule,
  Notifier,
  PushDelivery,
} from './modules/notifications/index.js';
import { MESOCYCLE_ACTIVATED } from './modules/prescription/index.js';
import {
  OUTBOX_HANDLERS,
  OutboxDispatcher,
  OutboxDispatchJob,
  type OutboxHandler,
} from './platform/outbox/index.js';
import { JOB_SENDER, type JobSender } from './platform/queue/index.js';

const mesocycleActivated = z.object({ mesocycleId: z.uuid(), studentId: z.uuid() });

/** MesocycleActivated → aviso "novo treino" para o aluno (no app; push na Sprint 8). */
export function newWorkoutNotice(notifier: Notifier): OutboxHandler {
  return {
    eventType: MESOCYCLE_ACTIVATED,
    async handle(event) {
      const payload = mesocycleActivated.parse(event.payload);
      await notifier.notify({
        userId: payload.studentId,
        type: 'NEW_MESOCYCLE',
        title: 'Novo treino disponível',
        body: 'Seu treinador ativou uma nova ficha para você.',
        target: { screen: 'WORKOUTS', params: { mesocycleId: payload.mesocycleId } },
        sourceEventId: event.id,
      });
    },
  };
}

const badgeUnlocked = z.object({
  studentId: z.uuid(),
  badgeKey: z.string(),
  badgeName: z.string(),
});

/** BadgeUnlocked → aviso de conquista para o aluno (no app; push na Sprint 8). */
export function badgeUnlockedNotice(notifier: Notifier): OutboxHandler {
  return {
    eventType: BADGE_UNLOCKED,
    async handle(event) {
      const payload = badgeUnlocked.parse(event.payload);
      await notifier.notify({
        userId: payload.studentId,
        type: 'BADGE_UNLOCKED',
        title: 'Nova conquista',
        body: `Você desbloqueou o badge ${payload.badgeName}.`,
        target: { screen: 'ACHIEVEMENTS', params: { badgeKey: payload.badgeKey } },
        sourceEventId: event.id,
      });
    },
  };
}

const weekClosed = z.object({ studentId: z.uuid(), brokenStreak: z.number().int() });

/** WeekClosed com sequência perdida → aviso para o aluno recomeçar (no app; push na Sprint 8). */
export function streakBrokenNotice(notifier: Notifier): OutboxHandler {
  return {
    eventType: WEEK_CLOSED,
    async handle(event) {
      const payload = weekClosed.parse(event.payload);
      if (payload.brokenStreak <= 0) return;
      await notifier.notify({
        userId: payload.studentId,
        type: 'STREAK_BROKEN',
        title: 'Sua sequência terminou',
        body: `Você chegou a ${payload.brokenStreak} semana(s) seguidas. Que tal começar outra hoje?`,
        target: { screen: 'ACHIEVEMENTS', params: {} },
        sourceEventId: event.id,
      });
    },
  };
}

const streakAtRiskEvent = z.object({ studentId: z.uuid(), missingDays: z.number().int() });

/** StreakAtRisk → lembrete de treinar hoje (no app; push na Sprint 8). */
export function streakAtRiskNotice(notifier: Notifier): OutboxHandler {
  return {
    eventType: STREAK_AT_RISK,
    async handle(event) {
      const payload = streakAtRiskEvent.parse(event.payload);
      await notifier.notify({
        userId: payload.studentId,
        type: 'STREAK_AT_RISK',
        title: 'Sua sequência está em risco',
        body:
          payload.missingDays === 1
            ? 'Falta 1 treino para fechar a semana. Treine hoje para manter a sequência.'
            : `Faltam ${payload.missingDays} treinos para fechar a semana. Treine hoje para manter a sequência.`,
        target: { screen: 'ACHIEVEMENTS', params: {} },
        sourceEventId: event.id,
      });
    },
  };
}

const notificationCreated = z.object({ notificationId: z.uuid() });

/** NotificationCreated → push para os aparelhos do usuário, se as preferências deixarem. */
export function pushOnNotificationCreated(delivery: PushDelivery): OutboxHandler {
  return {
    eventType: NOTIFICATION_CREATED,
    async handle(event) {
      await delivery.deliver(notificationCreated.parse(event.payload).notificationId);
    },
  };
}

/**
 * Quem consome cada evento de domínio (ESTRUTURA.md, "Eventos entre módulos"). Fica na
 * composição porque liga módulos que não se importam: prescription publica, notifications avisa;
 * execution publica, gamification recalcula no worker.
 */
@Module({
  imports: [NotificationsModule],
  providers: [
    {
      provide: OUTBOX_HANDLERS,
      inject: [Notifier, JOB_SENDER, PushDelivery],
      useFactory: (
        notifier: Notifier,
        jobs: JobSender,
        delivery: PushDelivery,
      ): OutboxHandler[] => [
        pushOnNotificationCreated(delivery),
        newWorkoutNotice(notifier),
        recalculateOnSessionFinished(jobs),
        recalculateOnSessionCorrected(jobs),
        recalculateOnLateSync(jobs),
        badgeUnlockedNotice(notifier),
        streakBrokenNotice(notifier),
        streakAtRiskNotice(notifier),
      ],
    },
    OutboxDispatcher,
    OutboxDispatchJob,
  ],
  exports: [OutboxDispatchJob],
})
export class EventHandlersModule {}
