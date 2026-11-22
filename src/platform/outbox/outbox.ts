import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { CLOCK, ID_GENERATOR, type Clock, type IdGenerator } from '../clock-and-ids/index.js';
import type { TransactionContext } from '../database/index.js';

/** Evento de domínio: só ids e fatos (ESTRUTURA.md, "Eventos entre módulos"). */
export interface DomainEvent<
  T extends string = string,
  P extends Prisma.InputJsonObject = Prisma.InputJsonObject,
> {
  type: T;
  payload: P;
}

/**
 * Grava o evento na mesma transação do dado (padrão outbox). Se a transação desfaz, o evento
 * some junto; se confirma, o worker entrega depois, com nova tentativa em caso de falha.
 */
@Injectable()
export class OutboxWriter {
  constructor(
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(ID_GENERATOR) private readonly ids: IdGenerator,
  ) {}

  async append(tx: TransactionContext, event: DomainEvent): Promise<string> {
    const id = this.ids.next();
    await tx.outboxEvent.create({
      data: { id, type: event.type, payload: event.payload, occurredAt: this.clock.now() },
    });
    return id;
  }
}
