import {
  newMessageNotice,
  newWorkoutNotice,
  pushOnNotificationCreated,
  streakAtRiskNotice,
} from '../../../event-handlers.module.js';
import { FixedClock, SequentialIdGenerator } from '../../../platform/clock-and-ids/index.js';
import type { TransactionContext, UnitOfWork } from '../../../platform/database/index.js';
import type { DomainEvent, OutboxWriter, StoredEvent } from '../../../platform/outbox/index.js';
import type { PushMessage, PushProvider } from '../../../platform/push/index.js';
import type { IdentityQueries } from '../../identity/index.js';
import type { MessagingService } from '../../messaging/index.js';
import { Notifier } from '../notifier.js';
import { PushDelivery } from '../push-delivery.js';
import { reminderDue, WorkoutReminders } from '../workout-reminders.js';
import { InMemoryNotifications } from './in-memory-notifications.js';

const ANA = '00000000-0000-7000-8000-00000000000a';
const KENJI = '00000000-0000-7000-8000-00000000000b';

describe('lembrete de treino: quando vale', () => {
  it.each([
    { dia: 'MON', hora: 18 * 60 + 30, ok: true },
    { dia: 'MON', hora: 18 * 60 + 29, ok: false },
    { dia: 'MON', hora: 20 * 60 + 29, ok: true },
    { dia: 'MON', hora: 20 * 60 + 30, ok: false },
    { dia: 'TUE', hora: 18 * 60 + 45, ok: false },
  ])('$dia às $hora min', ({ dia, hora, ok }) => {
    expect(
      reminderDue({ time: '18:30', weekdays: ['MON', 'WED'] }, { weekday: dia, minute: hora }),
    ).toBe(ok);
  });
});

/** Notificador e push de verdade sobre tabelas em memória, com relógio fixo. */
function world(now: Date) {
  const db = new InMemoryNotifications();
  const clock = new FixedClock(now);
  const uow = {
    run: <T>(work: (tx: TransactionContext) => Promise<T>) => work({} as TransactionContext),
  } as unknown as UnitOfWork;
  const events: StoredEvent[] = [];
  const outbox = {
    append: (_tx: unknown, event: DomainEvent) => {
      const id = `00000000-0000-7000-e000-${String(events.length + 1).padStart(12, '0')}`;
      events.push({
        id,
        type: event.type,
        payload: event.payload as StoredEvent['payload'],
        occurredAt: now,
      });
      return Promise.resolve(id);
    },
  } as unknown as OutboxWriter;
  const ids = new SequentialIdGenerator(
    Array.from(
      { length: 50 },
      (_, i) => `00000000-0000-7000-b000-${String(i + 1).padStart(12, '0')}`,
    ),
  );
  const notifier = new Notifier(uow, db.repository, clock, ids, outbox);
  const sentOn = new Map<string, string>();
  const identity = {
    reminderCandidates: (after: string | null) =>
      Promise.resolve(
        after
          ? []
          : [
              {
                userId: ANA,
                timezone: 'America/Sao_Paulo',
                time: '18:30',
                weekdays: ['MON', 'FRI'],
              },
              { userId: KENJI, timezone: 'Asia/Tokyo', time: '07:00', weekdays: ['TUE'] },
            ],
      ),
    markReminderSent: (userId: string, localDate: string) => {
      if (sentOn.get(userId) === localDate) return Promise.resolve(false);
      sentOn.set(userId, localDate);
      return Promise.resolve(true);
    },
    pushTargetOf: () =>
      Promise.resolve({
        timezone: 'America/Sao_Paulo',
        preferences: {
          categories: {
            newWorkout: true,
            messages: true,
            workoutReminder: true,
            streakAtRisk: true,
            achievements: true,
          },
          workoutReminder: { time: null, weekdays: [] },
          quietHours: { start: '22:00', end: '08:00' },
          messagePreview: true,
        },
        tokens: ['ExponentPushToken[ana]'],
      }),
    removePushTokens: () => Promise.resolve(0),
  } as unknown as IdentityQueries;
  const pushes: PushMessage[] = [];
  const push: PushProvider = {
    send: (messages) => {
      pushes.push(...messages);
      return Promise.resolve(
        messages.map((m) => ({ token: m.to, status: 'SENT' as const, ticketId: null })),
      );
    },
  };
  const delivery = new PushDelivery(uow, db.repository, identity, push, clock);
  /** O que o outbox-dispatch faria: entrega os NotificationCreated pendentes (duas vezes, de propósito). */
  const dispatchPushes = async () => {
    const handler = pushOnNotificationCreated(delivery);
    for (const event of events.filter((e) => e.type === handler.eventType)) {
      await handler.handle(event);
      await handler.handle(event);
    }
  };
  return { db, clock, notifier, identity, events, pushes, dispatchPushes };
}

