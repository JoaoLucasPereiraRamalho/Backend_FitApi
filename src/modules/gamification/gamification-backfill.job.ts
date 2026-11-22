import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import type { QueuedJob } from '../../platform/queue/index.js';
import { BackfillGamificationUseCase } from './application/backfill-gamification.use-case.js';

export const GAMIFICATION_BACKFILL = 'gamification-backfill';

const data = z.object({ studentIds: z.array(z.uuid()).optional() }).nullish();

/** Backfill pedido pelo comando administrativo (`pnpm gamification:backfill`). Um por vez. */
@Injectable()
export class GamificationBackfillJob implements QueuedJob {
  readonly name = GAMIFICATION_BACKFILL;
  readonly retryLimit = 2;
  readonly retryDelaySeconds = 60;

  constructor(private readonly backfill: BackfillGamificationUseCase) {}

  async run(payload: unknown): Promise<number> {
    return this.backfill.execute(data.parse(payload)?.studentIds);
  }
}
