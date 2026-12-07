import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ClockAndIdsModule } from './platform/clock-and-ids/index.js';
import { ConfigModule } from './platform/config/index.js';
import { CryptoModule } from './platform/crypto/index.js';
import { OutboxModule } from './platform/outbox/index.js';
import { DatabaseModule, HealthController } from './platform/database/index.js';
import { LoggingModule } from './platform/logging/index.js';
import { MailModule } from './platform/mail/index.js';
import { RateLimitGuard, RateLimitModule } from './platform/rate-limit/index.js';
import { StorageModule } from './platform/storage/index.js';
import { PushModule } from './platform/push/index.js';
import { RealtimeModule } from './platform/realtime/index.js';
import { JwtAuthGuard, RolesGuard } from './shared-kernel/auth/index.js';
import { HttpExceptionFilter } from './shared-kernel/errors/index.js';
import { EnvelopeInterceptor } from './shared-kernel/http/index.js';
import { FeedbackModule } from './modules/feedback/index.js';
import { AppVersionGuard, IdentityModule } from './modules/identity/index.js';
import { LinkingModule } from './modules/linking/index.js';
import { FilesModule } from './modules/files/index.js';
import { LibraryModule } from './modules/library/index.js';
import { StudentsModule } from './modules/students/index.js';
import { PrescriptionModule } from './modules/prescription/index.js';
import { ExecutionModule } from './modules/execution/index.js';
import { GamificationModule } from './modules/gamification/index.js';
import { ProgressModule } from './modules/progress/index.js';
import { NotificationsModule } from './modules/notifications/index.js';
import { MessagingModule } from './modules/messaging/index.js';
import { VideosModule } from './modules/videos/index.js';
import { AppPortsModule } from './app-ports.module.js';

/**
 * Composição do processo api (HTTP + WebSocket). Os módulos de negócio entram aqui
 * conforme a ordem de sprints; é também aqui que as portas entre módulos são ligadas
 * (ex.: SessionFinishedHook de execution → implementação de gamification).
 */
@Module({
  imports: [
    ConfigModule.forRoot('api'),
    ClockAndIdsModule,
    LoggingModule,
    DatabaseModule,
    MailModule,
    RateLimitModule,
    StorageModule,
    PushModule,
    RealtimeModule.forApi({ imports: [IdentityModule] }),
    CryptoModule,
    OutboxModule,
    IdentityModule,
    LinkingModule,
    FilesModule,
    LibraryModule,
    StudentsModule,
    PrescriptionModule,
    ExecutionModule,
    GamificationModule,
    ProgressModule,
    NotificationsModule,
    FeedbackModule,
    MessagingModule,
    VideosModule,
    AppPortsModule,
  ],
  controllers: [HealthController],
  providers: [
    // A ordem importa: limite de taxa (vale até para quem não está logado), autenticação, papel.
    { provide: APP_GUARD, useClass: RateLimitGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    // Depois da autenticação, antes do papel: o app desatualizado recebe 426, não 403.
    { provide: APP_GUARD, useExisting: AppVersionGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_FILTER, useClass: HttpExceptionFilter },
    { provide: APP_INTERCEPTOR, useClass: EnvelopeInterceptor },
  ],
})
export class AppModule {}
