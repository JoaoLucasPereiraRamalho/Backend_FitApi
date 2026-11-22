import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { CLOCK, type Clock } from '../../../platform/clock-and-ids/index.js';
import { UnitOfWork } from '../../../platform/database/index.js';
import {
  DomainError,
  NotFoundError,
  ValidationError,
  type ErrorCode,
} from '../../../shared-kernel/errors/index.js';
import { IdentityQueries } from '../../identity/index.js';
import {
  DeferredMutation,
  MUTATION_HANDLERS,
  type MutationEffect,
  type MutationHandler,
  type SessionSummary,
} from './mutation.js';
import {
  SYNCED_MUTATION_REPOSITORY,
  type MutationType,
  type SyncedMutationRepository,
} from './ports/synced-mutation.repository.js';

export interface PushInput {
  deviceId: string;
  mutations: {
    clientMutationId: string;
    type: MutationType;
    occurredAt: string;
    payload: Record<string, unknown>;
  }[];
}

export interface MutationRejection {
  code: ErrorCode;
  message: string;
  details: unknown[];
}

export type MutationResult =
  | { clientMutationId: string; status: 'APPLIED'; sessionSummary?: SessionSummary }
  | { clientMutationId: string; status: 'DUPLICATE' | 'DEFERRED' }
  | { clientMutationId: string; status: 'REJECTED'; error: MutationRejection };

/** Fora do envio pela fila na versão 1 (spike FT-5): vão pelos endpoints REST com conexão. */
class NotSyncableError extends ValidationError {
  constructor(type: MutationType) {
    super(
      [{ field: 'type', rule: 'sync', message: `${type} não é enviado pela fila nesta versão.` }],
      'Tipo de mutação não aceito pelo /sync/push.',
    );
  }
}

/**
 * POST /sync/push: aplica o lote em ordem, cada mutação na sua transação, com a chave de
 * idempotência e o efeito juntos. Repetir a chave responde DUPLICATE sem efeito; uma recusa grava a
 * chave como REJECTED (o reenvio também é DUPLICATE); DEFERRED não grava nada e volta depois. Uma
 * mutação recusada não impede as outras.
 */
@Injectable()
export class PushMutationsUseCase {
  private readonly handlers: Map<MutationType, MutationHandler>;

  constructor(
    private readonly uow: UnitOfWork,
    @Inject(SYNCED_MUTATION_REPOSITORY) private readonly keys: SyncedMutationRepository,
    @Inject(MUTATION_HANDLERS) handlers: MutationHandler[],
    private readonly identity: IdentityQueries,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {
    this.handlers = new Map(handlers.map((handler) => [handler.type, handler]));
  }

  async execute(studentId: string, input: PushInput): Promise<MutationResult[]> {
    const card = (await this.identity.getStudentCards([studentId])).get(studentId);
    if (!card) throw new NotFoundError('Aluno não encontrado.');
    const { sessionEditWindowHours } = await this.identity.getExecutionSettings();
    const student = { id: card.id, timezone: card.timezone };

    const results: MutationResult[] = [];
    for (const mutation of input.mutations) {
      results.push(
        await this.processOne(student, input.deviceId, mutation, sessionEditWindowHours),
      );
    }
    return results;
  }

  private async processOne(
    student: { id: string; timezone: string },
    deviceId: string,
    mutation: PushInput['mutations'][number],
    editWindowHours: number,
  ): Promise<MutationResult> {
    const { clientMutationId } = mutation;
    const key = {
      clientMutationId,
      userId: student.id,
      deviceId,
      type: mutation.type,
      occurredAt: new Date(mutation.occurredAt),
    };
    try {
      return await this.uow.run(async (tx) => {
        const now = this.clock.now();
        const fresh = await this.keys.record(tx, {
          ...key,
          result: 'APPLIED',
          errorCode: null,
          receivedAt: now,
        });
        if (!fresh) return { clientMutationId, status: 'DUPLICATE' };
        const effect = await this.apply(mutation, {
          tx,
          student,
          occurredAt: key.occurredAt,
          now,
          editWindowHours,
        });
        return { clientMutationId, status: 'APPLIED', ...effect };
      });
    } catch (error) {
      if (error instanceof DeferredMutation) return { clientMutationId, status: 'DEFERRED' };
      const rejection = toRejection(error);
      if (!rejection) throw error;
      // O efeito foi desfeito com a transação; a chave volta como REJECTED para o reenvio dar
      // DUPLICATE em vez de tentar outra vez.
      const recorded = await this.uow.run((tx) =>
        this.keys.record(tx, {
          ...key,
          result: 'REJECTED',
          errorCode: rejection.code,
          receivedAt: this.clock.now(),
        }),
      );
      return recorded
        ? { clientMutationId, status: 'REJECTED', error: rejection }
        : { clientMutationId, status: 'DUPLICATE' };
    }
  }

  private apply(
    mutation: PushInput['mutations'][number],
    ctx: Parameters<MutationHandler['apply']>[0],
  ): Promise<MutationEffect> {
    const handler = this.handlers.get(mutation.type);
    if (!handler) throw new NotSyncableError(mutation.type);
    const parsed = handler.payload.safeParse(mutation.payload);
    if (!parsed.success) throw payloadError(parsed.error);
    return handler.apply(ctx, parsed.data);
  }
}

function payloadError(error: z.ZodError): ValidationError {
  return new ValidationError(
    error.issues.map((issue) => ({
      field: ['payload', ...issue.path.map(String)].join('.'),
      rule: issue.code,
      message: issue.message,
    })),
  );
}

function toRejection(error: unknown): MutationRejection | undefined {
  if (!(error instanceof DomainError)) return undefined;
  return { code: error.code, message: error.message, details: error.details ?? [] };
}
