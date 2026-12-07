import 'dotenv/config';
import { Mesocycle } from '../../src/modules/prescription/domain/mesocycle.js';
import { PrismaMesocycleRepository } from '../../src/modules/prescription/infrastructure/prisma-mesocycle.repository.js';
import { content, day, session } from '../../src/modules/prescription/__tests__/fixtures.js';
import { FixedClock, UuidV7Generator } from '../../src/platform/clock-and-ids/index.js';
import { loadConfig } from '../../src/platform/config/index.js';
import { PrismaService, type TransactionContext } from '../../src/platform/database/index.js';

const NOW = new Date('2026-11-22T12:00:00Z');
const ids = new UuidV7Generator(new FixedClock(NOW));

/** RN05: ativar a nova versão arquiva a anterior e o que o aluno executou continua apontando nela. */
describe('versões e sessões executadas (PostgreSQL)', () => {
  let prisma: PrismaService;
  const repository = new PrismaMesocycleRepository();
  const users: string[] = [];
  let trainerId: string;
  let studentId: string;
  let exerciseId: string;
  const run = <T>(work: (tx: TransactionContext) => Promise<T>) => prisma.$transaction(work);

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

  const draft = (clonedFromId: string | null) =>
    Mesocycle.draft({
      id: ids.next(),
      ownerId: trainerId,
      studentId,
      clonedFromId,
      content: content(
        content([session('Treino A', [{ exerciseId }])]).sessions.map((s) => ({
          ...s,
          id: ids.next(),
          items: s.items.map((i) => ({ ...i, id: ids.next() })),
        })),
      ),
      now: NOW,
    });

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
    await prisma.executedSession.deleteMany({ where: { studentId } });
    await prisma.mesocycle.deleteMany({ where: { studentId } });
    await prisma.exercise.deleteMany({ where: { id: exerciseId } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.onModuleDestroy();
  });

  it('a sessão executada na v1 continua apontando para a sessão prescrita da v1', async () => {
    const v1 = draft(null);
    // Como no painel: o repositório só grava sessões e itens do rascunho, depois ativa.
    await run(async (tx) => {
      await repository.save(tx, v1);
      v1.activate(NOW, day('2026-11-22'));
      await repository.save(tx, v1);
    });
    const prescribedSessionId = v1.snapshot.sessions[0]!.id;
    const executedId = ids.next();
    await prisma.executedSession.create({
      data: {
        id: executedId,
        studentId,
        prescribedSessionId,
        status: 'FINISHED',
        startedAt: NOW,
        lastActivityAt: NOW,
        finishedAt: NOW,
        closedBy: 'STUDENT',
        timezone: 'America/Sao_Paulo',
        localDate: new Date('2026-11-22'),
        durationSeconds: 3600,
        volumeKg: 1800,
        completedSets: 3,
        prescribedSets: 3,
        countedForGamification: true,
        createdAt: NOW,
        updatedAt: NOW,
      },
    });

    const v2 = draft(v1.id);
    await run((tx) => repository.save(tx, v2));
    await run(async (tx) => {
      v1.archive(NOW);
      await repository.save(tx, v1);
      v2.activate(NOW, day('2026-11-22'));
      await repository.save(tx, v2);
    });

    const executed = await prisma.executedSession.findUniqueOrThrow({
      where: { id: executedId },
      include: { prescribedSession: { include: { mesocycle: true } } },
    });
    expect(executed.prescribedSession.mesocycle).toMatchObject({ id: v1.id, status: 'ARCHIVED' });
    expect(await prisma.prescribedSession.count({ where: { mesocycleId: v1.id } })).toBe(1);
  });
});
