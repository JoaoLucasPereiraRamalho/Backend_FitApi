import { ValidationError } from '../../../shared-kernel/errors/index.js';
import { editableUntil, isWithinEditWindow } from '../domain/edit-window.js';
import { SessionEditWindowExpiredError, SessionNotInProgressError } from '../domain/errors.js';
import { ExecutedSession } from '../domain/executed-session.js';
import { sessionVolumeKg } from '../domain/session-volume.js';
import { at, BENCH, ctx, DB_BENCH, plan, ROW, set, started, T0 } from './fixtures.js';

const fields = (fn: () => unknown) => {
  try {
    fn();
  } catch (error) {
    if (error instanceof ValidationError) {
      return (error.details as { field: string }[]).map((issue) => issue.field);
    }
    throw error;
  }
  return [];
};

describe('janela de edição (24 h)', () => {
  it('em andamento sempre edita; finalizada até o limite, inclusive', () => {
    expect(isWithinEditWindow(null, at(100_000), 24)).toBe(true);
    expect(editableUntil(T0, 24).toISOString()).toBe('2026-11-23T20:00:00.000Z');
    expect(isWithinEditWindow(T0, at(24 * 60), 24)).toBe(true);
    expect(isWithinEditWindow(T0, at(24 * 60 + 1), 24)).toBe(false);
  });
});

describe('volume da sessão', () => {
  it('soma carga × repetições com duas casas', () => {
    expect(sessionVolumeKg([])).toBe(0);
    expect(
      sessionVolumeKg([
        { loadKg: 87.5, reps: 10 },
        { loadKg: 0, reps: 15 },
        { loadKg: 22.25, reps: 3 },
      ]),
    ).toBe(941.75);
  });
});

describe('início da sessão', () => {
  it('começa em andamento com o dia local informado', () => {
    const session = started();
    expect(session.snapshot).toMatchObject({
      status: 'IN_PROGRESS',
      prescribedSessionId: 'ps-1',
      localDate: '2026-11-22',
      finishedAt: null,
    });
  });

  it('início muito no futuro (relógio do aparelho errado) é recusado', () => {
    expect(
      fields(() =>
        ExecutedSession.start({
          id: 'x',
          studentId: 's',
          plan,
          startedAt: at(30),
          timezone: 'UTC',
          localDate: '2026-11-22' as never,
          now: T0,
        }),
      ),
    ).toEqual(['occurredAt']);
  });
});

describe('séries', () => {
  it('registra, corrige pelo mesmo id e atualiza a última atividade', () => {
    const session = started();
    const first = set({ completedAt: at(5) });
    session.upsertSet(first, plan, ctx(6));
    session.upsertSet({ ...first, reps: 8, completedAt: at(7) }, plan, ctx(8));

    expect(session.snapshot.sets).toHaveLength(1);
    expect(session.snapshot.sets[0]).toMatchObject({ reps: 8 });
    expect(session.snapshot.lastActivityAt).toEqual(at(7));
  });

  it.each([
    [{ loadKg: -1 }, 'loadKg'],
    [{ loadKg: 1000.5 }, 'loadKg'],
    [{ loadKg: 80.125 }, 'loadKg'],
    [{ reps: 0 }, 'reps'],
    [{ reps: 101 }, 'reps'],
    [{ reps: 8.5 }, 'reps'],
    [{ setNumber: 0 }, 'setNumber'],
    [{ actualRestSeconds: -5 }, 'actualRestSeconds'],
    [{ completedAt: at(-1) }, 'completedAt'],
    [{ completedAt: at(60) }, 'completedAt'],
    [{ prescribedItemId: 'outro' }, 'prescribedItemId'],
    [{ exerciseId: ROW }, 'exerciseId'],
  ])('recusa série inválida %o', (overrides, field) => {
    const session = started();
    expect(fields(() => session.upsertSet(set(overrides), plan, ctx(10)))).toContain(field);
    expect(session.snapshot.sets).toHaveLength(0);
  });

  it('carga zero (peso do corpo) e série extra são aceitas', () => {
    const session = started();
    session.upsertSet(set({ loadKg: 0 }), plan, ctx(10));
    session.upsertSet(set({ setNumber: 4, isExtra: true }), plan, ctx(10));
    expect(session.snapshot.sets).toHaveLength(2);
  });

  it('depois de trocar, a série precisa ser do substituto', () => {
    const session = started();
    session.substitute('pi-1', DB_BENCH, plan, at(2));
    expect(fields(() => session.upsertSet(set({ exerciseId: BENCH }), plan, ctx(5)))).toEqual([
      'exerciseId',
    ]);
    session.upsertSet(set({ exerciseId: DB_BENCH }), plan, ctx(5));
    expect(session.snapshot.sets).toHaveLength(1);
  });

  it('apagar série que não existe não é erro', () => {
    const session = started();
    session.deleteSet('nenhuma', plan, ctx(3));
    expect(session.snapshot.sets).toEqual([]);
  });
});

