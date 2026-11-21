import { Module, type DynamicModule, type ModuleMetadata, type Type } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/index.js';
import { createJobQueue, JOB_QUEUE } from './job-queue.js';
import { JobScheduler } from './job-scheduler.js';
import { RECURRING_JOBS, type RecurringJob } from './recurring-job.js';

/**
 * Fila do worker. Os jobs vêm dos módulos de negócio, que os exportam; quem compõe a lista é o
 * worker.module.ts, porque platform/ não importa de modules/.
 */
@Module({})
export class QueueModule {
  static forWorker(options: {
    imports: ModuleMetadata['imports'];
    jobs: Type<RecurringJob>[];
  }): DynamicModule {
    return {
      module: QueueModule,
      imports: options.imports,
      providers: [
        {
          provide: JOB_QUEUE,
          inject: [APP_CONFIG],
          useFactory: (config: AppConfig) => createJobQueue(config.databaseUrl),
        },
        {
          provide: RECURRING_JOBS,
          inject: options.jobs,
          useFactory: (...jobs: RecurringJob[]) => jobs,
        },
        JobScheduler,
      ],
    };
  }
}
