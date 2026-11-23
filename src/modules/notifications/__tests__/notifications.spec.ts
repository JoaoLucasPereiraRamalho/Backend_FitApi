import { FixedClock, SequentialIdGenerator } from '../../../platform/clock-and-ids/index.js';
import type { TransactionContext, UnitOfWork } from '../../../platform/database/index.js';
import type { PrismaService } from '../../../platform/database/index.js';
import {
  OutboxDispatcher,
  type DomainEvent,
  type OutboxWriter,
  type StoredEvent,
} from '../../../platform/outbox/index.js';
import type { AuthenticatedUser } from '../../../shared-kernel/auth/index.js';
import {
  badgeUnlockedNotice,
  newWorkoutNotice,
  streakAtRiskNotice,
  streakBrokenNotice,
} from '../../../event-handlers.module.js';
import { NotificationsService } from '../notifications.service.js';
import { Notifier } from '../notifier.js';
import { InMemoryNotifications } from './in-memory-notifications.js';

const NOW = new Date('2026-11-22T12:00:00Z');
const STUDENT = '00000000-0000-7000-8000-00000000000c';
const OTHER = '00000000-0000-7000-8000-00000000000d';
const MESOCYCLE = '00000000-0000-7000-8000-0000000000e1';
const student: AuthenticatedUser = { id: STUDENT, role: 'STUDENT', sessionId: 's' };

function setup() {
  const db = new InMemoryNotifications();
  const uow = {
    run: <T>(work: (tx: TransactionContext) => Promise<T>) => work({} as TransactionContext),
  } as unknown as UnitOfWork;
  const clock = new FixedClock(NOW);
  const ids = new SequentialIdGenerator(
    Array.from(
      { length: 30 },
      (_, i) => `00000000-0000-7000-b000-${String(i + 1).padStart(12, '0')}`,
    ),
  );
  const events: DomainEvent[] = [];
  const outbox = {
    append: (_tx: unknown, event: DomainEvent) => {
      events.push(event);
      return Promise.resolve(`evento-${events.length}`);
    },
  } as unknown as OutboxWriter;
  const notifier = new Notifier(uow, db.repository, clock, ids, outbox);
  const service = new NotificationsService(uow, db.repository, clock);
  return { db, notifier, service, events };
}

/** Outbox falso com a mesma forma do Prisma usada pelo despachante. */
function fakeOutbox(events: StoredEvent[]) {
  const state = events.map((event) => ({
    ...event,
    dispatchedAt: null as Date | null,
    attempts: 0,
  }));
  const prisma = {
    outboxEvent: {
      findMany: () =>
        Promise.resolve(state.filter((row) => row.dispatchedAt === null && row.attempts < 10)),
      update: ({ where, data }: { where: { id: string }; data: { dispatchedAt?: Date } }) => {
        const row = state.find((item) => item.id === where.id)!;
        row.attempts += 1;
        if (data.dispatchedAt) row.dispatchedAt = data.dispatchedAt;
        return Promise.resolve(row);
      },
    },
  } as unknown as PrismaService;
  return { state, prisma };
}

const activated = (id: string): StoredEvent => ({
  id,
  type: 'MesocycleActivated',
  payload: {
    mesocycleId: MESOCYCLE,
    studentId: STUDENT,
    ownerId: OTHER,
    archivedMesocycleId: null,
  },
  occurredAt: NOW,
});

