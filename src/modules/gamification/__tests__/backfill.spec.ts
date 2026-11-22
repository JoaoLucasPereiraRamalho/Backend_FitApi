import { BADGES } from '../../../../prisma/seed/badges.js';
import { BackfillGamificationUseCase } from '../application/backfill-gamification.use-case.js';
import { RecalculateStudentGamificationUseCase } from '../application/recalculate-student-gamification.use-case.js';
import type { BadgeDefinition } from '../domain/model.js';
import { GamificationBackfillJob } from '../gamification-backfill.job.js';
import { fact, gamificationWorld, LISBON_STUDENT, STUDENT } from './in-memory-gamification.js';

const NOW = new Date('2026-11-22T21:30:00Z');
const CATALOG: BadgeDefinition[] = BADGES.map((badge, index) => ({ ...badge, sortOrder: index }));

function world() {
  const w = gamificationWorld(NOW);
  w.store.catalog = CATALOG;
  const recalculation = new RecalculateStudentGamificationUseCase(
    w.uow,
    w.store,
    w.facts,
    w.identity,
    w.outbox,
    w.clock,
  );
  const backfill = new BackfillGamificationUseCase(recalculation, w.facts);
  return { ...w, recalculation, backfill };
}

const history = () => [
  ...['09', '10', '11', '12', '13'].map((d) => fact(`2026-11-${d}`)),
  ...['16', '17', '18', '19', '20'].map((d) => fact(`2026-11-${d}`, { volumeKg: 11_000 })),
  fact('2026-11-21', { durationSeconds: 60 }),
];

/** Sem os instantes do relógio, que são de quando cada um rodou. */
const stateOf = (w: ReturnType<typeof world>, studentId: string) => {
  const { recalculatedAt: _at, ...state } = w.store.states.get(studentId)!;
  return {
    state,
    weeks: [...(w.store.weeks.get(studentId)?.values() ?? [])],
    days: [...(w.store.days.get(studentId)?.values() ?? [])],
    badges: (w.store.awards.get(studentId) ?? [])
      .map(({ unlockedAt: _u, ...award }) => award)
      .sort((a, b) => a.badgeKey.localeCompare(b.badgeKey)),
  };
};

describe('backfill da gamificação', () => {
  it('dá o mesmo resultado do recálculo incremental e não avisa ninguém', async () => {
    const sessions = history();
    const incremental = world();
    for (const session of sessions) {
      incremental.facts.add(STUDENT, session);
      await incremental.recalculation.execute(STUDENT);
    }

    const fromScratch = world();
    fromScratch.facts.add(STUDENT, ...sessions);
    const count = await fromScratch.backfill.execute();

    expect(count).toBe(1);
    expect(stateOf(fromScratch, STUDENT)).toEqual(stateOf(incremental, STUDENT));
    expect(stateOf(fromScratch, STUDENT).badges.map((b) => b.badgeKey)).toEqual(
      expect.arrayContaining(['FIRST_WORKOUT', 'FIRST_WEEK', 'HEAVY_SESSION']),
    );
    expect(fromScratch.events).toEqual([]);
  });

  it('percorre todos os alunos com sessão, em lotes; com ids, só os pedidos', async () => {
    const w = world();
    w.facts.add(STUDENT, fact('2026-11-16'));
    w.facts.add(LISBON_STUDENT, fact('2026-11-17'));

    expect(await w.backfill.execute([LISBON_STUDENT])).toBe(1);
    expect([...w.store.states.keys()]).toEqual([LISBON_STUDENT]);

    expect(await w.backfill.execute()).toBe(2);
    expect([...w.store.states.keys()].sort()).toEqual([STUDENT, LISBON_STUDENT].sort());
  });

  it('rodar de novo não muda nada (idempotente)', async () => {
    const w = world();
    w.facts.add(STUDENT, ...history());
    await w.backfill.execute();
    const first = stateOf(w, STUDENT);

    await w.backfill.execute();

    expect(stateOf(w, STUDENT)).toEqual(first);
  });

  it('o job aceita pedido vazio (todos) ou lista de ids', async () => {
    const backfill = { execute: vi.fn().mockResolvedValue(3) };
    const job = new GamificationBackfillJob(backfill as unknown as BackfillGamificationUseCase);

    expect(await job.run(null)).toBe(3);
    await job.run({ studentIds: [STUDENT] });

    expect(backfill.execute.mock.calls).toEqual([[undefined], [[STUDENT]]]);
    await expect(job.run({ studentIds: ['nao-e-uuid'] })).rejects.toThrow();
  });
});
