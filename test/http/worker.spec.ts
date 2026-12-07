import { Test } from '@nestjs/testing';
import { FilesCleanupJob } from '../../src/modules/files/index.js';
import { GamificationRecalculateJob } from '../../src/modules/gamification/index.js';
import { PrismaService } from '../../src/platform/database/index.js';
import { OUTBOX_HANDLERS, type OutboxHandler } from '../../src/platform/outbox/index.js';
import {
  JOB_QUEUE,
  QUEUE_DEFINITIONS,
  RECURRING_JOBS,
  type QueueDefinition,
  type RecurringJob,
} from '../../src/platform/queue/index.js';
import { WorkerModule } from '../../src/worker.module.js';

describe('processo worker', () => {
  it('monta o worker com os jobs de limpeza, entrega de eventos e fechamento de sessões', async () => {
    const moduleRef = await Test.createTestingModule({ imports: [WorkerModule] })
      .overrideProvider(PrismaService)
      .useValue({ $connect: vi.fn(), $disconnect: vi.fn() })
      .overrideProvider(JOB_QUEUE)
      .useValue({})
      .compile();

    const jobs = moduleRef.get<RecurringJob[]>(RECURRING_JOBS);

    expect(jobs.map((job) => [job.name, job.cron])).toEqual([
      ['files-cleanup', '0 * * * *'],
      ['outbox-dispatch', '* * * * *'],
      ['session-auto-close', '*/15 * * * *'],
      ['weekly-close', '5 * * * *'],
      ['streak-at-risk', '0 * * * *'],
      ['workout-reminder', '*/15 * * * *'],
      ['account-deletion', '30 * * * *'],
      ['identity-retention', '15 3 * * *'],
      ['notifications-retention', '45 3 * * *'],
      ['videos-partitions', '30 2 * * *'],
      ['videos-upload-cleanup', '20 * * * *'],
    ]);
    expect(jobs[0]).toBeInstanceOf(FilesCleanupJob);
    const queues = moduleRef.get<QueueDefinition[]>(QUEUE_DEFINITIONS);
    expect(queues.map((queue) => queue.name)).toEqual([
      'gamification-recalculate',
      'late-sync-recalc',
      'gamification-backfill',
      'data-export',
    ]);
    expect(queues[0]).toBeInstanceOf(GamificationRecalculateJob);

    // Todo evento que os módulos publicam e que deve virar aviso ou job tem quem o consuma.
    const handled = moduleRef.get<OutboxHandler[]>(OUTBOX_HANDLERS).map((h) => h.eventType);
    expect(handled).toEqual(
      expect.arrayContaining([
        'NotificationCreated',
        'MesocycleActivated',
        'MessageCreated',
        'VideoSubmitted',
        'VideoReviewed',
      ]),
    );
  });
});