describe('pular, trocar e observar', () => {
  it('troca só por alternativa aprovada; voltar ao prescrito desfaz', () => {
    const session = started();
    expect(fields(() => session.substitute('pi-2', BENCH, plan, at(1)))).toEqual([
      'substituteExerciseId',
    ]);
    session.substitute('pi-1', DB_BENCH, plan, at(1));
    expect(session.itemStatuses(plan).get('pi-1')).toBe('SUBSTITUTED');
    session.substitute('pi-1', BENCH, plan, at(2));
    expect(session.itemStatuses(plan).get('pi-1')).toBe('PENDING');
  });

  it('pular marca o exercício; observação tem limite', () => {
    const session = started();
    session.skip('pi-2', plan, at(1));
    session.note('pi-1', '  Dor leve no ombro. ', plan, ctx(2));
    expect(session.itemStatuses(plan).get('pi-2')).toBe('SKIPPED');
    expect(session.snapshot.items.find((i) => i.prescribedItemId === 'pi-1')?.note).toBe(
      'Dor leve no ombro.',
    );
    expect(fields(() => session.note('pi-1', 'x'.repeat(501), plan, ctx(2)))).toEqual(['text']);
    expect(fields(() => session.skip('nao-existe', plan, at(1)))).toEqual(['prescribedItemId']);
  });

  it('status: DONE com todas as séries, PARTIAL com parte', () => {
    const session = started();
    [1, 2, 3].forEach((n) => session.upsertSet(set({ setNumber: n }), plan, ctx(10)));
    session.upsertSet(set({ prescribedItemId: 'pi-2', exerciseId: ROW }), plan, ctx(10));
    const statuses = session.itemStatuses(plan);
    expect([statuses.get('pi-1'), statuses.get('pi-2')]).toEqual(['DONE', 'PARTIAL']);
  });
});

describe('finalizar', () => {
  it('grava totais e esforço; depois disso pular, trocar e finalizar são recusados', () => {
    const session = started();
    session.upsertSet(set({ loadKg: 80, reps: 10 }), plan, ctx(10));
    session.upsertSet(set({ setNumber: 2, loadKg: 80, reps: 8, isExtra: true }), plan, ctx(10));

    const totals = session.finish({ at: at(50), rpe: 8, plan, now: at(50) });

    expect(totals).toEqual({
      durationSeconds: 3000,
      volumeKg: 1440,
      completedSets: 1,
      prescribedSets: 5,
    });
    expect(session.snapshot).toMatchObject({ status: 'FINISHED', closedBy: 'STUDENT', rpe: 8 });
    expect(() => session.skip('pi-1', plan, at(51))).toThrow(SessionNotInProgressError);
    expect(() => session.finish({ at: at(52), rpe: 8, plan, now: at(52) })).toThrow(
      SessionNotInProgressError,
    );
  });

  it.each([
    [{ rpe: 0 }, 'rpe'],
    [{ rpe: 11 }, 'rpe'],
    [{ at: at(-5) }, 'occurredAt'],
  ])('recusa fim inválido %o', (overrides, field) => {
    const session = started();
    expect(
      fields(() => session.finish({ at: at(40), rpe: 7, plan, now: at(40), ...overrides })),
    ).toEqual([field]);
  });

  it('editar série finalizada dentro de 24 h refaz os totais; depois é recusado', () => {
    const session = started();
    const first = set({ loadKg: 50, reps: 10 });
    session.upsertSet(first, plan, ctx(10));
    session.finish({ at: at(40), rpe: 7, plan, now: at(40) });

    session.upsertSet({ ...first, loadKg: 60 }, plan, ctx(60 * 23));
    expect(session.snapshot.totals?.volumeKg).toBe(600);

    expect(() => session.deleteSet(first.id, plan, ctx(40 + 24 * 60 + 1))).toThrow(
      SessionEditWindowExpiredError,
    );
    expect(() => session.delete(ctx(40 + 24 * 60 + 1))).toThrow(SessionEditWindowExpiredError);
  });

  it('excluir dentro da janela marca deletedAt', () => {
    const session = started();
    session.finish({ at: at(40), rpe: 7, plan, now: at(40) });
    session.delete(ctx(100));
    expect(session.snapshot.deletedAt).toEqual(at(100));
  });
});

describe('fechamento automático', () => {
  it('fecha no último registro, sem esforço, só depois do tempo sem atividade', () => {
    const session = started();
    session.upsertSet(set({ completedAt: at(20) }), plan, ctx(21));

    expect(session.autoClose(at(20 + 3 * 60), 4, plan)).toBe(false);
    expect(session.autoClose(at(20 + 4 * 60), 4, plan)).toBe(true);
    expect(session.snapshot).toMatchObject({
      status: 'FINISHED',
      closedBy: 'SYSTEM',
      rpe: null,
      finishedAt: at(20),
    });
    expect(session.snapshot.totals?.durationSeconds).toBe(20 * 60);
    expect(session.autoClose(at(10_000), 4, plan)).toBe(false);
  });
});
