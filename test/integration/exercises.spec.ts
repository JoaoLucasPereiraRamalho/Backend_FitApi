import 'dotenv/config';
import { ExercisesRepository } from '../../src/modules/library/exercises.repository.js';
import { FixedClock, UuidV7Generator } from '../../src/platform/clock-and-ids/index.js';
import { loadConfig } from '../../src/platform/config/index.js';
import { PrismaService } from '../../src/platform/database/index.js';

const NOW = new Date('2026-11-21T12:00:00Z');
const ids = new UuidV7Generator(new FixedClock(NOW));

/** Filtros, visibilidade e cursor da listagem contra o PostgreSQL (colação e ILIKE reais). */
describe('listagem de exercícios (PostgreSQL)', () => {
  let prisma: PrismaService;
  const repository = new ExercisesRepository();
  const users: string[] = [];
  const exercises: string[] = [];
  // Prefixo único: a base de teste pode ter os exercícios do seed.
  const tag = `zz${ids.next().slice(-6)}`;

  const createUser = async () => {
    const id = ids.next();
    users.push(id);
    await prisma.user.create({
      data: {
        id,
        name: 'Treinador',
        email: `${id}@teste.local`,
        role: 'TRAINER',
        timezone: 'America/Sao_Paulo',
        createdAt: NOW,
        updatedAt: NOW,
      },
    });
    return id;
  };

  const createExercise = async (
    name: string,
    extra: { ownerId?: string; muscleGroupKey?: string; equipmentKey?: string } = {},
  ) => {
    const id = ids.next();
    exercises.push(id);
    await prisma.exercise.create({
      data: {
        id,
        name: `${tag} ${name}`,
        muscleGroupKey: extra.muscleGroupKey ?? 'CHEST',
        equipmentKey: extra.equipmentKey ?? 'BARBELL',
        ownerId: extra.ownerId,
        instructions: [],
        createdAt: NOW,
        updatedAt: NOW,
      },
    });
    return id;
  };

  const list = (viewerId: string, filters: Record<string, unknown> = {}) =>
    prisma.$transaction((tx) =>
      repository.list(tx, { viewerId, scope: 'ALL', search: tag, limit: 50, ...filters }),
    );

  let trainerA: string;
  let trainerB: string;

  beforeAll(async () => {
    prisma = new PrismaService(loadConfig(process.env));
    await prisma.onModuleInit();
    trainerA = await createUser();
    trainerB = await createUser();
    await createExercise('Supino reto');
    await createExercise('supino inclinado', { equipmentKey: 'DUMBBELL' });
    await createExercise('Agachamento', { muscleGroupKey: 'LEGS' });
    await createExercise('Supino do A', { ownerId: trainerA });
    await createExercise('Supino do B', { ownerId: trainerB });
  });

  afterAll(async () => {
    await prisma.exercise.deleteMany({ where: { id: { in: exercises } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.onModuleDestroy();
  });

  it('cada treinador vê os base e os próprios', async () => {
    const names = (await list(trainerA)).map((row) => row.name.replace(`${tag} `, ''));

    expect(names).toHaveLength(4);
    expect(names).toContain('Supino do A');
    expect(names).not.toContain('Supino do B');
  });

  it('busca sem diferenciar maiúsculas e filtra por grupamento e equipamento', async () => {
    expect(await list(trainerA, { search: `${tag} SUPINO`, scope: 'BASE' })).toHaveLength(2);
    expect(await list(trainerA, { muscleGroup: 'LEGS' })).toHaveLength(1);
    expect(await list(trainerA, { equipment: 'DUMBBELL' })).toHaveLength(1);
  });

  it('o cursor (nome, id) continua de onde parou', async () => {
    const all = await list(trainerA);
    const [first] = all;
    const after = await list(trainerA, { after: { name: first!.name, id: first!.id } });

    expect(after.map((row) => row.id)).toEqual(all.slice(1).map((row) => row.id));
  });

  it('nome repetido do mesmo dono vira 409 EXERCISE_NAME_TAKEN, sem diferenciar maiúsculas', async () => {
    const create = (name: string) =>
      prisma.$transaction((tx) => {
        const id = ids.next();
        exercises.push(id);
        return repository.create(tx, {
          id,
          ownerId: trainerB,
          name: `${tag} ${name}`,
          muscleGroupKey: 'BACK',
          equipmentKey: 'CABLE',
          instructions: [],
          videoUrl: null,
          mediaFileId: null,
          createdAt: NOW,
        });
      });

    await create('Remada no TRX');
    await expect(create('REMADA NO TRX')).rejects.toMatchObject({ code: 'EXERCISE_NAME_TAKEN' });
  });

  it('arquivar mantém a linha e tira o exercício da listagem', async () => {
    const id = await createExercise('Para arquivar', { ownerId: trainerA });
    await prisma.$transaction((tx) => repository.archive(tx, id, NOW));

    expect(await prisma.exercise.findUnique({ where: { id } })).toMatchObject({ deletedAt: NOW });
    expect((await list(trainerA)).map((row) => row.id)).not.toContain(id);
  });

  it('troca as alternativas do treinador na ordem enviada, sem mexer nas da base', async () => {
    const [target, first, second, baseAlt] = await Promise.all([
      createExercise('Alvo'),
      createExercise('Primeira'),
      createExercise('Segunda'),
      createExercise('Da base'),
    ]);
    await prisma.exerciseAlternative.create({
      data: { id: ids.next(), exerciseId: target, alternativeId: baseAlt, createdAt: NOW },
    });
    const replace = (alternatives: string[]) =>
      prisma.$transaction((tx) =>
        repository.replaceAlternatives(tx, {
          exerciseId: target,
          approvedById: trainerA,
          alternatives: alternatives.map((alternativeId) => ({ id: ids.next(), alternativeId })),
          now: NOW,
        }),
      );

    await replace([second, first]);
    await replace([second, first]);
    const mine = await prisma.$transaction((tx) =>
      repository.findAlternatives(tx, target, [trainerA]),
    );
    const all = await prisma.$transaction((tx) =>
      repository.findAlternatives(tx, target, [null, trainerA]),
    );

    expect(mine.map((row) => row.id)).toEqual([second, first]);
    expect(all).toHaveLength(3);
    await prisma.exerciseAlternative.deleteMany({ where: { exerciseId: target } });
  });
});
