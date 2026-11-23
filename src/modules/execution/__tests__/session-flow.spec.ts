import type { SessionFinishedHook } from '../application/ports/session-finished.hook.js';
import {
  batch,
  DB_BENCH,
  ITEM_A,
  ITEM_B,
  m,
  newSessionId,
  pushWorld,
  ROW,
  STUDENT,
} from './push-setup.js';

const codes = (results: { status: string; error?: { code: string } }[]) =>
  results.map((r) => r.error?.code ?? r.status);

describe('fluxo da sessão: iniciar → registrar → finalizar', () => {
  it('troca por alternativa, pula, anota, corrige e apaga série, e finaliza', async () => {
    const { push, sessions } = pushWorld();
    const id = newSessionId();
    const wrongSet = m.set(id, { setNumber: 3, reps: 4 });
    const fixed = { ...m.set(id), payload: { ...wrongSet.payload, reps: 6 } };

    const results = await push.execute(
      STUDENT,
      batch(
        m.start(id),
        m.of('EXERCISE_SUBSTITUTE', {
          sessionId: id,
          prescribedItemId: ITEM_A,
          substituteExerciseId: DB_BENCH,
        }),
        m.set(id, { exerciseId: DB_BENCH, setNumber: 1 }),
        m.set(id, { exerciseId: DB_BENCH, setNumber: 2 }),
        { ...wrongSet, payload: { ...wrongSet.payload, exerciseId: DB_BENCH } },
        { ...fixed, payload: { ...fixed.payload, exerciseId: DB_BENCH } },
        m.of('EXERCISE_NOTE', { sessionId: id, prescribedItemId: ITEM_A, text: 'Ombro ok.' }),
        m.set(id, { prescribedItemId: ITEM_B, exerciseId: ROW }),
        m.of('SET_DELETE', {
          sessionId: id,
          setId: (m.set(id).payload as { setId: string }).setId,
        }),
        m.of('EXERCISE_SKIP', { sessionId: id, prescribedItemId: ITEM_B }),
        m.finish(id, 9),
      ),
    );

    expect(codes(results)).toEqual(Array(11).fill('APPLIED'));
    const row = sessions.list()[0]!;
    expect(row).toMatchObject({ status: 'FINISHED', rpe: 9, closedBy: 'STUDENT' });
    expect(row.sets.filter((s) => s.prescribedItemId === ITEM_A).map((s) => s.reps)).toEqual([
      10, 10, 6,
    ]);
    expect(row.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          prescribedItemId: ITEM_A,
          substituteExerciseId: DB_BENCH,
          note: 'Ombro ok.',
        }),
        expect.objectContaining({ prescribedItemId: ITEM_B, skipped: true }),
      ]),
    );
  });

  it('troca por exercício sem alternativa aprovada é recusada', async () => {
    const { push } = pushWorld();
    const id = newSessionId();
    const results = await push.execute(
      STUDENT,
      batch(
        m.start(id),
        m.of('EXERCISE_SUBSTITUTE', {
          sessionId: id,
          prescribedItemId: ITEM_B,
          substituteExerciseId: DB_BENCH,
        }),
      ),
    );
    expect(results[1]).toMatchObject({
      status: 'REJECTED',
      error: {
        code: 'VALIDATION_ERROR',
        details: [expect.objectContaining({ field: 'substituteExerciseId' })],
      },
    });
  });

  it('depois de finalizar: pular e finalizar de novo são SESSION_NOT_IN_PROGRESS', async () => {
    const { push } = pushWorld();
    const id = newSessionId();
    const results = await push.execute(
      STUDENT,
      batch(
        m.start(id),
        m.finish(id),
        m.of('EXERCISE_SKIP', { sessionId: id, prescribedItemId: ITEM_A }),
        m.finish(id),
      ),
    );
    expect(codes(results)).toEqual([
      'APPLIED',
      'APPLIED',
      'SESSION_NOT_IN_PROGRESS',
      'SESSION_NOT_IN_PROGRESS',
    ]);
  });

  it('fora da janela de 24 h, editar série e excluir a sessão são recusados', async () => {
    const world = pushWorld();
    const id = newSessionId();
    const first = m.set(id);
    await world.push.execute(STUDENT, batch(m.start(id), first, m.finish(id)));
    // 2026-11-22T20:50 + 24 h = 2026-11-23T20:50.
    world.clock.set(new Date('2026-11-23T21:00:00Z'));

    const late = await world.push.execute(
      STUDENT,
      batch(
        { ...m.set(id), payload: { ...first.payload, reps: 12 } },
        m.of('SESSION_DELETE', { sessionId: id }),
      ),
    );
    expect(codes(late)).toEqual(['SESSION_EDIT_WINDOW_EXPIRED', 'SESSION_EDIT_WINDOW_EXPIRED']);
  });

  it('excluir dentro da janela tira a sessão; mutações dela passam a ser 404', async () => {
    const { push, sessions } = pushWorld();
    const id = newSessionId();
    const results = await push.execute(
      STUDENT,
      batch(m.start(id), m.finish(id), m.of('SESSION_DELETE', { sessionId: id }), m.set(id)),
    );
    expect(codes(results)).toEqual(['APPLIED', 'APPLIED', 'APPLIED', 'NOT_FOUND']);
    expect(sessions.list()[0]?.deletedAt).not.toBeNull();
  });

  it('o resumo leva o que o gancho da gamificação devolve, na mesma transação', async () => {
    const hook: SessionFinishedHook = {
      onSessionFinished: vi.fn().mockResolvedValue({
        countedForGamification: false,
        notCountedReason: 'SHORTER_THAN_15_MINUTES',
        unlockedBadges: [],
        pendingConfirmations: [],
      }),
    };
    const { push, sessions } = pushWorld(hook);
    const id = newSessionId();
    const results = await push.execute(STUDENT, batch(m.start(id), m.finish(id)));
    expect(sessions.list()[0]?.gamification).toEqual({
      counted: false,
      reason: 'SHORTER_THAN_15_MINUTES',
    });
    expect(hook.onSessionFinished).toHaveBeenCalledWith(expect.anything(), {
      sessionId: id,
      studentId: STUDENT,
    });
    expect(results[1]).toMatchObject({
      sessionSummary: {
        countedForGamification: false,
        notCountedReason: 'SHORTER_THAN_15_MINUTES',
      },
    });
  });

  it('falha da gamificação não desfaz a sessão: fica sem avaliação e o evento segue para o worker', async () => {
    const hook: SessionFinishedHook = {
      onSessionFinished: vi.fn().mockRejectedValue(new Error('recálculo quebrou')),
    };
    const { push, sessions, events } = pushWorld(hook);
    const id = newSessionId();

    const results = await push.execute(STUDENT, batch(m.start(id), m.finish(id)));

    expect(codes(results)).toEqual(['APPLIED', 'APPLIED']);
    expect(results[1]).toMatchObject({
      sessionSummary: { countedForGamification: null, unlockedBadges: [] },
    });
    expect(sessions.list()[0]).toMatchObject({ status: 'FINISHED' });
    expect(events.map((event) => event.type)).toEqual(['SessionFinished']);
  });

  it('corrigir ou excluir sessão finalizada grava SessionCorrected; em andamento, não', async () => {
    const { push, events } = pushWorld();
    const id = newSessionId();
    const first = m.set(id);

    await push.execute(STUDENT, batch(m.start(id), first, m.finish(id)));
    await push.execute(
      STUDENT,
      batch(
        { ...m.set(id), payload: { ...first.payload, reps: 7 } },
        m.of('SET_DELETE', { sessionId: id, setId: (first.payload as { setId: string }).setId }),
        m.of('SESSION_DELETE', { sessionId: id }),
      ),
    );

    expect(events.map((event) => [event.type, event.payload.deleted ?? null])).toEqual([
      ['SessionFinished', null],
      ['SessionCorrected', false],
      ['SessionCorrected', false],
      ['SessionCorrected', true],
    ]);
    expect(events[1]?.payload).toEqual({
      sessionId: id,
      studentId: STUDENT,
      localDate: '2026-11-22',
      deleted: false,
    });
  });

  it('finalização recebida depois da semana da sessão grava SessionLateSynced', async () => {
    const { push, events, clock } = pushWorld();
    const id = newSessionId();
    // Treino de sexta 20/11 (São Paulo) que só sincronizou na segunda 23/11.
    clock.set(new Date('2026-11-23T15:00:00Z'));
    await push.execute(
      STUDENT,
      batch(m.start(id, '2026-11-20T20:00:00Z'), m.finish(id, 8, '2026-11-20T20:50:00Z')),
    );
    const onTime = newSessionId();
    await push.execute(
      STUDENT,
      batch(m.start(onTime, '2026-11-23T14:00:00Z'), m.finish(onTime, 8, '2026-11-23T14:50:00Z')),
    );

    expect(events.filter((e) => e.type === 'SessionLateSynced').map((e) => e.payload)).toEqual([
      {
        sessionId: id,
        studentId: STUDENT,
        localDate: '2026-11-20',
        receivedLocalDate: '2026-11-23',
      },
    ]);
  });

  it('finalizar grava o evento SessionFinished com ids e fatos, uma vez só', async () => {
    const { push, events } = pushWorld();
    const id = newSessionId();
    const lote = batch(
      m.start(id, '2026-11-22T20:00:00Z'),
      m.finish(id, 8, '2026-11-22T20:45:00Z'),
    );
    await push.execute(STUDENT, lote);
    await push.execute(STUDENT, lote);
    expect(events).toEqual([
      {
        type: 'SessionFinished',
        payload: {
          sessionId: id,
          studentId: STUDENT,
          prescribedSessionId: expect.any(String) as string,
          localDate: '2026-11-22',
          finishedAt: '2026-11-22T20:45:00.000Z',
          closedBy: 'STUDENT',
        },
      },
    ]);
  });
});
