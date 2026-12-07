import 'dotenv/config';
import { FixedClock, UuidV7Generator } from '../../src/platform/clock-and-ids/index.js';
import { loadConfig } from '../../src/platform/config/index.js';
import { PrismaService, UnitOfWork } from '../../src/platform/database/index.js';
import { OutboxWriter } from '../../src/platform/outbox/index.js';
import type { IdentityQueries } from '../../src/modules/identity/index.js';
import type { ExerciseQueries } from '../../src/modules/library/index.js';
import { SessionFactsQuery } from '../../src/modules/execution/application/session-facts.query.js';
import { PrismaSessionFactsReader } from '../../src/modules/execution/infrastructure/prisma-session-facts.reader.js';
import { RecalculateStudentGamificationUseCase } from '../../src/modules/gamification/application/recalculate-student-gamification.use-case.js';
import { ExecutionSessionFacts } from '../../src/modules/gamification/infrastructure/execution-session-facts.js';
import { PrismaGamificationRepository } from '../../src/modules/gamification/infrastructure/prisma-gamification.repository.js';

// Domingo 22/11/2026, 18:30 em São Paulo.
const NOW = new Date('2026-11-22T21:30:00Z');
const clock = new FixedClock(NOW);
const ids = new UuidV7Generator(clock);
const MUSCLE = 'TEST_GAMIF_LEGS';
const EQUIPMENT = 'TEST_GAMIF_BARBELL';
const TIMEZONE = 'America/Sao_Paulo';

