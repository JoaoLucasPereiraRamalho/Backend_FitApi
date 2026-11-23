import { METHOD_METADATA } from '@nestjs/common/constants.js';
import { RequestMethod } from '@nestjs/common';
import { BADGES } from '../../../../prisma/seed/badges.js';
import { NotFoundError } from '../../../shared-kernel/errors/index.js';
import type { LocalDate } from '../../../shared-kernel/types/index.js';
import { StudentGamificationController } from '../api/student-gamification.controller.js';
import { TrainerGamificationController } from '../api/trainer-gamification.controller.js';
import { GamificationQueries } from '../application/gamification.queries.js';
import type { TrainerRoster } from '../application/ports/trainer-roster.port.js';
import { RecalculateStudentGamificationUseCase } from '../application/recalculate-student-gamification.use-case.js';
import type { BadgeDefinition } from '../domain/model.js';
import { buildTrack, nextStreakGoal } from '../domain/overview.js';
import { fact, gamificationWorld, LISBON_STUDENT, STUDENT } from './in-memory-gamification.js';

const CATALOG: BadgeDefinition[] = BADGES.map((badge, index) => ({ ...badge, sortOrder: index }));
const TRAINER = '00000000-0000-7000-8000-000000000001';
const STRANGER = '00000000-0000-7000-8000-000000000099';

describe('trilha e próxima meta', () => {
  it('sequência de 2 com a semana atual em andamento e meta de 4 semanas', () => {
    expect(
      buildTrack({
        currentWeek: '2026-11-16' as LocalDate,
        currentWeekCompleted: false,
        currentStreak: 2,
        targetWeeks: 4,
      }),
    ).toEqual([
      { weekNumber: 1, weekStart: '2026-11-02', state: 'COMPLETED' },
      { weekNumber: 2, weekStart: '2026-11-09', state: 'COMPLETED' },
      { weekNumber: 3, weekStart: '2026-11-16', state: 'CURRENT' },
      { weekNumber: 4, weekStart: '2026-11-23', state: 'FUTURE' },
    ]);
  });

  it('semana atual já concluída entra na sequência como COMPLETED', () => {
    const track = buildTrack({
      currentWeek: '2026-11-16' as LocalDate,
      currentWeekCompleted: true,
      currentStreak: 1,
      targetWeeks: null,
    });
    expect(track.map((w) => [w.weekNumber, w.state])).toEqual([
      [1, 'COMPLETED'],
      [2, 'FUTURE'],
    ]);
  });

  it('a próxima meta é o menor marco de sequência ainda não conquistado', () => {
    expect(nextStreakGoal(CATALOG, new Set(['STREAK_4']), 6)).toEqual({
      badgeKey: 'STREAK_8',
      name: 'Ritmo Firme',
      targetWeeks: 8,
      progressPercent: 75,
    });
  });
});

