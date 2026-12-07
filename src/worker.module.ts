import { Module } from '@nestjs/common';
import { ClockAndIdsModule } from './platform/clock-and-ids/index.js';
import { ConfigModule } from './platform/config/index.js';
import { CryptoModule } from './platform/crypto/index.js';
import { DatabaseModule } from './platform/database/index.js';
import { LoggingModule } from './platform/logging/index.js';
import { MailModule } from './platform/mail/index.js';
import { QueueModule } from './platform/queue/index.js';
import { StorageModule } from './platform/storage/index.js';
import { PushModule } from './platform/push/index.js';
import { RealtimeModule } from './platform/realtime/index.js';
import { AppPortsModule } from './app-ports.module.js';
import { ExecutionModule, SessionAutoCloseJob } from './modules/execution/index.js';
import { FilesCleanupJob, FilesModule } from './modules/files/index.js';
import {
  GamificationBackfillJob,
  GamificationModule,
  GamificationRecalculateJob,
  LateSyncRecalcJob,
  StreakAtRiskJob,
  WeeklyCloseJob,
} from './modules/gamification/index.js';
import { EventHandlersModule } from './event-handlers.module.js';
import {
  AccountDeletionJob,
  DataExportJob,
  IdentityModule,
  RetentionCleanupJob,
} from './modules/identity/index.js';
import { PersonalDataPortsModule } from './personal-data-ports.module.js';
import {
  VideoPartitionsJob,
  VideosModule,
  VideoUploadsCleanupJob,
} from './modules/videos/index.js';
import {
  NotificationsModule,
  NotificationsRetentionJob,
  WorkoutReminderJob,
} from './modules/notifications/index.js';
import { OutboxDispatchJob, OutboxModule } from './platform/outbox/index.js';

/**
 * Composição do processo worker: só manipuladores de jobs e o que eles precisam. Job novo: o
 * módulo exporta a classe (implementa RecurringJob) e ela entra na lista de `jobs` abaixo; fila sob
 * demanda (QueueDefinition ou QueuedJob) entra em `queues`.
 */
@Module({
  imports: [
    ConfigModule.forRoot('worker'),
    ClockAndIdsModule,
    LoggingModule,
    DatabaseModule,
    // AppPortsModule liga a auditoria de students, que decifra dados de saúde.
    CryptoModule,
    MailModule,
    StorageModule,
    PushModule,
    RealtimeModule.forWorker(),
    OutboxModule,
    // As portas entre módulos (ex.: SessionFinishedHook) valem também para os jobs.
    AppPortsModule,
    // Seções da exportação de dados (LGPD), lidas pelo DataExportJob.
    PersonalDataPortsModule,
    QueueModule.forWorker({
      imports: [
        FilesModule,
        IdentityModule,
        EventHandlersModule,
        ExecutionModule,
        GamificationModule,
        NotificationsModule,
        VideosModule,
      ],
      jobs: [
        FilesCleanupJob,
        OutboxDispatchJob,
        SessionAutoCloseJob,
        WeeklyCloseJob,
        StreakAtRiskJob,
        WorkoutReminderJob,
        AccountDeletionJob,
        RetentionCleanupJob,
        NotificationsRetentionJob,
        VideoPartitionsJob,
        VideoUploadsCleanupJob,
      ],
      queues: [
        GamificationRecalculateJob,
        LateSyncRecalcJob,
        GamificationBackfillJob,
        DataExportJob,
      ],
    }),
  ],
})
export class WorkerModule {}
