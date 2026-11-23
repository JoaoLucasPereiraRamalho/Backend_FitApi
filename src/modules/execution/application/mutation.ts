import type { z } from 'zod';
import type { TransactionContext } from '../../../platform/database/index.js';
import type { MutationType } from './ports/synced-mutation.repository.js';

/** O que cada mutação recebe: a transação dela, o aluno, quando aconteceu no aparelho e o relógio. */
export interface MutationContext {
  tx: TransactionContext;
  student: { id: string; timezone: string };
  occurredAt: Date;
  now: Date;
  editWindowHours: number;
}

/** Resumo devolvido no SESSION_FINISH aplicado (docs/API.md, seção 6). */
export interface SessionSummary {
  sessionId: string;
  durationSeconds: number;
  volumeKg: number;
  completedSets: number;
  prescribedSets: number;
  personalRecords: { exerciseId: string; type: 'LOAD'; valueKg: number }[];
  /** null quando a gamificação não avaliou a sessão (falhou e o worker recalcula). */
  countedForGamification: boolean | null;
  notCountedReason: string | null;
  lateAccepted: boolean | null;
  unlockedBadges: { key: string; name: string; icon: string; unlockedAt: string }[];
  pendingConfirmations: unknown[];
}

export interface MutationEffect {
  sessionSummary?: SessionSummary;
}

/** Um tipo de mutação: valida o payload e aplica o efeito na transação recebida. */
export interface MutationHandler<S extends z.ZodType = z.ZodType> {
  readonly type: MutationType;
  readonly payload: S;
  apply(ctx: MutationContext, payload: z.infer<S>): Promise<MutationEffect>;
}

/** A mutação depende de outra que ainda não chegou (ex.: série antes do início da sessão). */
export class DeferredMutation extends Error {
  constructor() {
    super('Mutação depende de outra que ainda não chegou.');
    this.name = 'DeferredMutation';
  }
}

export const MUTATION_HANDLERS = Symbol('MUTATION_HANDLERS');
