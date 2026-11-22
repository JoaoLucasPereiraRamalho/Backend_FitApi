import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { CLOCK, type Clock } from '../clock-and-ids/index.js';
import { PrismaService } from '../database/index.js';

/** Evento gravado, como o consumidor recebe. */
export interface StoredEvent {
  id: string;
  type: string;
  payload: Prisma.JsonValue;
  occurredAt: Date;
}

/** Consumidor de um tipo de evento. Precisa tolerar repetição (entrega pelo menos uma vez). */
export interface OutboxHandler {
  readonly eventType: string;
  handle(event: StoredEvent): Promise<void>;
}

export const OUTBOX_HANDLERS = Symbol('OUTBOX_HANDLERS');

/** Depois disso o evento para de ser tentado e fica para análise (attempts no banco). */
export const MAX_DELIVERY_ATTEMPTS = 10;
const BATCH_SIZE = 100;

/**
 * Entrega os eventos pendentes, na ordem em que aconteceram, a todos os consumidores do tipo.
 * Só marca como entregue quando todos terminam; falha conta tentativa e fica para a próxima rodada.
 */
@Injectable()
export class OutboxDispatcher {
  private readonly logger = new Logger(OutboxDispatcher.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(OUTBOX_HANDLERS) private readonly handlers: OutboxHandler[],
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async dispatchPending(): Promise<{ delivered: number; failed: number }> {
    const events = await this.prisma.outboxEvent.findMany({
      where: { dispatchedAt: null, attempts: { lt: MAX_DELIVERY_ATTEMPTS } },
      orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }],
      take: BATCH_SIZE,
    });
    let delivered = 0;
    let failed = 0;
    for (const event of events) {
      try {
        for (const handler of this.handlers) {
          if (handler.eventType === event.type) await handler.handle(event);
        }
        await this.prisma.outboxEvent.update({
          where: { id: event.id },
          data: { dispatchedAt: this.clock.now(), attempts: { increment: 1 } },
        });
        delivered += 1;
      } catch (error) {
        failed += 1;
        this.logger.error(
          { err: error, eventId: event.id, type: event.type },
          'falha ao entregar evento',
        );
        await this.prisma.outboxEvent.update({
          where: { id: event.id },
          data: { attempts: { increment: 1 } },
        });
      }
    }
    return { delivered, failed };
  }
}
