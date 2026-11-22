import 'dotenv/config';
import type { ExerciseQueries } from '../../src/modules/library/index.js';
import type { LinkingQueries } from '../../src/modules/linking/index.js';
import { ActivateMesocycleUseCase } from '../../src/modules/prescription/application/activate-mesocycle.use-case.js';
import { MesocycleAccess } from '../../src/modules/prescription/application/mesocycle-access.js';
import { MesocycleViews } from '../../src/modules/prescription/application/mesocycle-view.js';
import { Mesocycle } from '../../src/modules/prescription/domain/mesocycle.js';
import { PrismaMesocycleRepository } from '../../src/modules/prescription/infrastructure/prisma-mesocycle.repository.js';
import { content, session } from '../../src/modules/prescription/__tests__/fixtures.js';
import { FixedClock, UuidV7Generator } from '../../src/platform/clock-and-ids/index.js';
import { loadConfig } from '../../src/platform/config/index.js';
import { PrismaService, UnitOfWork } from '../../src/platform/database/index.js';
import { OutboxWriter } from '../../src/platform/outbox/index.js';

const NOW = new Date('2026-11-22T12:00:00Z');
const ids = new UuidV7Generator(new FixedClock(NOW));

/** Duas ativações ao mesmo tempo, para o mesmo aluno, deixam uma ficha ativa só. */
describe('ativação concorrente (PostgreSQL)', () => {
  let prisma: PrismaService;
  const repository = new PrismaMesocycleRepository();
  const users: string[] = [];
  let trainerId: string;
  let studentId: string;
  let exerciseId: string;

  const createUser = async (role: 'TRAINER' | 'STUDENT') => {
    const id = ids.next();
    users.push(id);
    await prisma.user.create({
      data: {
        id,
        name: role,
        email: `${id}@teste.local`,
        role,
        timezone: 'America/Sao_Paulo',
        createdAt: NOW,
        updatedAt: NOW,
      },
    });
    return id;
  };

  const draft = async () => {
    const sessions = content([session('Treino A', [{ exerciseId }])]).sessions.map((s) => ({
      ...s,
      id: ids.next(),
      items: s.items.map((i) => ({ ...i, id: ids.next() })),
    }));
    const mesocycle = Mesocycle.draft({
      id: ids.next(),
      ownerId: trainerId,
      studentId,
      content: content(sessions),
      now: NOW,
    });
    await prisma.$transaction((tx) => repository.save(tx, mesocycle));
    return mesocycle.id;
  };

  beforeAll(async () => {
    prisma = new PrismaService(loadConfig(process.env));
    await prisma.onModuleInit();
    trainerId = await createUser('TRAINER');
    studentId = await createUser('STUDENT');
    exerciseId = ids.next();
    await prisma.exercise.create({
      data: {
        id: exerciseId,
        ownerId: trainerId,
        name: `Exercício ${exerciseId}`,
        muscleGroupKey: 'CHEST',
        equipmentKey: 'BARBELL',
        instructions: [],
        createdAt: NOW,
        updatedAt: NOW,
      },
    });
  });

  afterAll(async () => {
    await prisma.outboxEvent.deleteMany({
      where: { payload: { path: ['studentId'], equals: studentId } },
    });
    await prisma.mesocycle.deleteMany({ where: { studentId } });
    await prisma.exercise.deleteMany({ where: { id: exerciseId } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.onModuleDestroy();
  });

  it('duas ativações simultâneas deixam um ativo e o outro arquivado; um evento por ativação', async () => {
    const linking = {
      assertTrainerOwnsStudent: () => Promise.resolve(),
    } as unknown as LinkingQueries;
    const exercises = { cards: () => Promise.resolve(new Map()) } as unknown as ExerciseQueries;
    const useCase = new ActivateMesocycleUseCase(
      new UnitOfWork(prisma),
      repository,
      new MesocycleAccess(linking, exercises),
      new MesocycleViews(exercises),
      new OutboxWriter(new FixedClock(NOW), ids),
      { timezoneOf: () => Promise.resolve('America/Sao_Paulo') },
      new FixedClock(NOW),
    );
    const user = { id: trainerId, role: 'TRAINER' as const, sessionId: ids.next() };
    const [a, b] = [await draft(), await draft()];

    const results = await Promise.allSettled([useCase.execute(user, a), useCase.execute(user, b)]);

    const statuses = await prisma.mesocycle.findMany({
      where: { studentId },
      select: { status: true },
    });
    expect(statuses.filter((row) => row.status === 'ACTIVE')).toHaveLength(1);
    const succeeded = results.filter((result) => result.status === 'fulfilled').length;
    const events = await prisma.outboxEvent.count({
      where: { type: 'MesocycleActivated', payload: { path: ['studentId'], equals: studentId } },
    });
    expect(events).toBe(succeeded);
  });
});
