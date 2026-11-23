import 'dotenv/config';
import { newWorkoutNotice } from '../../src/event-handlers.module.js';
import { NotificationsRepository } from '../../src/modules/notifications/notifications.repository.js';
import { Notifier } from '../../src/modules/notifications/notifier.js';
import { FixedClock, UuidV7Generator } from '../../src/platform/clock-and-ids/index.js';
import { loadConfig } from '../../src/platform/config/index.js';
import { PrismaService, UnitOfWork } from '../../src/platform/database/index.js';
import { OutboxDispatcher, OutboxWriter } from '../../src/platform/outbox/index.js';

const NOW = new Date('2026-11-22T12:00:00Z');
const ids = new UuidV7Generator(new FixedClock(NOW));

/** Evento no outbox → despacho → uma notificação, mesmo despachando de novo. */
describe('entrega de MesocycleActivated (PostgreSQL)', () => {
  let prisma: PrismaService;
  const studentId = ids.next();

  beforeAll(async () => {
    prisma = new PrismaService(loadConfig(process.env));
    await prisma.onModuleInit();
    await prisma.user.create({
      data: {
        id: studentId,
        name: 'Aluno',
        email: `${studentId}@teste.local`,
        role: 'STUDENT',
        timezone: 'America/Sao_Paulo',
        createdAt: NOW,
        updatedAt: NOW,
      },
    });
  });

  afterAll(async () => {
    await prisma.notification.deleteMany({ where: { userId: studentId } });
    await prisma.outboxEvent.deleteMany({
      where: { payload: { path: ['studentId'], equals: studentId } },
    });
    await prisma.user.delete({ where: { id: studentId } });
    await prisma.onModuleDestroy();
  });

  it('gera exatamente uma notificação para o aluno', async () => {
    const clock = new FixedClock(NOW);
    const eventId = await prisma.$transaction((tx) =>
      new OutboxWriter(clock, ids).append(tx, {
        type: 'MesocycleActivated',
        payload: {
          mesocycleId: ids.next(),
          studentId,
          ownerId: ids.next(),
          archivedMesocycleId: null,
        },
      }),
    );
    const notifier = new Notifier(
      new UnitOfWork(prisma),
      new NotificationsRepository(),
      clock,
      ids,
      new OutboxWriter(clock, ids),
    );
    const dispatcher = new OutboxDispatcher(prisma, [newWorkoutNotice(notifier)], clock);

    await dispatcher.dispatchPending();
    await prisma.outboxEvent.update({ where: { id: eventId }, data: { dispatchedAt: null } });
    await dispatcher.dispatchPending();

    expect(await prisma.notification.count({ where: { userId: studentId } })).toBe(1);
    expect(await prisma.outboxEvent.findUnique({ where: { id: eventId } })).toMatchObject({
      attempts: 2,
    });
  });
});
