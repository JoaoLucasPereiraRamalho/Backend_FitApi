import 'dotenv/config';
import { FakeObjectStorage } from '../../src/modules/files/__tests__/in-memory-files.js';
import type { IdentityQueries } from '../../src/modules/identity/index.js';
import { RetentionCleanupJob } from '../../src/modules/identity/retention-cleanup.job.js';
import { SystemSettingsRepository } from '../../src/modules/identity/system-settings.repository.js';
import { NotificationsRetentionJob } from '../../src/modules/notifications/notifications-retention.job.js';
import { FixedClock, UuidV7Generator } from '../../src/platform/clock-and-ids/index.js';
import { loadConfig } from '../../src/platform/config/index.js';
import { PrismaService, UnitOfWork } from '../../src/platform/database/index.js';

const NOW = new Date('2026-11-23T03:15:00Z');
const DAY = 86_400_000;
const ago = (days: number) => new Date(NOW.getTime() - days * DAY);
const ids = new UuidV7Generator(new FixedClock(NOW));

describe('retenção (PostgreSQL)', () => {
  let prisma: PrismaService;
  const userId = ids.next();
  const oldSession = ids.next();
  const recentSession = ids.next();
  const expiredExport = ids.next();
  const liveExport = ids.next();

  beforeAll(async () => {
    prisma = new PrismaService(loadConfig(process.env));
    await prisma.onModuleInit();
    await prisma.user.create({
      data: {
        id: userId,
        name: 'Retenção',
        email: `${userId}@teste.local`,
        role: 'STUDENT',
        timezone: 'America/Sao_Paulo',
        createdAt: ago(400),
        updatedAt: ago(400),
      },
    });
    const session = (id: string, revokedAt: Date | null) => ({
      id,
      userId,
      client: 'MOBILE' as const,
      createdAt: ago(200),
      lastUsedAt: ago(150),
      expiresAt: NOW,
      revokedAt,
    });
    await prisma.loginSession.createMany({
      data: [session(oldSession, ago(120)), session(recentSession, ago(10))],
    });
    await prisma.userToken.createMany({
      data: [
        {
          id: ids.next(),
          userId,
          purpose: 'PASSWORD_RESET',
          tokenHash: `a-${userId}`,
          createdAt: ago(60),
          expiresAt: ago(59),
          usedAt: ago(59),
        },
        {
          id: ids.next(),
          userId,
          purpose: 'PASSWORD_RESET',
          tokenHash: `b-${userId}`,
          createdAt: ago(1),
          expiresAt: NOW,
          usedAt: null,
        },
      ],
    });
    await prisma.dataExport.createMany({
      data: [
        {
          id: expiredExport,
          userId,
          status: 'READY',
          requestedAt: ago(9),
          fileKey: `exports/${userId}/old.json`,
          expiresAt: ago(2),
        },
        {
          id: liveExport,
          userId,
          status: 'READY',
          requestedAt: ago(1),
          fileKey: `exports/${userId}/new.json`,
          expiresAt: ago(-6),
        },
      ],
    });
    await prisma.notification.createMany({
      data: [
        {
          id: ids.next(),
          userId,
          type: 'BADGE_UNLOCKED',
          title: 'velha',
          target: {},
          createdAt: ago(300),
          readAt: ago(200),
        },
        {
          id: ids.next(),
          userId,
          type: 'BADGE_UNLOCKED',
          title: 'não lida',
          target: {},
          createdAt: ago(300),
          readAt: null,
        },
        {
          id: ids.next(),
          userId,
          type: 'BADGE_UNLOCKED',
          title: 'recente',
          target: {},
          createdAt: ago(20),
          readAt: ago(10),
        },
      ],
    });
  });

  afterAll(async () => {
    await prisma.notification.deleteMany({ where: { userId } });
    await prisma.dataExport.deleteMany({ where: { userId } });
    await prisma.userToken.deleteMany({ where: { userId } });
    await prisma.loginSession.deleteMany({ where: { userId } });
    await prisma.user.delete({ where: { id: userId } });
    await prisma.onModuleDestroy();
  });

  it('apaga só o que passou do prazo, e o arquivo da exportação vencida', async () => {
    const storage = new FakeObjectStorage();
    const clock = new FixedClock(NOW);
    const identity = new RetentionCleanupJob(
      new UnitOfWork(prisma),
      new SystemSettingsRepository(),
      storage,
      clock,
    );
    await identity.run();

    const sessions = await prisma.loginSession.findMany({ where: { userId } });
    expect(sessions.map((s) => s.id)).toEqual([recentSession]);
    expect(await prisma.userToken.count({ where: { userId } })).toBe(1);
    expect((await prisma.dataExport.findMany({ where: { userId } })).map((e) => e.id)).toEqual([
      liveExport,
    ]);
    expect(storage.deleted).toEqual([`exports/${userId}/old.json`]);

    const notifications = new NotificationsRetentionJob(
      new UnitOfWork(prisma),
      {
        getNotificationRetentionSettings: () =>
          Promise.resolve({ retentionReadNotificationsDays: 180 }),
      } as unknown as IdentityQueries,
      clock,
    );
    await notifications.run();
    const titles = (await prisma.notification.findMany({ where: { userId } })).map((n) => n.title);
    expect(titles.sort()).toEqual(['não lida', 'recente']);
  });
});
