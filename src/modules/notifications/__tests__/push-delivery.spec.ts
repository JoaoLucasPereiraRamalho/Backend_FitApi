import { FixedClock } from '../../../platform/clock-and-ids/index.js';
import type { TransactionContext, UnitOfWork } from '../../../platform/database/index.js';
import type { PushMessage, PushOutcome, PushProvider } from '../../../platform/push/index.js';
import type { IdentityQueries, NotificationPreferences } from '../../identity/index.js';
import { PushDelivery } from '../push-delivery.js';
import { InMemoryNotifications } from './in-memory-notifications.js';

const USER = '00000000-0000-7000-8000-00000000000c';
const TOKEN = 'ExponentPushToken[ana]';
const OLD_TOKEN = 'ExponentPushToken[velho]';

const preferences = (): NotificationPreferences => ({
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
});

// 15:00 em São Paulo.
function setup(now = new Date('2026-11-22T18:00:00Z')) {
  const db = new InMemoryNotifications();
  const uow = {
    run: <T>(work: (tx: TransactionContext) => Promise<T>) => work({} as TransactionContext),
  } as unknown as UnitOfWork;
  const target = {
    timezone: 'America/Sao_Paulo',
    preferences: preferences(),
    tokens: [TOKEN, OLD_TOKEN],
  };
  const removed: string[][] = [];
  const identity = {
    pushTargetOf: () => Promise.resolve(target),
    removePushTokens: (tokens: string[]) => {
      removed.push(tokens);
      return Promise.resolve(tokens.length);
    },
  } as unknown as IdentityQueries;
  const sent: PushMessage[] = [];
  const push: PushProvider = {
    send: (messages) => {
      sent.push(...messages);
      return Promise.resolve(
        messages.map((m): PushOutcome =>
          m.to === OLD_TOKEN
            ? { token: m.to, status: 'INVALID_TOKEN' }
            : { token: m.to, status: 'SENT', ticketId: 't' },
        ),
      );
    },
  };
  const delivery = new PushDelivery(uow, db.repository, identity, push, new FixedClock(now));
  const add = (type: string, body: string | null = 'Corpo') => {
    const id = `00000000-0000-7000-b000-${String(db.rows.length + 1).padStart(12, '0')}`;
    db.rows.push({
      id,
      userId: USER,
      type: type as never,
      title: 'Título',
      body,
      target: { screen: 'CONVERSATION', params: { conversationId: 'c-1' } },
      createdAt: now,
      readAt: null,
      sourceEventId: null,
      pushedAt: null,
    });
    return id;
  };
  return { db, delivery, target, sent, removed, add };
}

describe('entrega de push', () => {
  it('envia para os aparelhos com a tela a abrir e apaga o token que o provedor recusou', async () => {
    const w = setup();
    const id = w.add('TRAINER_MESSAGE', 'Bora treinar?');

    expect(await w.delivery.deliver(id)).toBe('SENT');

    expect(w.sent).toEqual([
      {
        to: TOKEN,
        title: 'Título',
        body: 'Bora treinar?',
        data: { notificationId: id, screen: 'CONVERSATION', conversationId: 'c-1' },
      },
      expect.objectContaining({ to: OLD_TOKEN }),
    ]);
    expect(w.removed).toEqual([[OLD_TOKEN]]);
    expect(w.db.rows[0]!.pushedAt).not.toBeNull();
  });

  it('entrega repetida do mesmo evento não manda a push de novo', async () => {
    const w = setup();
    const id = w.add('BADGE_UNLOCKED');
    await w.delivery.deliver(id);
    expect(await w.delivery.deliver(id)).toBe('ALREADY_HANDLED');
    expect(w.sent).toHaveLength(2);
  });

  it('categoria desligada ou horário silencioso: sem push, mas a notificação fica tratada', async () => {
    const w = setup();
    w.target.preferences.categories.achievements = false;
    const id = w.add('BADGE_UNLOCKED');
    expect(await w.delivery.deliver(id)).toBe('SKIPPED');

    const night = setup(new Date('2026-11-23T02:30:00Z')); // 23:30 em São Paulo
    const late = night.add('TRAINER_MESSAGE');
    expect(await night.delivery.deliver(late)).toBe('SKIPPED');
    expect(w.sent).toEqual([]);
    expect(night.sent).toEqual([]);
    expect(night.db.rows[0]!.pushedAt).not.toBeNull();
  });

  it('messagePreview desligado: a push de mensagem vai sem o texto', async () => {
    const w = setup();
    w.target.preferences.messagePreview = false;
    await w.delivery.deliver(w.add('STUDENT_MESSAGE', 'Senti dor no joelho'));
    expect(w.sent[0]!.body).toBe('Você recebeu uma nova mensagem.');
  });

  it('sem aparelho registrado não chama o provedor', async () => {
    const w = setup();
    w.target.tokens = [];
    expect(await w.delivery.deliver(w.add('NEW_MESOCYCLE'))).toBe('NO_DEVICE');
    expect(w.sent).toEqual([]);
  });
});
