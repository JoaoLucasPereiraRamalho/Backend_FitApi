import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { JOB_QUEUE, type JobQueue } from './job-queue.js';
import { RECURRING_JOBS, type RecurringJob } from './recurring-job.js';

/**
 * Sobe o pg-boss no worker, cria a fila de cada job periódico, agenda pelo cron e liga o
 * manipulador. Agendar de novo a cada subida só atualiza o cron (uma agenda por fila).
 */
@Injectable()
export class JobScheduler implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(JobScheduler.name);

  constructor(
    @Inject(JOB_QUEUE) private readonly queue: JobQueue,
    @Inject(RECURRING_JOBS) private readonly jobs: RecurringJob[],
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    this.queue.on('error', (error) => this.logger.error(error));
    await this.queue.start();
    for (const job of this.jobs) {
      if (!(await this.queue.getQueue(job.name))) await this.queue.createQueue(job.name);
      await this.queue.schedule(job.name, job.cron, null, { tz: 'UTC' });
      await this.queue.work(job.name, async () => {
        await job.run();
      });
      this.logger.log(`job ${job.name} agendado (${job.cron})`);
    }
  }

  /** Espera os jobs em andamento terminarem antes de fechar as conexões. */
  async onApplicationShutdown(): Promise<void> {
    await this.queue.stop({ graceful: true });
  }
}
