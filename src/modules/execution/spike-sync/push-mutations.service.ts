import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { Prisma } from '../../../generated/prisma/client.js';
import { CLOCK, type Clock } from '../../../platform/clock-and-ids/index.js';
import { UnitOfWork, type TransactionContext } from '../../../platform/database/index.js';
import { DomainError, NotFoundError, type ErrorCode } from '../../../shared-kernel/errors/index.js';
import { localDateOf } from '../../../shared-kernel/time/index.js';
import {
  sessionFinishPayload,
  sessionStartPayload,
  setUpsertPayload,
  SPIKE_SUPPORTED_TYPES,
  type SyncMutationInput,
  type SyncPushInput,
} from './sync-push.schema.js';

type SupportedType = (typeof SPIKE_SUPPORTED_TYPES)[number];

export interface SessionSummary {
  sessionId: string;
  durationSeconds: number;
  volumeKg: number;
  completedSets: number;
  prescribedSets: number;
}

export type MutationResult =
  | { clientMutationId: string; status: 'APPLIED'; sessionSummary?: SessionSummary }
  | { clientMutationId: string; status: 'DUPLICATE' | 'DEFERRED' }
  | {
      clientMutationId: string;
      status: 'REJECTED';
      error: { code: ErrorCode; message: string; details: unknown[] };
    };

/** A mutação depende de outra que ainda não chegou (ex.: série antes do início da sessão). */
class Deferred extends Error {}

class ActiveSessionExists extends DomainError {
  constructor() {
    super('ACTIVE_SESSION_EXISTS', 'Já existe uma sessão em andamento.');
  }
}

class UnsupportedMutation extends DomainError {
  constructor(type: string) {
    super('VALIDATION_ERROR', 'Tipo de mutação não suportado neste spike.', [
      { field: 'type', rule: 'enum', message: `Tipo ${type} não suportado.` },
    ]);
  }
}

const isSupported = (type: string): type is SupportedType =>
  (SPIKE_SUPPORTED_TYPES as readonly string[]).includes(type);

/**
 * Spike do FT-5: /sync/push idempotente. Cada mutação roda numa transação própria que grava a
 * chave em synced_mutations e o efeito juntos; se a chave já existe, nada é aplicado e a resposta
 * é DUPLICATE. Duas cópias do mesmo lote em paralelo também não duplicam: a segunda espera o
 * commit da primeira no índice único e encontra a chave.
 */
@Injectable()
export class PushMutationsService {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(studentId: string, input: SyncPushInput): Promise<MutationResult[]> {
    const student = await this.uow.run((tx) =>
      tx.user.findFirst({ where: { id: studentId, role: 'STUDENT', deletedAt: null } }),
    );
    if (!student) throw new NotFoundError('Aluno não encontrado.');

    const results: MutationResult[] = [];
    for (const mutation of input.mutations) {
      results.push(await this.processOne(student.id, student.timezone, input.deviceId, mutation));
    }
    return results;
  }

  private async processOne(
    studentId: string,
    timezone: string,
    deviceId: string,
    mutation: SyncMutationInput,
  ): Promise<MutationResult> {
    const { clientMutationId } = mutation;
    try {
      return await this.uow.run(async (tx) => {
        const recorded = await this.recordKey(tx, studentId, deviceId, mutation, 'APPLIED');
        if (!recorded) return { clientMutationId, status: 'DUPLICATE' };
        const sessionSummary = await this.apply(tx, studentId, timezone, mutation);
        return { clientMutationId, status: 'APPLIED', ...(sessionSummary && { sessionSummary }) };
      });
    } catch (error) {
      if (error instanceof Deferred) return { clientMutationId, status: 'DEFERRED' };
      const rejection = toRejection(error);
      if (!rejection) throw error;
      // O efeito foi desfeito junto com a transação; a chave volta gravada como REJECTED para que
      // um reenvio responda DUPLICATE em vez de tentar de novo.
      const recorded = await this.uow.run((tx) =>
        this.recordKey(tx, studentId, deviceId, mutation, 'REJECTED', rejection.code),
      );
      return recorded
        ? { clientMutationId, status: 'REJECTED', error: rejection }
        : { clientMutationId, status: 'DUPLICATE' };
    }
  }

  private async recordKey(
    tx: TransactionContext,
    userId: string,
    deviceId: string,
    mutation: SyncMutationInput,
    result: 'APPLIED' | 'REJECTED',
    errorCode?: string,
  ): Promise<boolean> {
    const type = isSupported(mutation.type) ? mutation.type : 'SESSION_START';
    const { count } = await tx.syncedMutation.createMany({
      data: {
        clientMutationId: mutation.clientMutationId,
        userId,
        deviceId,
        type,
        result,
        errorCode: errorCode ?? null,
        occurredAt: new Date(mutation.occurredAt),
        receivedAt: this.clock.now(),
      },
      skipDuplicates: true,
    });
    return count === 1;
  }

