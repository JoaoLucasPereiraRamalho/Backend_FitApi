import { videoNotices } from '../../src/event-handlers.module.js';
import type { IdentityQueries } from '../../src/modules/identity/index.js';
import type { ExerciseQueries } from '../../src/modules/library/index.js';
import type { Notifier, NotifyCommand } from '../../src/modules/notifications/index.js';
import type { StoredEvent } from '../../src/platform/outbox/index.js';

const payload = {
  videoId: '0193fa00-0000-7000-8000-000000000001',
  studentId: '0193a100-0000-7000-8000-000000000002',
  trainerId: '0193a100-0000-7000-8000-000000000003',
  exerciseId: '0193f700-0000-7000-8000-000000000004',
};
const event = (type: string): StoredEvent => ({
  id: '0193e000-0000-7000-8000-000000000009',
  type,
  payload,
  occurredAt: new Date('2026-12-06T12:00:00Z'),
});

describe('avisos dos vídeos (outbox)', () => {
  const sent: NotifyCommand[] = [];
  const notifier = {
    notify: (command: NotifyCommand) => {
      sent.push(command);
      return Promise.resolve(true);
    },
  } as unknown as Notifier;
  const identity = {
    getUserSummaries: () =>
      Promise.resolve(new Map([[payload.studentId, { name: 'Lucas Andrade' }]])),
  } as unknown as IdentityQueries;
  const exercises = {
    cards: () => Promise.resolve(new Map([[payload.exerciseId, { name: 'Agachamento livre' }]])),
  } as unknown as ExerciseQueries;
  const [submitted, reviewed] = videoNotices(notifier, identity, exercises);

  beforeEach(() => {
    sent.length = 0;
  });

  it('VideoSubmitted avisa o treinador, com o nome do aluno e o exercício', async () => {
    await submitted!.handle(event('VideoSubmitted'));

    expect(sent).toEqual([
      {
        userId: payload.trainerId,
        type: 'VIDEO_SUBMITTED',
        title: 'Novo vídeo de Lucas Andrade',
        body: 'Agachamento livre',
        target: { screen: 'VIDEO', params: { videoId: payload.videoId } },
        sourceEventId: '0193e000-0000-7000-8000-000000000009',
      },
    ]);
  });

  it('VideoReviewed avisa o aluno', async () => {
    await reviewed!.handle(event('VideoReviewed'));

    expect(sent[0]).toMatchObject({
      userId: payload.studentId,
      type: 'VIDEO_REVIEWED',
      title: 'Seu treinador revisou um vídeo',
      target: { screen: 'VIDEO', params: { videoId: payload.videoId } },
    });
  });
});
