import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../platform/clock-and-ids/index.js';
import { UnitOfWork } from '../../platform/database/index.js';
import type { RecurringJob } from '../../platform/queue/index.js';
import { VideosRepository } from './videos.repository.js';

/** Meses à frente com partição pronta: a DEFAULT só recebe linhas se o job ficar parado tanto tempo. */
const MONTHS_AHEAD = 3;

/** Todo dia, garante as partições de athlete_videos do mês atual e dos próximos (idempotente). */
@Injectable()
export class VideoPartitionsJob implements RecurringJob {
  readonly name = 'videos-partitions';
  readonly cron = '30 2 * * *';

  constructor(
    private readonly uow: UnitOfWork,
    private readonly videos: VideosRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async run(): Promise<number> {
    await this.uow.run((tx) =>
      this.videos.ensurePartitions(tx, this.clock.now(), MONTHS_AHEAD + 1),
    );
    return MONTHS_AHEAD + 1;
  }
}
