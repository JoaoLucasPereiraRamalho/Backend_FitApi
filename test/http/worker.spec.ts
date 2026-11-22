import { Test } from '@nestjs/testing';
import { FilesCleanupJob } from '../../src/modules/files/index.js';
import { PrismaService } from '../../src/platform/database/index.js';
import { JOB_QUEUE, RECURRING_JOBS, type RecurringJob } from '../../src/platform/queue/index.js';
import { WorkerModule } from '../../src/worker.module.js';

describe('processo worker', () => {
  it('monta o worker com os jobs de limpeza de arquivos e de entrega de eventos', async () => {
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
    ]);
    expect(jobs[0]).toBeInstanceOf(FilesCleanupJob);
  });
});
