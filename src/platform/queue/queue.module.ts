import { Module, type DynamicModule, type ModuleMetadata, type Type } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/index.js';
import { createJobQueue, JOB_QUEUE, type JobQueue } from './job-queue.js';
import { JobScheduler } from './job-scheduler.js';
import {
  JOB_SENDER,
  QUEUE_DEFINITIONS,
  type JobSender,
  type QueueDefinition,
} from './queued-job.js';
import { RECURRING_JOBS, type RecurringJob } from './recurring-job.js';

/**
 * Fila do worker. Os jobs vêm dos módulos de negócio, que os exportam; quem compõe a lista é o
 * worker.module.ts, porque platform/ não importa de modules/. Global para que os consumidores de
 * eventos (que rodam no worker) enfileirem jobs pelo JOB_SENDER.
 */
@Module({})
export class QueueModule {
  static forWorker(options: {
    imports: ModuleMetadata['imports'];
    jobs: Type<RecurringJob>[];
    queues?: Type<QueueDefinition>[];
  }): DynamicModule {
    const queues = options.queues ?? [];
    return {
      module: QueueModule,
      global: true,
      imports: options.imports,
      providers: [
        {
          provide: JOB_QUEUE,
          inject: [APP_CONFIG],
          useFactory: (config: AppConfig) => createJobQueue(config.databaseUrl),
        },
        {
          provide: JOB_SENDER,
          inject: [JOB_QUEUE],
          useFactory: (queue: JobQueue): JobSender => ({
            send: (name, data, sendOptions) => queue.send(name, data, sendOptions),
          }),
        },
        {
          provide: RECURRING_JOBS,
          inject: options.jobs,
          useFactory: (...jobs: RecurringJob[]) => jobs,
        },
        {
          provide: QUEUE_DEFINITIONS,
          inject: queues,
          useFactory: (...definitions: QueueDefinition[]) => definitions,
        },
        JobScheduler,
      ],
      exports: [JOB_SENDER],
    };
  }
}
