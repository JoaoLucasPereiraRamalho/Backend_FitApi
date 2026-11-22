import { Injectable } from '@nestjs/common';
import type { RecurringJob } from '../queue/index.js';
import { OutboxDispatcher } from './outbox-dispatcher.js';

/** A cada minuto entrega os eventos de domínio pendentes (ESTRUTURA.md, "outbox-dispatch"). */
@Injectable()
export class OutboxDispatchJob implements RecurringJob {
  readonly name = 'outbox-dispatch';
  readonly cron = '* * * * *';

  constructor(private readonly dispatcher: OutboxDispatcher) {}

  run() {
    return this.dispatcher.dispatchPending();
  }
}
