import { z } from 'zod';
import type { OutboxHandler } from '../../../platform/outbox/index.js';
import type { JobSender } from '../../../platform/queue/index.js';
import { SESSION_CORRECTED, SESSION_FINISHED, SESSION_LATE_SYNCED } from '../../execution/index.js';

export const GAMIFICATION_RECALCULATE = 'gamification-recalculate';
export const LATE_SYNC_RECALC = 'late-sync-recalc';

const studentEvent = z.object({ studentId: z.uuid() });

/** Pede o recálculo do aluno; pedidos repetidos enquanto um espera viram um só. */
export function requestRecalculation(sender: JobSender, studentId: string): Promise<string | null> {
  return sender.send(GAMIFICATION_RECALCULATE, { studentId }, { singletonKey: studentId });
}

/**
 * Evento de execution → recálculo do aluno no worker, depois do commit (o evento só existe se a
 * mudança foi gravada). Se enfileirar falhar, o outbox tenta de novo; a sessão não é afetada.
 */
function recalculateOn(eventType: string, sender: JobSender): OutboxHandler {
  return {
    eventType,
    async handle(event) {
      await requestRecalculation(sender, studentEvent.parse(event.payload).studentId);
    },
  };
}

export const recalculateOnSessionFinished = (sender: JobSender) =>
  recalculateOn(SESSION_FINISHED, sender);

/** Série corrigida ou sessão excluída na janela de edição muda os fatos: recalcula. */
export const recalculateOnSessionCorrected = (sender: JobSender) =>
  recalculateOn(SESSION_CORRECTED, sender);

const lateSynced = z.object({ studentId: z.uuid(), sessionId: z.uuid(), localDate: z.iso.date() });

/** SessionLateSynced → recálculo das semanas antigas no worker, um por aluno por vez. */
export function recalculateOnLateSync(sender: JobSender): OutboxHandler {
  return {
    eventType: SESSION_LATE_SYNCED,
    async handle(event) {
      const payload = lateSynced.parse(event.payload);
      await sender.send(LATE_SYNC_RECALC, payload, { singletonKey: payload.studentId });
    },
  };
}
