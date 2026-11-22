import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import type { OutboxHandler } from '../../../platform/outbox/index.js';
import type { JobSender, QueueDefinition } from '../../../platform/queue/index.js';
import { SESSION_FINISHED } from '../../execution/index.js';

export const GAMIFICATION_RECALCULATE = 'gamification-recalculate';

/** Recálculo de um aluno no worker: um por aluno por vez (singletonKey = aluno). */
@Injectable()
export class GamificationRecalculateQueue implements QueueDefinition {
  readonly name = GAMIFICATION_RECALCULATE;
  readonly retryLimit = 5;
  readonly retryDelaySeconds = 30;
}

const studentEvent = z.object({ studentId: z.uuid() });

/** Pede o recálculo do aluno; pedidos repetidos enquanto um espera viram um só. */
export function requestRecalculation(sender: JobSender, studentId: string): Promise<string | null> {
  return sender.send(GAMIFICATION_RECALCULATE, { studentId }, { singletonKey: studentId });
}

/**
 * SessionFinished → recálculo no worker, depois do commit da sessão (o evento só existe se a
 * sessão foi gravada). Se enfileirar falhar, o outbox tenta de novo; a sessão não é afetada.
 */
export function recalculateOnSessionFinished(sender: JobSender): OutboxHandler {
  return {
    eventType: SESSION_FINISHED,
    async handle(event) {
      await requestRecalculation(sender, studentEvent.parse(event.payload).studentId);
    },
  };
}
