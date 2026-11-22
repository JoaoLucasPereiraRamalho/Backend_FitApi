import { Module } from '@nestjs/common';
import { z } from 'zod';
import {
  BADGE_UNLOCKED,
  recalculateOnSessionCorrected,
  recalculateOnSessionFinished,
} from './modules/gamification/index.js';
import { NotificationsModule, Notifier } from './modules/notifications/index.js';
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
      inject: [Notifier, JOB_SENDER],
      useFactory: (notifier: Notifier, jobs: JobSender): OutboxHandler[] => [
        newWorkoutNotice(notifier),
        recalculateOnSessionFinished(jobs),
        recalculateOnSessionCorrected(jobs),
        badgeUnlockedNotice(notifier),
      ],
    },
    OutboxDispatcher,
    OutboxDispatchJob,
  ],
  exports: [OutboxDispatchJob],
})
export class EventHandlersModule {}
