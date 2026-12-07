import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { Type } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AppModule } from '../../src/app.module.js';
import { InMemoryIdentity } from '../../src/modules/identity/__tests__/in-memory-identity.js';
import { InMemoryInvites } from '../../src/modules/linking/__tests__/in-memory-invites.js';
import { InvitesRepository } from '../../src/modules/linking/invites.repository.js';
import { InMemoryLinks } from '../../src/modules/linking/__tests__/in-memory-links.js';
import {
  FakeObjectStorage,
  InMemoryFiles,
} from '../../src/modules/files/__tests__/in-memory-files.js';
import { FilesRepository } from '../../src/modules/files/files.repository.js';
import { InMemoryLibrary } from '../../src/modules/library/__tests__/in-memory-library.js';
import { CatalogRepository } from '../../src/modules/library/catalog.repository.js';
import { ExercisesRepository } from '../../src/modules/library/exercises.repository.js';
import { InMemoryStudents } from '../../src/modules/students/__tests__/in-memory-students.js';
import { AnamnesisRepository } from '../../src/modules/students/anamnesis.repository.js';
import { HealthDataAccessRepository } from '../../src/modules/students/health-data-access.repository.js';
import { BodyMeasurementsRepository } from '../../src/modules/students/body-measurements.repository.js';
import { TrainerNotesRepository } from '../../src/modules/students/trainer-notes.repository.js';
import { InMemoryMesocycles } from '../../src/modules/prescription/__tests__/in-memory-mesocycles.js';
import { MESOCYCLE_REPOSITORY } from '../../src/modules/prescription/application/ports/mesocycle.repository.js';
import { InMemoryTemplates } from '../../src/modules/prescription/__tests__/in-memory-templates.js';
import { TEMPLATE_REPOSITORY } from '../../src/modules/prescription/application/ports/template.repository.js';
import {
  InMemoryExecutedSessions,
  InMemorySyncedMutations,
} from '../../src/modules/execution/__tests__/in-memory-execution.js';
import { EXECUTED_SESSION_REPOSITORY } from '../../src/modules/execution/application/ports/executed-session.repository.js';
import { SESSION_FACTS_READER } from '../../src/modules/execution/application/ports/session-facts.reader.js';
import { GAMIFICATION_REPOSITORY } from '../../src/modules/gamification/application/ports/gamification.repository.js';
import { InMemoryGamification } from '../../src/modules/gamification/__tests__/in-memory-gamification.js';
import { BADGES } from '../../prisma/seed/badges.js';
import { SYNCED_MUTATION_REPOSITORY } from '../../src/modules/execution/application/ports/synced-mutation.repository.js';
import { SESSION_HISTORY_REPOSITORY } from '../../src/modules/execution/application/ports/session-history.repository.js';
import { InMemoryTimelineReader } from '../../src/modules/progress/__tests__/in-memory-timeline.js';
import { TIMELINE_READER } from '../../src/modules/progress/application/ports/timeline.reader.js';
import { InMemoryPerformedSetsReader } from '../../src/modules/progress/__tests__/in-memory-performed-sets.js';
import { PERFORMED_SETS_READER } from '../../src/modules/progress/application/ports/performed-sets.reader.js';
import { InMemoryDashboardReader } from '../../src/modules/progress/__tests__/in-memory-dashboard.js';
import { DASHBOARD_READER } from '../../src/modules/progress/application/ports/dashboard.reader.js';
import { LinksRepository } from '../../src/modules/linking/links.repository.js';
import { StudentProfilesRepository } from '../../src/modules/identity/student-profiles.repository.js';
import { ConsentsRepository } from '../../src/modules/identity/consents.repository.js';
import { DataExportsRepository } from '../../src/modules/identity/data-exports.repository.js';
import {
  FeedbackRepository,
  type NewFeedback,
} from '../../src/modules/feedback/feedback.repository.js';
import { LoginSessionsRepository } from '../../src/modules/identity/login-sessions.repository.js';
import { RefreshTokensRepository } from '../../src/modules/identity/refresh-tokens.repository.js';
import { SystemSettingsRepository } from '../../src/modules/identity/system-settings.repository.js';
import { DevicesRepository } from '../../src/modules/identity/devices.repository.js';
import { InMemoryDevices } from '../../src/modules/identity/__tests__/in-memory-devices.js';
import { InMemoryMessages } from '../../src/modules/messaging/__tests__/in-memory-messages.js';
import { InMemoryStudentFiles } from '../../src/modules/files/__tests__/in-memory-student-files.js';
import { StudentFilesRepository } from '../../src/modules/files/student-files.repository.js';
import { MessagesRepository } from '../../src/modules/messaging/messages.repository.js';
import {
  LocalRealtimePublisher,
  PgRealtimeListener,
  REALTIME_PUBLISHER,
  RealtimeHub,
} from '../../src/platform/realtime/index.js';
import { WsAdapter } from '@nestjs/platform-ws';
import { InMemoryPreferences } from '../../src/modules/identity/__tests__/in-memory-preferences.js';
import { NotificationPreferencesRepository } from '../../src/modules/identity/notification-preferences.repository.js';
import { TrainerProfilesRepository } from '../../src/modules/identity/trainer-profiles.repository.js';
import { UserTokensRepository } from '../../src/modules/identity/user-tokens.repository.js';
import { UsersRepository } from '../../src/modules/identity/users.repository.js';
import {
  CLOCK,
  SystemClock,
  UuidV7Generator,
  type Clock,
} from '../../src/platform/clock-and-ids/index.js';
import { APP_CONFIG, corsOptions, type AppConfig } from '../../src/platform/config/index.js';
import { PrismaService, UnitOfWork } from '../../src/platform/database/index.js';
import { createFastifyAdapter } from '../../src/platform/logging/index.js';
import { MAILER } from '../../src/platform/mail/index.js';
import { OBJECT_STORAGE } from '../../src/platform/storage/index.js';
import { InMemoryNotifications } from '../../src/modules/notifications/__tests__/in-memory-notifications.js';
import { NotificationsRepository } from '../../src/modules/notifications/notifications.repository.js';
import { OutboxWriter, type DomainEvent } from '../../src/platform/outbox/index.js';
import { InMemoryVideos } from '../../src/modules/videos/__tests__/in-memory-videos.js';
import { VideosRepository } from '../../src/modules/videos/videos.repository.js';
import { setupDocs } from '../../src/platform/openapi/index.js';