describe('leituras da gamificação', () => {
  function setup() {
    const w = gamificationWorld(new Date('2026-11-20T15:00:00Z'));
    w.store.catalog = CATALOG;
    const recalculation = new RecalculateStudentGamificationUseCase(
      w.uow,
      w.store,
      w.facts,
      w.identity,
      w.outbox,
      w.clock,
    );
    const roster: TrainerRoster = {
      assertTrainerOwnsStudent: (trainerId) =>
        trainerId === TRAINER ? Promise.resolve() : Promise.reject(new NotFoundError()),
      activeStudentsOf: (trainerId) =>
        Promise.resolve(
          trainerId === TRAINER
            ? [
                { id: STUDENT, name: 'Ana' },
                { id: LISBON_STUDENT, name: 'Bruno' },
              ]
            : [],
        ),
    };
    const queries = new GamificationQueries(w.uow, w.store, w.facts, roster, w.identity, w.clock);
    return { ...w, recalculation, queries };
  }
  const days = (list: string[]) => list.map((day) => fact(`2026-11-${day}`));

  it('semanas da mais recente para a mais antiga, paginadas por cursor', async () => {
    const w = setup();
    w.facts.add(STUDENT, ...days(['02', '03', '09', '10', '11', '12', '13', '16']));
    await w.recalculation.execute(STUDENT);

    const first = await w.queries.weeks(STUDENT, { limit: 2 });
    expect(first.data.map((week) => [week.weekStart, week.trainedDays, week.completed])).toEqual([
      ['2026-11-16', 1, false],
      ['2026-11-09', 5, true],
    ]);
    expect(first.page.hasMore).toBe(true);
    const second = await w.queries.weeks(STUDENT, { limit: 2, cursor: first.page.nextCursor! });
    expect(second.data.map((week) => week.weekStart)).toEqual(['2026-11-02']);
    expect(second.page).toMatchObject({ hasMore: false, nextCursor: null });
  });

  it('badges: conquistado, em progresso e bloqueado, com filtro por categoria', async () => {
    const w = setup();
    w.facts.add(STUDENT, ...days(['16', '17']));
    await w.recalculation.execute(STUDENT);

    const badges = await w.queries.badges(STUDENT);
    const byKey = new Map(badges.map((badge) => [badge.key, badge]));
    expect(byKey.get('FIRST_WORKOUT')).toMatchObject({
      state: 'UNLOCKED',
      progress: { current: 1, target: 1, percent: 100 },
    });
    expect(byKey.get('TEN_WORKOUTS')).toMatchObject({
      state: 'IN_PROGRESS',
      progress: { current: 2, target: 10, unit: 'SESSIONS', percent: 20 },
      unlockedAt: null,
    });
    expect(byKey.get('BENCH_100')?.state).toBe('LOCKED');
    const strength = await w.queries.badges(STUDENT, { category: 'STRENGTH' });
    expect(strength.every((badge) => badge.category === 'STRENGTH')).toBe(true);
  });

  it('cartão do aluno: treinador sem vínculo recebe 404', async () => {
    const w = setup();
    await expect(w.queries.studentCard(STRANGER, STUDENT)).rejects.toBeInstanceOf(NotFoundError);
    expect(await w.queries.studentCard(TRAINER, STUDENT)).toMatchObject({ currentStreak: 0 });
  });

  it('carteira: ordena pela sequência, filtra quem está em risco e pagina', async () => {
    const w = setup();
    // Ana: 2 semanas seguidas e 2 treinos nesta semana (sexta: faltam 3, restam 3 → em risco).
    w.facts.add(
      STUDENT,
      ...days(['02', '03', '04', '05', '06', '09', '10', '11', '12', '13', '16', '17']),
    );
    // Bruno: 2 semanas e a atual já concluída.
    w.facts.add(
      LISBON_STUDENT,
      ...days([
        '02',
        '03',
        '04',
        '05',
        '06',
        '09',
        '10',
        '11',
        '12',
        '13',
        '16',
        '17',
        '18',
        '19',
        '20',
      ]),
    );
    await w.recalculation.execute(STUDENT);
    await w.recalculation.execute(LISBON_STUDENT);

    const all = await w.queries.portfolio(TRAINER, { sort: 'currentStreak', limit: 1 });
    expect(all.data.map((item) => [item.student.name, item.currentStreak])).toEqual([['Bruno', 3]]);
    const next = await w.queries.portfolio(TRAINER, {
      sort: 'currentStreak',
      limit: 1,
      cursor: all.page.nextCursor!,
    });
    expect(next.data.map((item) => [item.student.name, item.streakAtRisk])).toEqual([
      ['Ana', true],
    ]);

    const atRisk = await w.queries.portfolio(TRAINER, {
      sort: 'currentStreak',
      limit: 20,
      atRisk: true,
    });
    expect(atRisk.data.map((item) => item.student.name)).toEqual(['Ana']);
    expect((await w.queries.portfolio(STRANGER, { sort: 'bestStreak', limit: 20 })).data).toEqual(
      [],
    );
  });
});

describe('RN12: a gamificação não tem rota de escrita', () => {
  it('todo método dos controllers da gamificação é GET', () => {
    for (const controller of [StudentGamificationController, TrainerGamificationController]) {
      const names = Object.getOwnPropertyNames(controller.prototype).filter(
        (name) => name !== 'constructor',
      );
      expect(names.length).toBeGreaterThan(0);
      for (const name of names) {
        const handler = Object.getOwnPropertyDescriptor(controller.prototype, name)
          ?.value as object;
        expect(Reflect.getMetadata(METHOD_METADATA, handler), `${controller.name}.${name}`).toBe(
          RequestMethod.GET,
        );
      }
    }
  });
});
