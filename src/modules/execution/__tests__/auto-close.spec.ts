import { AutoCloseSessionsUseCase } from '../application/auto-close-sessions.use-case.js';
import type { SessionFinishedHook } from '../application/ports/session-finished.hook.js';
import { NOT_EVALUATED } from '../application/ports/session-finished.hook.js';
import { SessionAutoCloseJob } from '../session-auto-close.job.js';
import { batch, m, newSessionId, OTHER_STUDENT, pushWorld, STUDENT } from './push-setup.js';

function world() {
  const hook: SessionFinishedHook = { onSessionFinished: vi.fn().mockResolvedValue(NOT_EVALUATED) };
  const w = pushWorld(hook);
  const job = new SessionAutoCloseJob(
    new AutoCloseSessionsUseCase(w.uow, w.sessions, hook, w.plans, w.identity, w.outbox, w.clock),
  );
  return { ...w, hook, job };
}

describe('job session-auto-close', () => {
  it('fecha só a parada há 4 h, no último registro, sem inventar esforço', async () => {
    const w = world();
    const stale = newSessionId();
    const fresh = newSessionId();
    w.clock.set(new Date('2026-11-22T21:00:00Z'));
    await w.push.execute(
      STUDENT,
      batch(m.start(stale, '2026-11-22T15:00:00Z'), m.set(stale, {}, '2026-11-22T15:20:00Z')),
    );
    await w.push.execute(OTHER_STUDENT, batch(m.start(fresh, '2026-11-22T18:30:00Z')));

    // 15:20 + 4 h = 19:20; a do outro aluno começou 18:30 (só 2 h 50 antes das 21:20).
    w.clock.set(new Date('2026-11-22T21:20:00Z'));
    expect(w.job.name).toBe('session-auto-close');
    expect(await w.job.run()).toBe(1);

    const closed = w.sessions.rows.get(stale)!;
    expect(closed).toMatchObject({
      status: 'FINISHED',
      closedBy: 'SYSTEM',
      rpe: null,
      finishedAt: new Date('2026-11-22T15:20:00Z'),
    });
    expect(closed.totals).toMatchObject({ durationSeconds: 20 * 60, completedSets: 1 });
    expect(w.sessions.rows.get(fresh)?.status).toBe('IN_PROGRESS');
    expect(w.hook.onSessionFinished).toHaveBeenCalledWith(expect.anything(), {
      sessionId: stale,
      studentId: STUDENT,
    });
    expect(w.events).toEqual([
      {
        type: 'SessionFinished',
        payload: expect.objectContaining({ sessionId: stale, closedBy: 'SYSTEM' }),
      },
    ]);
  });

  it('rodar de novo não muda nada (o pg-boss entrega pelo menos uma vez)', async () => {
    const w = world();
    const id = newSessionId();
    w.clock.set(new Date('2026-11-22T10:10:00Z'));
    await w.push.execute(STUDENT, batch(m.start(id, '2026-11-22T10:00:00Z')));
    w.clock.set(new Date('2026-11-22T14:00:00Z'));

    expect(await w.job.run()).toBe(1);
    const snapshot = structuredClone(w.sessions.rows.get(id));
    expect(await w.job.run()).toBe(0);
    expect(w.sessions.rows.get(id)).toEqual(snapshot);
  });

  it('depois de fechada pelo servidor, o aluno ainda pode corrigir séries na janela de 24 h', async () => {
    const w = world();
    const id = newSessionId();
    const first = m.set(id, {}, '2026-11-22T10:05:00Z');
    w.clock.set(new Date('2026-11-22T10:10:00Z'));
    await w.push.execute(STUDENT, batch(m.start(id, '2026-11-22T10:00:00Z'), first));
    w.clock.set(new Date('2026-11-22T15:00:00Z'));
    await w.job.run();

    const [fix] = await w.push.execute(
      STUDENT,
      batch({ ...m.set(id), payload: { ...first.payload, reps: 12 } }),
    );
    expect(fix?.status).toBe('APPLIED');
    expect(w.sessions.rows.get(id)?.sets[0]?.reps).toBe(12);
  });
});
