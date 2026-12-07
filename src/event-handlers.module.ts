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
import { exportOnRequest, IdentityModule, IdentityQueries } from './modules/identity/index.js';
import { ExerciseQueries, LibraryModule } from './modules/library/index.js';
import { MESSAGE_CREATED, MessagingModule, MessagingService } from './modules/messaging/index.js';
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
import { VIDEO_REVIEWED, VIDEO_SUBMITTED } from './modules/videos/index.js';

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

const messageCreated = z.object({
  messageId: z.uuid(),
  conversationId: z.uuid(),
  recipientId: z.uuid(),
  recipientOnline: z.boolean().default(false),
});
const PREVIEW_LENGTH = 140;

/**
 * MessageCreated → notificação para o destinatário; push só se ele não estava conectado (quem está
 * com o app ou o painel aberto já recebeu pelo WebSocket). O texto completo não vai na push quando
 * o destinatário desliga a prévia (PushDelivery).
 */
export function newMessageNotice(notifier: Notifier, messaging: MessagingService): OutboxHandler {
  return {
    eventType: MESSAGE_CREATED,
    async handle(event) {
      const payload = messageCreated.parse(event.payload);
      const message = await messaging.messageForNotice(payload.messageId);
      if (!message) return;
      const text = message.text ?? (message.attachment ? 'Enviou um anexo.' : '');
      await notifier.notify({
        userId: payload.recipientId,
        type: message.sender.role === 'TRAINER' ? 'TRAINER_MESSAGE' : 'STUDENT_MESSAGE',
        title: `Nova mensagem de ${message.sender.name}`,
        body: text.length > PREVIEW_LENGTH ? `${text.slice(0, PREVIEW_LENGTH - 1)}…` : text,
        target: { screen: 'CONVERSATION', params: { conversationId: payload.conversationId } },
        sourceEventId: event.id,
        push: !payload.recipientOnline,
      });
    },
  };
}

const videoEvent = z.object({
  videoId: z.uuid(),
  studentId: z.uuid(),
  trainerId: z.uuid(),
  exerciseId: z.uuid(),
});

/** VideoSubmitted → aviso para o treinador; VideoReviewed → aviso para o aluno. */
export function videoNotices(
  notifier: Notifier,
  identity: IdentityQueries,
  exercises: ExerciseQueries,
): OutboxHandler[] {
  const exerciseName = async (id: string) =>
    (await exercises.cards([id])).get(id)?.name ?? 'exercício';
  return [
    {
      eventType: VIDEO_SUBMITTED,
      async handle(event) {
        const payload = videoEvent.parse(event.payload);
        const student = (await identity.getUserSummaries([payload.studentId])).get(
          payload.studentId,
        );
        await notifier.notify({
          userId: payload.trainerId,
          type: 'VIDEO_SUBMITTED',
          title: `Novo vídeo de ${student?.name ?? 'um aluno'}`,
          body: await exerciseName(payload.exerciseId),
          target: { screen: 'VIDEO', params: { videoId: payload.videoId } },
          sourceEventId: event.id,
        });
      },
    },
    {
      eventType: VIDEO_REVIEWED,
      async handle(event) {
        const payload = videoEvent.parse(event.payload);
        await notifier.notify({
          userId: payload.studentId,
          type: 'VIDEO_REVIEWED',
          title: 'Seu treinador revisou um vídeo',
          body: await exerciseName(payload.exerciseId),
          target: { screen: 'VIDEO', params: { videoId: payload.videoId } },
          sourceEventId: event.id,
        });
      },
    },
  ];
}

/**
 * Quem consome cada evento de domínio (ESTRUTURA.md, "Eventos entre módulos"). Fica na
 * composição porque liga módulos que não se importam: prescription publica, notifications avisa;
 * execution publica, gamification recalcula no worker.
 */
@Module({
  imports: [NotificationsModule, MessagingModule, IdentityModule, LibraryModule],
  providers: [
    {
      provide: OUTBOX_HANDLERS,
      inject: [
        Notifier,
        JOB_SENDER,
        PushDelivery,
        MessagingService,
        IdentityQueries,
        ExerciseQueries,
      ],
      useFactory: (
        notifier: Notifier,
        jobs: JobSender,
        delivery: PushDelivery,
        messaging: MessagingService,
        identity: IdentityQueries,
        exercises: ExerciseQueries,
      ): OutboxHandler[] => [
        pushOnNotificationCreated(delivery),
        newWorkoutNotice(notifier),
        newMessageNotice(notifier, messaging),
        recalculateOnSessionFinished(jobs),
        recalculateOnSessionCorrected(jobs),
        recalculateOnLateSync(jobs),
        exportOnRequest(jobs),
        badgeUnlockedNotice(notifier),
        streakBrokenNotice(notifier),
        streakAtRiskNotice(notifier),
        ...videoNotices(notifier, identity, exercises),
      ],
    },
    OutboxDispatcher,
    OutboxDispatchJob,
  ],
  exports: [OutboxDispatchJob],
})
export class EventHandlersModule {}
