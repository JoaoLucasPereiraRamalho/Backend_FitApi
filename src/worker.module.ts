import { Module } from '@nestjs/common';
import { ClockAndIdsModule } from './platform/clock-and-ids/index.js';
import { ConfigModule } from './platform/config/index.js';
import { DatabaseModule } from './platform/database/index.js';
import { LoggingModule } from './platform/logging/index.js';
import { MailModule } from './platform/mail/index.js';
import { QueueModule } from './platform/queue/index.js';
import { StorageModule } from './platform/storage/index.js';
import { FilesCleanupJob, FilesModule } from './modules/files/index.js';

/**
 * Composição do processo worker: só manipuladores de jobs e o que eles precisam. Job novo: o
 * módulo exporta a classe (implementa RecurringJob) e ela entra na lista de `jobs` abaixo.
 */
@Module({
  imports: [
    ConfigModule.forRoot('worker'),
    ClockAndIdsModule,
    LoggingModule,
    DatabaseModule,
    MailModule,
    StorageModule,
    QueueModule.forWorker({ imports: [FilesModule], jobs: [FilesCleanupJob] }),
  ],
})
export class WorkerModule {}
