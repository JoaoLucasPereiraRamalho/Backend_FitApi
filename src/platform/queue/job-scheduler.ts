import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { JOB_QUEUE, type JobQueue } from './job-queue.js';
import {
  deadLetterOf,
  isQueuedJob,
  QUEUE_DEFINITIONS,
  type QueueDefinition,
} from './queued-job.js';
import { RECURRING_JOBS, type RecurringJob } from './recurring-job.js';

/**
 * Sobe o pg-boss no worker, cria a fila de cada job periódico, agenda pelo cron e liga o
 * manipulador. Agendar de novo a cada subida só atualiza o cron (uma agenda por fila). As filas
 * sob demanda são criadas (com a dead letter) mesmo sem manipulador, para quem envia não falhar.
 */
@Injectable()
export class JobScheduler implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(JobScheduler.name);

  constructor(
    @Inject(JOB_QUEUE) private readonly queue: JobQueue,
    @Inject(RECURRING_JOBS) private readonly jobs: RecurringJob[],
    @Inject(QUEUE_DEFINITIONS) private readonly queues: QueueDefinition[] = [],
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
    for (const definition of this.queues) await this.declare(definition);
  }

  /** Espera os jobs em andamento terminarem antes de fechar as conexões. */
  async onApplicationShutdown(): Promise<void> {
    await this.queue.stop({ graceful: true });
  }

  private async declare(definition: QueueDefinition): Promise<void> {
    const deadLetter = deadLetterOf(definition.name);
    if (!(await this.queue.getQueue(deadLetter))) await this.queue.createQueue(deadLetter);
    const options = {
      retryLimit: definition.retryLimit,
      retryDelay: definition.retryDelaySeconds,
      retryBackoff: true,
      deadLetter,
    };
    if (await this.queue.getQueue(definition.name)) {
      await this.queue.updateQueue(definition.name, options);
    } else {
      await this.queue.createQueue(definition.name, { ...options, policy: 'stately' });
    }
    if (!isQueuedJob(definition)) return;
    const job = definition;
    await this.queue.work<unknown>(job.name, async (batch) => {
      for (const item of batch) await job.run(item.data);
    });
    this.logger.log(`fila ${job.name} pronta`);
  }
}
