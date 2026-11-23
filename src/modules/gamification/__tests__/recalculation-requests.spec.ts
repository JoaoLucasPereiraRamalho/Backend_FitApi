import type { StoredEvent } from '../../../platform/outbox/index.js';
import type { JobSender } from '../../../platform/queue/index.js';
import {
  recalculateOnLateSync,
  recalculateOnSessionCorrected,
  recalculateOnSessionFinished,
} from '../infrastructure/recalculation-requests.js';

const STUDENT = '00000000-0000-7000-8000-000000000003';

const sessionFinished = (payload: Record<string, unknown>): StoredEvent => ({
  id: '00000000-0000-7000-e000-000000000001',
  type: 'SessionFinished',
  payload: payload as StoredEvent['payload'],
  occurredAt: new Date('2026-11-22T21:00:00Z'),
});

describe('SessionFinished → recálculo da gamificação', () => {
  it('enfileira o recálculo do aluno com a chave dele (um por aluno por vez)', async () => {
    const sender: JobSender = { send: vi.fn().mockResolvedValue('job-1') };
    const handler = recalculateOnSessionFinished(sender);

    await handler.handle(sessionFinished({ sessionId: STUDENT, studentId: STUDENT }));

    expect(handler.eventType).toBe('SessionFinished');
    expect(sender.send).toHaveBeenCalledWith(
      'gamification-recalculate',
      { studentId: STUDENT },
      { singletonKey: STUDENT },
    );
  });

  it('SessionCorrected (série corrigida, sessão excluída) também pede o recálculo', async () => {
    const sender: JobSender = { send: vi.fn().mockResolvedValue(null) };
    const handler = recalculateOnSessionCorrected(sender);

    await handler.handle({ ...sessionFinished({ studentId: STUDENT }), type: 'SessionCorrected' });

    expect(handler.eventType).toBe('SessionCorrected');
    expect(sender.send).toHaveBeenCalledWith(
      'gamification-recalculate',
      { studentId: STUDENT },
      { singletonKey: STUDENT },
    );
  });

  it('SessionLateSynced pede o late-sync-recalc do aluno', async () => {
    const sender: JobSender = { send: vi.fn().mockResolvedValue('job') };
    const payload = { sessionId: STUDENT, studentId: STUDENT, localDate: '2026-11-20' };
    await recalculateOnLateSync(sender).handle({
      ...sessionFinished(payload),
      type: 'SessionLateSynced',
    });
    expect(sender.send).toHaveBeenCalledWith('late-sync-recalc', payload, {
      singletonKey: STUDENT,
    });
  });

  it('falha ao enfileirar sobe para o outbox tentar de novo', async () => {
    const sender: JobSender = { send: vi.fn().mockRejectedValue(new Error('fila fora')) };
    const handler = recalculateOnSessionFinished(sender);

    await expect(handler.handle(sessionFinished({ studentId: STUDENT }))).rejects.toThrow(
      'fila fora',
    );
  });
});
