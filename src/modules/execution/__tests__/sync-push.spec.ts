import {
  batch,
  ITEM_B,
  m,
  newSessionId,
  OTHER_STUDENT,
  pushWorld,
  ROW,
  STUDENT,
} from './push-setup.js';

const statuses = (results: { status: string }[]) => results.map((r) => r.status);

describe('POST /sync/push (caso de uso)', () => {
  it('o mesmo lote enviado 10 vezes grava uma vez', async () => {
    const { push, sessions, keys } = pushWorld();
    const id = newSessionId();
    const lote = batch(
      m.start(id),
      m.set(id, { setNumber: 1 }),
      m.set(id, { setNumber: 2 }),
      m.finish(id),
    );

    const first = await push.execute(STUDENT, lote);
    for (let i = 0; i < 9; i++) {
      expect(statuses(await push.execute(STUDENT, lote))).toEqual(Array(4).fill('DUPLICATE'));
    }

    expect(statuses(first)).toEqual(['APPLIED', 'APPLIED', 'APPLIED', 'APPLIED']);
    expect(sessions.list()).toHaveLength(1);
    expect(sessions.list()[0]?.sets).toHaveLength(2);
    expect(keys.keys.size).toBe(4);
  });

  it('mutação inválida no meio não impede as outras; o reenvio dela é DUPLICATE', async () => {
    const { push, sessions } = pushWorld();
    const id = newSessionId();
    const bad = m.set(id, { reps: 0 });
    const lote = batch(m.start(id), bad, m.set(id, { setNumber: 2 }));

    const results = await push.execute(STUDENT, lote);

    expect(statuses(results)).toEqual(['APPLIED', 'REJECTED', 'APPLIED']);
    expect(results[1]).toMatchObject({
      error: { code: 'VALIDATION_ERROR', details: [expect.objectContaining({ field: 'reps' })] },
    });
    expect(sessions.list()[0]?.sets).toHaveLength(1);
    expect(statuses(await push.execute(STUDENT, batch(bad)))).toEqual(['DUPLICATE']);
  });

  it('série antes do início é DEFERRED e não grava a chave; depois do início é aplicada', async () => {
    const { push, keys } = pushWorld();
    const id = newSessionId();
    const early = m.set(id);

    expect(statuses(await push.execute(STUDENT, batch(early)))).toEqual(['DEFERRED']);
    expect(keys.keys.has(early.clientMutationId)).toBe(false);
    expect(statuses(await push.execute(STUDENT, batch(m.start(id), early)))).toEqual([
      'APPLIED',
      'APPLIED',
    ]);
  });

  it('segunda sessão em andamento é recusada com ACTIVE_SESSION_EXISTS', async () => {
    const { push } = pushWorld();
    const first = newSessionId();
    await push.execute(STUDENT, batch(m.start(first)));

    const [result] = await push.execute(STUDENT, batch(m.start(newSessionId())));

    expect(result).toMatchObject({
      status: 'REJECTED',
      error: { code: 'ACTIVE_SESSION_EXISTS', details: [{ activeSessionId: first }] },
    });
  });

  it('finalizar devolve o resumo calculado no servidor, sem decidir a gamificação', async () => {
    const { push } = pushWorld();
    const id = newSessionId();
    const results = await push.execute(
      STUDENT,
      batch(
        m.start(id),
        m.set(id, { loadKg: 80, reps: 10 }),
        m.set(id, { prescribedItemId: ITEM_B, exerciseId: ROW, loadKg: 50, reps: 12 }),
        m.finish(id, 7, '2026-11-22T20:50:00Z'),
      ),
    );

    expect(results[3]).toMatchObject({
      status: 'APPLIED',
      sessionSummary: {
        sessionId: id,
        durationSeconds: 3000,
        volumeKg: 1400,
        completedSets: 2,
        prescribedSets: 5,
        countedForGamification: null,
        unlockedBadges: [],
      },
    });
  });

  it('sessão de outro aluno é 404; tipo fora da fila e payload inválido são recusados', async () => {
    const { push } = pushWorld();
    const id = newSessionId();
    await push.execute(STUDENT, batch(m.start(id)));

    const results = await push.execute(
      OTHER_STUDENT,
      batch(
        m.set(id),
        m.of('MESSAGE_SEND', { conversationId: id, messageId: id, text: 'oi' }),
        m.of('SET_UPSERT', { sessionId: 'não-é-uuid' }),
      ),
    );

    expect(results.map((r) => (r.status === 'REJECTED' ? r.error.code : r.status))).toEqual([
      'NOT_FOUND',
      'VALIDATION_ERROR',
      'VALIDATION_ERROR',
    ]);
    expect(results[2]).toMatchObject({
      error: {
        details: expect.arrayContaining([expect.objectContaining({ field: 'payload.sessionId' })]),
      },
    });
  });

  it('sessão prescrita que não é do aluno: 404', async () => {
    const { push } = pushWorld();
    const start = m.start(newSessionId());
    start.payload.prescribedSessionId = '00000000-0000-7000-9e00-000000000099';
    const [result] = await push.execute(STUDENT, batch(start));
    expect(result).toMatchObject({ status: 'REJECTED', error: { code: 'NOT_FOUND' } });
  });
});
