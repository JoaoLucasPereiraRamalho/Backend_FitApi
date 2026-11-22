import { Injectable } from '@nestjs/common';
import type { RecurringJob } from '../../platform/queue/index.js';
import { CloseWeeksUseCase } from './application/close-weeks.use-case.js';

/**
 * De hora em hora (aos 5 minutos): fecha a semana de quem já passou de domingo para segunda no
 * próprio fuso. Alunos em fusos diferentes fecham em horas diferentes.
 */
@Injectable()
export class WeeklyCloseJob implements RecurringJob {
  readonly name = 'weekly-close';
  readonly cron = '5 * * * *';

  constructor(private readonly closeWeeks: CloseWeeksUseCase) {}

  run(): Promise<number> {
    return this.closeWeeks.execute();
  }
}
