import { Injectable } from '@nestjs/common';
import type { RecurringJob } from '../../platform/queue/index.js';
import { DetectStreaksAtRiskUseCase } from './application/detect-streaks-at-risk.use-case.js';

/** De hora em hora: cada aluno é avaliado quando chega a hora do aviso no fuso dele. */
@Injectable()
export class StreakAtRiskJob implements RecurringJob {
  readonly name = 'streak-at-risk';
  readonly cron = '0 * * * *';

  constructor(private readonly detect: DetectStreaksAtRiskUseCase) {}

  run(): Promise<number> {
    return this.detect.execute();
  }
}
