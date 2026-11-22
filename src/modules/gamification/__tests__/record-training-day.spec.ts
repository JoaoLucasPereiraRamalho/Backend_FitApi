import type { LocalDate } from '../../../shared-kernel/types/index.js';
import { RecordTrainingDayUseCase } from '../application/record-training-day.use-case.js';
import { fact, gamificationWorld, STUDENT } from './in-memory-gamification.js';

const DAY = '2026-11-18' as LocalDate;

function setup() {
  const world = gamificationWorld();
  const useCase = new RecordTrainingDayUseCase(
    world.uow,
    world.store,
    world.facts,
    world.identity,
    world.clock,
  );
  const daysOf = () => [...(world.store.days.get(STUDENT)?.values() ?? [])];
  return { ...world, useCase, daysOf };
}

describe('persistir o dia de treino', () => {
  it('grava o dia válido e rodar de novo dá o mesmo resultado', async () => {
    const w = setup();
    const session = fact(DAY);
    w.facts.add(STUDENT, session, fact('2026-11-19'));

    const first = await w.useCase.execute(STUDENT, DAY);
    const afterFirst = structuredClone(w.daysOf());
    const second = await w.useCase.execute(STUDENT, DAY);

    expect(first).toEqual({
      localDate: DAY,
      valid: true,
      sessionIds: [session.sessionId],
      reason: null,
    });
    expect(second).toEqual(first);
    expect(w.daysOf()).toEqual(afterFirst);
    expect(w.daysOf()).toHaveLength(1);
  });

  it('nova sessão no mesmo dia atualiza o dia em vez de criar outro', async () => {
    const w = setup();
    w.facts.add(STUDENT, fact(DAY, { durationSeconds: 10 * 60 }));
    expect(await w.useCase.execute(STUDENT, DAY)).toMatchObject({
      valid: false,
      reason: 'SHORTER_THAN_15_MINUTES',
    });

    w.facts.add(STUDENT, fact(DAY));
    expect(await w.useCase.execute(STUDENT, DAY)).toMatchObject({ valid: true, reason: null });
    expect(w.daysOf()).toHaveLength(1);
    expect(w.daysOf()[0]!.sessionIds).toHaveLength(2);
  });

  it('dia sem sessão (a única foi excluída) sai da tabela', async () => {
    const w = setup();
    const session = fact(DAY);
    w.facts.add(STUDENT, session);
    await w.useCase.execute(STUDENT, DAY);

    w.facts.remove(STUDENT, session.sessionId);

    expect(await w.useCase.execute(STUDENT, DAY)).toBeNull();
    expect(w.daysOf()).toEqual([]);
  });

  it('usa os limites da configuração vigente', async () => {
    const w = setup();
    w.settings.validDayMinDurationMinutes = 60;
    w.facts.add(STUDENT, fact(DAY));
    expect(await w.useCase.execute(STUDENT, DAY)).toMatchObject({
      valid: false,
      reason: 'SHORTER_THAN_15_MINUTES',
    });
  });
});