describe('recálculo da gamificação (PostgreSQL)', () => {
  let prisma: PrismaService;
  let useCase: RecalculateStudentGamificationUseCase;
  let prescribedSessionId: string;
  let trainerId: string;
  const users: string[] = [];

  const createUser = async (role: 'TRAINER' | 'STUDENT') => {
    const id = ids.next();
    users.push(id);
    await prisma.user.create({
      data: {
        id,
        name: `Teste ${role}`,
        email: `${id}@teste.local`,
        role,
        timezone: TIMEZONE,
        createdAt: NOW,
        updatedAt: NOW,
      },
    });
    return id;
  };

  /** Sessão finalizada de 45 min, com 18 de 20 séries, terminando às 21:00 UTC do dia. */
  const finishedSession = (studentId: string, localDate: string, minutes = 45) => {
    const finishedAt = new Date(`${localDate}T21:00:00Z`);
    return prisma.executedSession.create({
      data: {
        id: ids.next(),
        studentId,
        prescribedSessionId,
        status: 'FINISHED',
        startedAt: new Date(finishedAt.getTime() - minutes * 60_000),
        lastActivityAt: finishedAt,
        finishedAt,
        closedBy: 'STUDENT',
        timezone: TIMEZONE,
        localDate: new Date(`${localDate}T00:00:00Z`),
        rpe: 8,
        durationSeconds: minutes * 60,
        volumeKg: 5000,
        completedSets: 18,
        prescribedSets: 20,
        countedForGamification: true,
        createdAt: finishedAt,
        updatedAt: finishedAt,
      },
    });
  };

  beforeAll(async () => {
    prisma = new PrismaService(loadConfig(process.env));
    await prisma.onModuleInit();
    await prisma.muscleGroup.create({ data: { key: MUSCLE, label: 'Pernas', sortOrder: 1 } });
    await prisma.equipment.create({ data: { key: EQUIPMENT, label: 'Barra', sortOrder: 1 } });
    trainerId = await createUser('TRAINER');
    const owner = await createUser('STUDENT');
    const exercise = await prisma.exercise.create({
      data: {
        id: ids.next(),
        name: 'Agachamento livre',
        muscleGroupKey: MUSCLE,
        equipmentKey: EQUIPMENT,
        instructions: [],
        createdAt: NOW,
        updatedAt: NOW,
      },
    });
    const mesocycle = await prisma.mesocycle.create({
      data: {
        id: ids.next(),
        ownerId: trainerId,
        studentId: owner,
        name: 'Ficha',
        createdAt: NOW,
        updatedAt: NOW,
      },
    });
    prescribedSessionId = (
      await prisma.prescribedSession.create({
        data: { id: ids.next(), mesocycleId: mesocycle.id, name: 'Treino A', position: 1 },
      })
    ).id;
    await prisma.prescribedItem.create({
      data: {
        id: ids.next(),
        sessionId: prescribedSessionId,
        exerciseId: exercise.id,
        position: 1,
        sets: 20,
        repsMin: 8,
        repsMax: 12,
      },
    });

    const identity = {
      getGamificationSettings: () =>
        Promise.resolve({
          weeklyGoalDays: 5,
          validDayMinCompletedSetsPercent: 50,
          validDayMinDurationMinutes: 15,
          lateSyncWindowDays: 7,
          streakAtRiskHour: 18,
          quietHoursStartHour: 22,
          quietHoursEndHour: 8,
        }),
      getStudentCards: (studentIds: string[]) =>
        Promise.resolve(new Map(studentIds.map((id) => [id, { id, timezone: TIMEZONE }]))),
    } as unknown as IdentityQueries;
    const exercises = { badgeKeys: () => Promise.resolve(new Map()) } as unknown as ExerciseQueries;
    useCase = new RecalculateStudentGamificationUseCase(
      new UnitOfWork(prisma),
      new PrismaGamificationRepository(ids),
      new ExecutionSessionFacts(
        new SessionFactsQuery(new PrismaSessionFactsReader(), exercises, new UnitOfWork(prisma)),
      ),
      identity,
      new OutboxWriter(clock, ids),
      clock,
    );
  });

  afterAll(async () => {
    for (const id of users) {
      await prisma.outboxEvent.deleteMany({
        where: { payload: { path: ['studentId'], equals: id } },
      });
    }
    await prisma.executedSession.deleteMany({ where: { studentId: { in: users } } });
    await prisma.mesocycle.deleteMany({ where: { ownerId: trainerId } });
    await prisma.exercise.deleteMany({ where: { muscleGroupKey: MUSCLE } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.muscleGroup.delete({ where: { key: MUSCLE } });
    await prisma.equipment.delete({ where: { key: EQUIPMENT } });
    await prisma.onModuleDestroy();
  });

  it('sessões viram dias, semanas e sequência; rodar de novo não muda nada', async () => {
    const student = await createUser('STUDENT');
    for (const day of ['09', '10', '11', '12', '13'])
      await finishedSession(student, `2026-11-${day}`);
    for (const day of ['16', '17', '18']) await finishedSession(student, `2026-11-${day}`);
    await finishedSession(student, '2026-11-19', 10);

    const outcome = await useCase.execute(student);
    const read = async () => ({
      weeks: await prisma.weekProgress.findMany({
        where: { studentId: student },
        orderBy: { weekStart: 'asc' },
        select: { weekStart: true, trainedDays: true, goalDays: true, completedAt: true },
      }),
      days: await prisma.trainingDay.findMany({
        where: { studentId: student },
        orderBy: { localDate: 'asc' },
        select: { localDate: true, valid: true, reason: true },
      }),
      state: await prisma.gamificationState.findUnique({ where: { studentId: student } }),
    });
    const first = await read();
    await useCase.execute(student);

    expect(outcome.streak).toEqual({ current: 1, best: 1, completedWeeks: 1 });
    expect(first.weeks).toEqual([
      {
        weekStart: new Date('2026-11-09'),
        trainedDays: 5,
        goalDays: 5,
        completedAt: new Date('2026-11-13T21:00:00Z'),
      },
      { weekStart: new Date('2026-11-16'), trainedDays: 3, goalDays: 5, completedAt: null },
    ]);
    expect(first.days).toHaveLength(9);
    expect(first.days.at(-1)).toEqual({
      localDate: new Date('2026-11-19'),
      valid: false,
      reason: 'SHORTER_THAN_15_MINUTES',
    });
    expect(first.state).toMatchObject({ currentStreak: 1, bestStreak: 1, countedSessions: 8 });
    expect(await read()).toEqual(first);
  });
});