/**
 * Processo api com as tabelas em memória, o armazenamento falso e o mailer capturando as mensagens:
 * cobre rota, validação, filtro de erros e envelope sem PostgreSQL.
 */
export async function startIdentityApi(
  options: {
    clock?: Clock;
    controllers?: Type<unknown>[];
    imports?: Type<unknown>[];
    trustProxyHops?: number;
    docs?: boolean;
  } = {},
) {
  const db = new InMemoryIdentity();
  const invites = new InMemoryInvites();
  const links = new InMemoryLinks();
  const files = new InMemoryFiles();
  const storage = new FakeObjectStorage();
  const library = new InMemoryLibrary();
  const students = new InMemoryStudents();
  const mesocycles = new InMemoryMesocycles();
  const templates = new InMemoryTemplates();
  const executedSessions = new InMemoryExecutedSessions();
  const syncedMutations = new InMemorySyncedMutations();
  const outbox: DomainEvent[] = [];
  const feedback: NewFeedback[] = [];
  const notifications = new InMemoryNotifications();
  const gamification = new InMemoryGamification();
  const devices = new InMemoryDevices();
  const preferences = new InMemoryPreferences();
  const messages = new InMemoryMessages();
  const studentFiles = new InMemoryStudentFiles(() => files.rows);
  const videos = new InMemoryVideos();
  gamification.catalog = BADGES.map((badge, index) => ({ ...badge, sortOrder: index }));
  let builder = Test.createTestingModule({
    imports: [AppModule, ...(options.imports ?? [])],
    controllers: options.controllers ?? [],
  })
    .overrideProvider(PrismaService)
    .useValue({ $queryRaw: vi.fn(), $connect: vi.fn(), $disconnect: vi.fn() })
    .overrideProvider(UnitOfWork)
    .useValue(db.uow)
    .overrideProvider(UsersRepository)
    .useValue(db.usersRepository)
    .overrideProvider(TrainerProfilesRepository)
    .useValue(db.trainerProfilesRepository)
    .overrideProvider(ConsentsRepository)
    .useValue(db.consentsRepository)
    .overrideProvider(DataExportsRepository)
    .useValue(db.dataExportsRepository)
    .overrideProvider(FeedbackRepository)
    .useValue({
      create: (_tx: unknown, row: NewFeedback) => {
        feedback.push(row);
        return Promise.resolve();
      },
    })
    .overrideProvider(SystemSettingsRepository)
    .useValue(db.settingsRepository)
    .overrideProvider(DevicesRepository)
    .useValue(devices.repository)
    .overrideProvider(NotificationPreferencesRepository)
    .useValue(preferences.repository)
    .overrideProvider(MessagesRepository)
    .useValue(messages.repository)
    .overrideProvider(StudentFilesRepository)
    .useValue(studentFiles.repository)
    .overrideProvider(PgRealtimeListener)
    .useValue({})
    .overrideProvider(REALTIME_PUBLISHER)
    .useFactory({
      factory: (hub: RealtimeHub) => new LocalRealtimePublisher(hub),
      inject: [RealtimeHub],
    })
    .overrideProvider(UserTokensRepository)
    .useValue(db.userTokensRepository)
    .overrideProvider(LoginSessionsRepository)
    .useValue(db.loginSessionsRepository)
    .overrideProvider(RefreshTokensRepository)
    .useValue(db.refreshTokensRepository)
    .overrideProvider(InvitesRepository)
    .useValue(invites.repository)
    .overrideProvider(LinksRepository)
    .useValue(links.repository)
    .overrideProvider(StudentProfilesRepository)
    .useValue(db.studentProfilesRepository)
    .overrideProvider(FilesRepository)
    .useValue(files.repository)
    .overrideProvider(OBJECT_STORAGE)
    .useValue(storage)
    .overrideProvider(CatalogRepository)
    .useValue(library.catalogRepository)
    .overrideProvider(ExercisesRepository)
    .useValue(library.exercisesRepository)
    .overrideProvider(AnamnesisRepository)
    .useValue(students.anamnesisRepository)
    .overrideProvider(HealthDataAccessRepository)
    .useValue(students.healthDataAccessRepository)
    .overrideProvider(BodyMeasurementsRepository)
    .useValue(students.bodyMeasurementsRepository)
    .overrideProvider(TrainerNotesRepository)
    .useValue(students.trainerNotesRepository)
    .overrideProvider(MESOCYCLE_REPOSITORY)
    .useValue(mesocycles)
    .overrideProvider(TEMPLATE_REPOSITORY)
    .useValue(templates)
    .overrideProvider(EXECUTED_SESSION_REPOSITORY)
    .useValue(executedSessions)
    .overrideProvider(SYNCED_MUTATION_REPOSITORY)
    .useValue(syncedMutations)
    .overrideProvider(SESSION_HISTORY_REPOSITORY)
    .useValue(executedSessions)
    .overrideProvider(SESSION_FACTS_READER)
    .useValue(executedSessions)
    .overrideProvider(GAMIFICATION_REPOSITORY)
    .useValue(gamification)
    .overrideProvider(TIMELINE_READER)
    .useValue(new InMemoryTimelineReader(executedSessions, mesocycles))
    .overrideProvider(DASHBOARD_READER)
    .useValue(new InMemoryDashboardReader(executedSessions))
    .overrideProvider(PERFORMED_SETS_READER)
    .useValue(
      new InMemoryPerformedSetsReader({
        sessions: executedSessions,
        exercise: (id) => library.exercises.find((e) => e.id === id),
      }),
    )
    .overrideProvider(NotificationsRepository)
    .useValue(notifications.repository)
    .overrideProvider(OutboxWriter)
    .useValue({
      append: (_tx: unknown, event: DomainEvent) => {
        outbox.push(event);
        return Promise.resolve(`evento-${outbox.length}`);
      },
    })
    .overrideProvider(VideosRepository)
    .useValue(videos.repository)
    .overrideProvider(MAILER)
    .useValue(db.mailer);
  if (options.clock) builder = builder.overrideProvider(CLOCK).useValue(options.clock);
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication<NestFastifyApplication>(
    createFastifyAdapter(new UuidV7Generator(new SystemClock()), {
      trustProxyHops: options.trustProxyHops ?? 0,
    }),
  );
  app.setGlobalPrefix('v1');
  app.useWebSocketAdapter(new WsAdapter(app));
  app.enableCors(corsOptions(app.get<AppConfig>(APP_CONFIG)));
  if (options.docs) setupDocs(app);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  return {
    app,
    db,
    invites,
    links,
    files,
    storage,
    library,
    students,
    mesocycles,
    templates,
    executedSessions,
    syncedMutations,
    outbox,
    notifications,
    gamification,
    devices,
    preferences,
    messages,
    studentFiles,
    feedback,
    videos,
  };
}

/** Token do último link enviado com esse modelo. */
export function lastLinkToken(db: InMemoryIdentity, template: string): string {
  const message = [...db.sentMail].reverse().find((mail) => mail.template === template);
  const token = message ? new URL(message.actionUrl).searchParams.get('token') : null;
  if (!token) throw new Error(`nenhum e-mail ${template} enviado`);
  return token;
}
