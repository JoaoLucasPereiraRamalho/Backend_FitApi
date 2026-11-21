import 'dotenv/config';
import { BADGES } from '../../prisma/seed/badges.js';
import { EQUIPMENT, MUSCLE_GROUPS } from '../../prisma/seed/catalogs.js';
import { loadExerciseSeed } from '../../prisma/seed/exercises.js';
import { runSeed } from '../../prisma/seed/run.js';
import { SYSTEM_SETTINGS_SEED } from '../../prisma/seed/system-settings.js';
import { loadConfig } from '../../src/platform/config/index.js';
import { PrismaService } from '../../src/platform/database/index.js';

const FIRST_RUN = new Date('2026-11-16T12:00:00Z');
const SECOND_RUN = new Date('2026-11-17T12:00:00Z');

describe('seed (PostgreSQL)', () => {
  let prisma: PrismaService;

  const counts = async () => ({
    muscleGroups: await prisma.muscleGroup.count({
      where: { key: { in: MUSCLE_GROUPS.map((g) => g.key) } },
    }),
    equipment: await prisma.equipment.count({
      where: { key: { in: EQUIPMENT.map((e) => e.key) } },
    }),
    badges: await prisma.badge.count({ where: { key: { in: BADGES.map((b) => b.key) } } }),
    systemSettings: await prisma.systemSetting.count({
      where: { key: { in: Object.keys(SYSTEM_SETTINGS_SEED) } },
    }),
    exercises: await prisma.exercise.count({
      where: { ownerId: null, seedKey: { in: loadExerciseSeed().map((item) => item.key) } },
    }),
  });

  beforeAll(async () => {
    prisma = new PrismaService(loadConfig(process.env));
    await prisma.onModuleInit();
  });

  afterAll(async () => {
    await prisma.onModuleDestroy();
  });

  it('rodar duas vezes não duplica nada', async () => {
    const summary = await runSeed(prisma, FIRST_RUN);
    await runSeed(prisma, SECOND_RUN);

    expect(await counts()).toEqual(summary);
  });

  it('grava o catálogo na ordem definida e o critério do badge como dado', async () => {
    await runSeed(prisma, FIRST_RUN);

    const groups = await prisma.muscleGroup.findMany({
      where: { key: { in: MUSCLE_GROUPS.map((g) => g.key) } },
      orderBy: { sortOrder: 'asc' },
    });
    expect(groups.map((g) => g.key)).toEqual(MUSCLE_GROUPS.map((g) => g.key));

    const legend = await prisma.badge.findUniqueOrThrow({ where: { key: 'LEGEND_OF_STRENGTH' } });
    expect(legend.criterion).toEqual({
      type: 'EXERCISE_LOAD',
      exerciseBadgeKey: 'DEADLIFT',
      loadKg: 200,
    });
  });

  it('corrige rótulos do catálogo ao rodar de novo', async () => {
    await runSeed(prisma, FIRST_RUN);
    await prisma.muscleGroup.update({ where: { key: 'CHEST' }, data: { label: 'Peitoral' } });

    await runSeed(prisma, SECOND_RUN);

    expect(await prisma.muscleGroup.findUniqueOrThrow({ where: { key: 'CHEST' } })).toMatchObject({
      label: 'Peito',
    });
  });

  it('não sobrescreve um parâmetro de sistema ajustado na base', async () => {
    await runSeed(prisma, FIRST_RUN);
    await prisma.systemSetting.update({
      where: { key: 'weeklyGoalDays' },
      data: { value: 4, updatedAt: FIRST_RUN },
    });

    await runSeed(prisma, SECOND_RUN);

    const setting = await prisma.systemSetting.findUniqueOrThrow({
      where: { key: 'weeklyGoalDays' },
    });
    expect(setting.value).toBe(4);
    await prisma.systemSetting.update({
      where: { key: 'weeklyGoalDays' },
      data: { value: SYSTEM_SETTINGS_SEED.weeklyGoalDays },
    });
  });

  it('mantém 80 exercícios base ao rodar duas vezes, com os badges de força e as alternativas', async () => {
    await runSeed(prisma, FIRST_RUN);
    const bench = await prisma.exercise.findUniqueOrThrow({
      where: { seedKey: 'BENCH_PRESS_BARBELL' },
    });
    await runSeed(prisma, SECOND_RUN);

    expect((await counts()).exercises).toBe(80);
    expect(
      await prisma.exercise.findUniqueOrThrow({ where: { seedKey: 'BENCH_PRESS_BARBELL' } }),
    ).toMatchObject({ id: bench.id, badgeKey: 'BENCH_PRESS', ownerId: null });
    const alternatives = await prisma.exerciseAlternative.findMany({
      where: { exerciseId: bench.id, approvedById: null },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      include: { alternative: true },
    });
    expect(alternatives.map((row) => row.alternative.seedKey)).toEqual([
      'BENCH_PRESS_DUMBBELL',
      'CHEST_PRESS_MACHINE',
      'PUSH_UP',
    ]);
  });

  it('não apaga nem altera exercícios criados por treinadores', async () => {
    const trainerId = '00000000-0000-7000-8000-0000005eed01';
    const customId = '00000000-0000-7000-8000-0000005eed02';
    await prisma.user.create({
      data: {
        id: trainerId,
        name: 'Treinador do seed',
        email: `${trainerId}@teste.local`,
        role: 'TRAINER',
        timezone: 'America/Sao_Paulo',
        createdAt: FIRST_RUN,
        updatedAt: FIRST_RUN,
      },
    });
    await prisma.exercise.create({
      data: {
        id: customId,
        ownerId: trainerId,
        name: 'Supino reto com barra',
        muscleGroupKey: 'CHEST',
        equipmentKey: 'BARBELL',
        instructions: ['Meu jeito.'],
        createdAt: FIRST_RUN,
        updatedAt: FIRST_RUN,
      },
    });
    try {
      await runSeed(prisma, SECOND_RUN);

      expect(await prisma.exercise.findUniqueOrThrow({ where: { id: customId } })).toMatchObject({
        instructions: ['Meu jeito.'],
        seedKey: null,
        deletedAt: null,
      });
    } finally {
      await prisma.exercise.delete({ where: { id: customId } });
      await prisma.user.delete({ where: { id: trainerId } });
    }
  });
});
