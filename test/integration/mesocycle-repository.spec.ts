import 'dotenv/config';
import { Mesocycle } from '../../src/modules/prescription/domain/mesocycle.js';
import { PrismaMesocycleRepository } from '../../src/modules/prescription/infrastructure/prisma-mesocycle.repository.js';
import { content, day, session } from '../../src/modules/prescription/__tests__/fixtures.js';
import { FixedClock, UuidV7Generator } from '../../src/platform/clock-and-ids/index.js';
import { loadConfig } from '../../src/platform/config/index.js';
import { PrismaService, type TransactionContext } from '../../src/platform/database/index.js';

const NOW = new Date('2026-11-21T12:00:00Z');
const ids = new UuidV7Generator(new FixedClock(NOW));

describe('repositório de fichas (PostgreSQL)', () => {
  let prisma: PrismaService;
  const repository = new PrismaMesocycleRepository();
  const users: string[] = [];
  let exerciseId: string;
  let trainerId: string;
  let studentId: string;

  const createUser = async (role: 'TRAINER' | 'STUDENT') => {
    const id = ids.next();
    users.push(id);
    await prisma.user.create({
      data: {
        id,
        name: `Teste ${role}`,
        email: `${id}@teste.local`,
        role,
        timezone: 'America/Sao_Paulo',
        createdAt: NOW,
        updatedAt: NOW,
      },
    });
    return id;
  };

  /** Ficha com ids reais (UUID) e o exercício criado no teste. */
  const tree = (sessionNames: string[], itemsPerSession = 2) =>
    content(
      sessionNames.map((name) => ({
        ...session(
          name,
          Array.from({ length: itemsPerSession }, () => ({ exerciseId })),
        ),
        id: ids.next(),
      })),
    ).sessions.map((s) => ({ ...s, items: s.items.map((i) => ({ ...i, id: ids.next() })) }));

  const draft = (sessionNames = ['Treino A', 'Treino B']) =>
    Mesocycle.draft({
      id: ids.next(),
      ownerId: trainerId,
      studentId,
      content: content(tree(sessionNames), {
        startsOn: day('2026-11-23'),
        endsOn: day('2027-01-17'),
      }),
      now: NOW,
    });

  const run = <T>(work: (tx: TransactionContext) => Promise<T>) => prisma.$transaction(work);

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
    await prisma.mesocycle.deleteMany({ where: { studentId } });
    await prisma.exercise.deleteMany({ where: { id: exerciseId } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.onModuleDestroy();
  });

  it('salvar e recarregar devolve a mesma árvore, com a ordem preservada', async () => {
    const original = draft(['Treino A', 'Treino B', 'Treino C']);
    await run((tx) => repository.save(tx, original));

    const loaded = await run((tx) => repository.findById(tx, original.id));

    expect(loaded?.snapshot).toEqual(original.snapshot);
    expect(loaded?.snapshot.sessions.map((s) => s.name)).toEqual([
      'Treino A',
      'Treino B',
      'Treino C',
    ]);
  });

  it('editar o rascunho troca a árvore inteira de uma vez', async () => {
    const mesocycle = draft();
    await run((tx) => repository.save(tx, mesocycle));

    mesocycle.edit(content(tree(['Só uma'], 3)), NOW);
    await run((tx) => repository.save(tx, mesocycle));

    const loaded = await run((tx) => repository.findById(tx, mesocycle.id));
    expect(loaded?.snapshot.sessions).toHaveLength(1);
    expect(loaded?.snapshot.sessions[0]?.items).toHaveLength(3);
    expect(await prisma.prescribedSession.count({ where: { mesocycleId: mesocycle.id } })).toBe(1);
  });

  it('ativar grava só o estado; o banco recusa dois ativos para o mesmo aluno', async () => {
    const first = draft();
    const second = draft();
    await run((tx) => repository.save(tx, first));
    await run((tx) => repository.save(tx, second));
    const sessionIds = first.snapshot.sessions.map((s) => s.id);

    first.activate(NOW, day('2026-11-21'));
    await run((tx) => repository.save(tx, first));
    second.activate(NOW, day('2026-11-21'));

    await expect(run((tx) => repository.save(tx, second))).rejects.toThrow();
    const active = await run((tx) => repository.findActiveForStudent(tx, studentId));
    expect(active?.id).toBe(first.id);
    expect(active?.snapshot.sessions.map((s) => s.id)).toEqual(sessionIds);
  });
});