describe('workout-reminder e entrega por push', () => {
  it('cada aluno recebe um lembrete por dia, no horário do fuso dele, e uma push', async () => {
    // Segunda 23/11, 18:45 em São Paulo = terça 06:45 em Tóquio.
    const w = world(new Date('2026-11-23T21:45:00Z'));
    const reminders = new WorkoutReminders(w.identity, w.notifier, w.clock);

    expect(await reminders.execute()).toBe(1);
    w.clock.set(new Date('2026-11-23T22:00:00Z')); // Tóquio 07:00 de terça
    expect(await reminders.execute()).toBe(1);
    w.clock.set(new Date('2026-11-23T22:15:00Z'));
    expect(await reminders.execute()).toBe(0);
    await w.dispatchPushes();

    expect(w.db.rows.map((row) => [row.userId, row.type])).toEqual([
      [ANA, 'WORKOUT_REMINDER'],
      [KENJI, 'WORKOUT_REMINDER'],
    ]);
    expect(w.pushes).toHaveLength(2);
  });

  it('sequência em risco e novo treino: exatamente uma notificação e uma push cada', async () => {
    const w = world(new Date('2026-11-20T21:10:00Z'));
    const atRisk: StoredEvent = {
      id: '00000000-0000-7000-c000-000000000001',
      type: 'StreakAtRisk',
      payload: { studentId: ANA, weekStart: '2026-11-16', currentStreak: 3, missingDays: 2 },
      occurredAt: w.clock.now(),
    };
    const activated: StoredEvent = {
      id: '00000000-0000-7000-c000-000000000002',
      type: 'MesocycleActivated',
      payload: { mesocycleId: '00000000-0000-7000-9e60-000000000001', studentId: ANA },
      occurredAt: w.clock.now(),
    };

    for (let attempt = 0; attempt < 2; attempt += 1) {
      await streakAtRiskNotice(w.notifier).handle(atRisk);
      await newWorkoutNotice(w.notifier).handle(activated);
    }
    await w.dispatchPushes();

    expect(w.db.rows.map((row) => row.type)).toEqual(['STREAK_AT_RISK', 'NEW_MESOCYCLE']);
    expect(w.pushes.map((push) => push.data.screen)).toEqual(['ACHIEVEMENTS', 'WORKOUTS']);
  });
});

describe('mensagem nova → notificação e push', () => {
  const CONVERSATION = '00000000-0000-7000-8900-000000000001';
  const messaging = (text: string, role: 'TRAINER' | 'STUDENT') =>
    ({
      messageForNotice: () =>
        Promise.resolve({
          id: 'm1',
          conversationId: CONVERSATION,
          sender: { id: KENJI, name: 'João Silva', role },
          text,
          sentAt: '2026-11-20T21:00:00.000Z',
          readAt: null,
          status: 'SENT',
        }),
    }) as unknown as MessagingService;
  const event = (recipientOnline: boolean, n = 1): StoredEvent => ({
    id: `00000000-0000-7000-c000-00000000010${n}`,
    type: 'MessageCreated',
    payload: {
      messageId: '00000000-0000-7000-aa00-000000000001',
      conversationId: CONVERSATION,
      senderId: KENJI,
      recipientId: ANA,
      recipientOnline,
    },
    occurredAt: new Date('2026-11-20T21:00:00Z'),
  });

  it('destinatário desconectado: notificação de mensagem do treinador, com a conversa e uma push', async () => {
    const w = world(new Date('2026-11-20T21:00:05Z'));
    const handler = newMessageNotice(w.notifier, messaging('a'.repeat(200), 'TRAINER'));
    await handler.handle(event(false));
    await handler.handle(event(false));
    await w.dispatchPushes();

    expect(w.db.rows).toHaveLength(1);
    expect(w.db.rows[0]).toMatchObject({
      userId: ANA,
      type: 'TRAINER_MESSAGE',
      title: 'Nova mensagem de João Silva',
      target: { screen: 'CONVERSATION', params: { conversationId: CONVERSATION } },
    });
    expect(w.db.rows[0]!.body).toHaveLength(140);
    expect(w.pushes.map((p) => p.data.screen)).toEqual(['CONVERSATION']);
  });

  it('destinatário conectado: só a notificação do app, sem push', async () => {
    const w = world(new Date('2026-11-20T21:00:05Z'));
    await newMessageNotice(w.notifier, messaging('Oi', 'STUDENT')).handle(event(true));
    await w.dispatchPushes();
    expect(w.db.rows.map((row) => row.type)).toEqual(['STUDENT_MESSAGE']);
    expect(w.pushes).toEqual([]);
  });
});