describe('notificação de novo treino', () => {
  it('a ativação gera exatamente uma notificação, mesmo se o evento for entregue de novo', async () => {
    const { db, notifier } = setup();
    const { prisma, state } = fakeOutbox([activated('00000000-0000-7000-c000-000000000001')]);
    const dispatcher = new OutboxDispatcher(
      prisma,
      [newWorkoutNotice(notifier)],
      new FixedClock(NOW),
    );

    expect(await dispatcher.dispatchPending()).toEqual({ delivered: 1, failed: 0 });
    // Entrega repetida (ex.: o worker caiu antes de marcar como entregue).
    state[0]!.dispatchedAt = null;
    await dispatcher.dispatchPending();

    expect(db.rows).toHaveLength(1);
    expect(db.rows[0]).toMatchObject({
      userId: STUDENT,
      type: 'NEW_MESOCYCLE',
      title: 'Novo treino disponível',
      target: { screen: 'WORKOUTS', params: { mesocycleId: MESOCYCLE } },
    });
  });

  it('BadgeUnlocked vira aviso de conquista, uma vez só por evento', async () => {
    const { db, notifier } = setup();
    const handler = badgeUnlockedNotice(notifier);
    const event: StoredEvent = {
      id: '00000000-0000-7000-c000-0000000000b1',
      type: 'BadgeUnlocked',
      payload: {
        studentId: STUDENT,
        badgeKey: 'IRON_ROUTINE',
        badgeName: 'Fera da Rotina',
        unlockedAt: NOW.toISOString(),
      },
      occurredAt: NOW,
    };

    await handler.handle(event);
    await handler.handle(event);

    expect(db.rows).toHaveLength(1);
    expect(db.rows[0]).toMatchObject({
      userId: STUDENT,
      type: 'BADGE_UNLOCKED',
      title: 'Nova conquista',
      body: 'Você desbloqueou o badge Fera da Rotina.',
      target: { screen: 'ACHIEVEMENTS', params: { badgeKey: 'IRON_ROUTINE' } },
    });
  });

  it('WeekClosed avisa só quando uma sequência foi perdida', async () => {
    const { db, notifier } = setup();
    const handler = streakBrokenNotice(notifier);
    const closed = (id: string, brokenStreak: number): StoredEvent => ({
      id,
      type: 'WeekClosed',
      payload: {
        studentId: STUDENT,
        weekStart: '2026-11-16',
        completed: brokenStreak === 0,
        currentStreak: 0,
        brokenStreak,
      },
      occurredAt: NOW,
    });

    await handler.handle(closed('00000000-0000-7000-c000-0000000000c1', 0));
    await handler.handle(closed('00000000-0000-7000-c000-0000000000c2', 4));

    expect(db.rows).toHaveLength(1);
    expect(db.rows[0]).toMatchObject({
      type: 'STREAK_BROKEN',
      body: 'Você chegou a 4 semana(s) seguidas. Que tal começar outra hoje?',
    });
  });

  it('StreakAtRisk vira lembrete de treinar hoje', async () => {
    const { db, notifier } = setup();
    await streakAtRiskNotice(notifier).handle({
      id: '00000000-0000-7000-c000-0000000000d1',
      type: 'StreakAtRisk',
      payload: { studentId: STUDENT, weekStart: '2026-11-16', currentStreak: 3, missingDays: 1 },
      occurredAt: NOW,
    });
    expect(db.rows[0]).toMatchObject({
      type: 'STREAK_AT_RISK',
      title: 'Sua sequência está em risco',
      body: 'Falta 1 treino para fechar a semana. Treine hoje para manter a sequência.',
    });
  });

  it('cria a notificação e pede a push uma vez só por evento de origem', async () => {
    const { notifier, events } = setup();
    const command = {
      userId: STUDENT,
      type: 'NEW_MESOCYCLE' as const,
      title: 'Novo treino disponível',
      target: { screen: 'WORKOUTS' },
      sourceEventId: '00000000-0000-7000-c000-0000000000e9',
    };

    expect(await notifier.notify(command)).toBe(true);
    expect(await notifier.notify(command)).toBe(false);

    expect(events).toEqual([
      {
        type: 'NotificationCreated',
        payload: {
          notificationId: expect.any(String) as string,
          userId: STUDENT,
          type: 'NEW_MESOCYCLE',
        },
      },
    ]);
  });

  it('consumidor que falha não marca o evento como entregue e conta a tentativa', async () => {
    const { prisma, state } = fakeOutbox([activated('00000000-0000-7000-c000-000000000002')]);
    const failing = {
      eventType: 'MesocycleActivated',
      handle: () => Promise.reject(new Error('fora do ar')),
    };
    const dispatcher = new OutboxDispatcher(prisma, [failing], new FixedClock(NOW));

    expect(await dispatcher.dispatchPending()).toEqual({ delivered: 0, failed: 1 });
    expect(state[0]).toMatchObject({ dispatchedAt: null, attempts: 1 });
  });
});

describe('sino de notificações', () => {
  it('lista as do usuário (mais recentes antes), conta as não lidas e marca como lidas', async () => {
    const { db, notifier, service } = setup();
    await notifier.notify({
      userId: STUDENT,
      type: 'NEW_MESOCYCLE',
      title: 'Um',
      target: { screen: 'WORKOUTS' },
    });
    await notifier.notify({
      userId: STUDENT,
      type: 'NEW_MESOCYCLE',
      title: 'Dois',
      target: { screen: 'WORKOUTS' },
    });
    await notifier.notify({
      userId: OTHER,
      type: 'NEW_MESOCYCLE',
      title: 'De outro',
      target: { screen: 'HOME' },
    });

    const page = await service.list(student, { limit: 20, unread: false });
    expect(page.data.map((item) => item.title)).toEqual(['Dois', 'Um']);
    expect(await service.unreadCount(student)).toEqual({ unread: 2 });

    const otherId = db.rows.find((row) => row.userId === OTHER)!.id;
    expect(await service.markRead(student, { ids: [page.data[0]!.id, otherId] })).toEqual({
      marked: 1,
    });
    expect(await service.unreadCount(student)).toEqual({ unread: 1 });
    expect(
      (await service.list(student, { limit: 20, unread: true })).data.map((i) => i.title),
    ).toEqual(['Um']);
    expect(await service.markRead(student, { all: true })).toEqual({ marked: 1 });
    expect(db.rows.find((row) => row.userId === OTHER)?.readAt).toBeNull();
  });
});
