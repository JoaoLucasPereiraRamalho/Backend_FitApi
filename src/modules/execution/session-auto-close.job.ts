import { Injectable } from '@nestjs/common';
import type { RecurringJob } from '../../platform/queue/index.js';
import { AutoCloseSessionsUseCase } from './application/auto-close-sessions.use-case.js';

/** A cada 15 minutos, fecha as sessões abandonadas (sessionAutoCloseInactivityHours). */
@Injectable()
export class SessionAutoCloseJob implements RecurringJob {
  readonly name = 'session-auto-close';
  readonly cron = '*/15 * * * *';

  constructor(private readonly autoClose: AutoCloseSessionsUseCase) {}

  run(): Promise<number> {
    return this.autoClose.execute();
  }
}