  private apply(
    tx: TransactionContext,
    studentId: string,
    timezone: string,
    mutation: SyncMutationInput,
  ): Promise<SessionSummary | undefined> {
    if (!isSupported(mutation.type)) throw new UnsupportedMutation(mutation.type);
    const occurredAt = new Date(mutation.occurredAt);
    switch (mutation.type) {
      case 'SESSION_START':
        return this.startSession(tx, studentId, timezone, occurredAt, mutation.payload);
      case 'SET_UPSERT':
        return this.upsertSet(tx, studentId, mutation.payload);
      case 'SESSION_FINISH':
        return this.finishSession(tx, studentId, occurredAt, mutation.payload);
    }
  }

  private async startSession(
    tx: TransactionContext,
    studentId: string,
    timezone: string,
    occurredAt: Date,
    raw: unknown,
  ): Promise<undefined> {
    const payload = sessionStartPayload.parse(raw);
    const existing = await tx.executedSession.findUnique({ where: { id: payload.sessionId } });
    if (existing) {
      if (existing.studentId !== studentId) throw new NotFoundError('Sessão não encontrada.');
      return undefined;
    }
    const prescribed = await tx.prescribedSession.findUnique({
      where: { id: payload.prescribedSessionId },
    });
    if (!prescribed) throw new NotFoundError('Sessão prescrita não encontrada.');

    const now = this.clock.now();
    try {
      await tx.executedSession.create({
        data: {
          id: payload.sessionId,
          studentId,
          prescribedSessionId: prescribed.id,
          startedAt: occurredAt,
          lastActivityAt: occurredAt,
          timezone,
          localDate: new Date(`${localDateOf(occurredAt, timezone)}T00:00:00Z`),
          createdAt: now,
          updatedAt: now,
        },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ActiveSessionExists();
      }
      throw error;
    }
    return undefined;
  }

  private async upsertSet(
    tx: TransactionContext,
    studentId: string,
    raw: unknown,
  ): Promise<undefined> {
    const payload = setUpsertPayload.parse(raw);
    const session = await this.ownSession(tx, studentId, payload.sessionId);
    const now = this.clock.now();
    const values = {
      prescribedItemId: payload.prescribedItemId,
      exerciseId: payload.exerciseId,
      setNumber: payload.setNumber,
      loadKg: payload.loadKg,
      reps: payload.reps,
      actualRestSeconds: payload.actualRestSeconds ?? null,
      isExtra: payload.isExtra,
      completedAt: new Date(payload.completedAt),
      updatedAt: now,
    };
    await tx.executedSet.upsert({
      where: { id: payload.setId },
      create: { id: payload.setId, sessionId: session.id, createdAt: now, ...values },
      update: values,
    });
    await tx.executedSession.update({
      where: { id: session.id },
      data: { lastActivityAt: values.completedAt, updatedAt: now },
    });
    return undefined;
  }

  private async finishSession(
    tx: TransactionContext,
    studentId: string,
    occurredAt: Date,
    raw: unknown,
  ): Promise<SessionSummary> {
    const payload = sessionFinishPayload.parse(raw);
    const session = await this.ownSession(tx, studentId, payload.sessionId);
    const sets = await tx.executedSet.findMany({ where: { sessionId: session.id } });
    const prescribed = await tx.prescribedItem.aggregate({
      where: { sessionId: session.prescribedSessionId },
      _sum: { sets: true },
    });
    const summary: SessionSummary = {
      sessionId: session.id,
      durationSeconds: Math.max(
        0,
        Math.round((occurredAt.getTime() - session.startedAt.getTime()) / 1000),
      ),
      volumeKg: sets.reduce((total, set) => total + set.loadKg.toNumber() * set.reps, 0),
      completedSets: sets.length,
      prescribedSets: prescribed._sum.sets ?? 0,
    };
    await tx.executedSession.update({
      where: { id: session.id },
      data: {
        status: 'FINISHED',
        finishedAt: occurredAt,
        closedBy: 'STUDENT',
        rpe: payload.rpe,
        durationSeconds: summary.durationSeconds,
        volumeKg: summary.volumeKg,
        completedSets: summary.completedSets,
        prescribedSets: summary.prescribedSets,
        // A gamificação fica fora do spike; o recálculo real decide isso no FT-43.
        countedForGamification: false,
        updatedAt: this.clock.now(),
      },
    });
    return summary;
  }

  private async ownSession(tx: TransactionContext, studentId: string, sessionId: string) {
    const session = await tx.executedSession.findUnique({ where: { id: sessionId } });
    if (!session) throw new Deferred();
    if (session.studentId !== studentId) throw new NotFoundError('Sessão não encontrada.');
    return session;
  }
}

function toRejection(
  error: unknown,
): { code: ErrorCode; message: string; details: unknown[] } | undefined {
  if (error instanceof DomainError) {
    return { code: error.code, message: error.message, details: error.details ?? [] };
  }
  if (error instanceof z.ZodError) {
    return {
      code: 'VALIDATION_ERROR',
      message: 'Dados inválidos.',
      details: error.issues.map((issue) => ({
        field: issue.path.join('.'),
        rule: issue.code,
        message: issue.message,
      })),
    };
  }
  return undefined;
}
