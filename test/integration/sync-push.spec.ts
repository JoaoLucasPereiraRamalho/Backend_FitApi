import 'dotenv/config';
import { Test } from '@nestjs/testing';
import { PushMutationsUseCase } from '../../src/modules/execution/application/push-mutations.use-case.js';
import { content, day, session } from '../../src/modules/prescription/__tests__/fixtures.js';
import { Mesocycle } from '../../src/modules/prescription/domain/mesocycle.js';
import { PrismaMesocycleRepository } from '../../src/modules/prescription/infrastructure/prisma-mesocycle.repository.js';
import { FixedClock, UuidV7Generator } from '../../src/platform/clock-and-ids/index.js';
import { PrismaService } from '../../src/platform/database/index.js';

// FT-29: o mesmo lote várias vezes (em sequência e ao mesmo tempo) grava uma vez, e uma recusa no
// meio desfaz só o efeito dela.
const NOW = new Date('2026-11-22T12:00:00Z');
const ids = new UuidV7Generator(new FixedClock(NOW));
const at = (minutes: number) =>
  new Date(NOW.getTime() - 120 * 60_000 + minutes * 60_000).toISOString();

describe('POST /sync/push idempotente (PostgreSQL)', () => {
  let prisma: PrismaService;
  let push: PushMutationsUseCase;
  const users: string[] = [];
  let trainerId: string;
  let exerciseId: string;
  let alternativeId: string;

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

  /** Aluno com ficha ativa de um exercício (3 séries); devolve os ids prescritos. */
  async function studentWithWorkout() {
    const studentId = await createUser('STUDENT');
    const mesocycle = Mesocycle.draft({
      id: ids.next(),
      ownerId: trainerId,
      studentId,
      content: content(
        content([session('Treino A', [{ exerciseId, sets: 3 }])]).sessions.map((s) => ({
          ...s,
          id: ids.next(),
          items: s.items.map((i) => ({ ...i, id: ids.next() })),
        })),
      ),
      now: NOW,
    });
    // Como no painel: o repositório só grava sessões e itens do rascunho, depois ativa.
    await prisma.$transaction(async (tx) => {
      const repository = new PrismaMesocycleRepository();
      await repository.save(tx, mesocycle);
      mesocycle.activate(NOW, day('2026-11-22'));
      await repository.save(tx, mesocycle);
    });
    const prescribed = mesocycle.snapshot.sessions[0]!;
    return { studentId, prescribedSessionId: prescribed.id, itemId: prescribed.items[0]!.id };
  }

  function workout(prescribedSessionId: string, itemId: string) {
    const sessionId = ids.next();
    const set = (n: number, overrides: Record<string, unknown> = {}) => ({
      clientMutationId: ids.next(),
      type: 'SET_UPSERT' as const,
      occurredAt: at(n * 5),
      payload: {
        sessionId,
        setId: ids.next(),
        prescribedItemId: itemId,
        exerciseId,
        setNumber: n,
        loadKg: 60,
        reps: 10,
        completedAt: at(n * 5),
        ...overrides,
      },
    });
    return {
      sessionId,
      set,
      start: {
        clientMutationId: ids.next(),
        type: 'SESSION_START' as const,
        occurredAt: at(0),
        payload: { sessionId, prescribedSessionId },
      },
      finish: {
        clientMutationId: ids.next(),
        type: 'SESSION_FINISH' as const,
        occurredAt: at(40),
        payload: { sessionId, rpe: 8 },
      },
    };
  }

  const stored = async (studentId: string) => ({
    sessions: await prisma.executedSession.count({ where: { studentId } }),
    sets: await prisma.executedSet.count({ where: { session: { studentId } } }),
    keys: await prisma.syncedMutation.count({ where: { userId: studentId } }),
  });

  beforeAll(async () => {
    const { AppModule } = await import('../../src/app.module.js');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    await moduleRef.init();
    prisma = moduleRef.get(PrismaService);
    push = moduleRef.get(PushMutationsUseCase);
    trainerId = await createUser('TRAINER');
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
    alternativeId = ids.next();
    await prisma.exercise.create({
      data: {
        id: alternativeId,
        ownerId: trainerId,
        name: `Alternativa ${alternativeId}`,
        muscleGroupKey: 'CHEST',
        equipmentKey: 'DUMBBELL',
        instructions: [],
        createdAt: NOW,
        updatedAt: NOW,
      },
    });
    await prisma.exerciseAlternative.create({
      data: { id: ids.next(), exerciseId, alternativeId, approvedById: trainerId, createdAt: NOW },
    });
  });

  afterAll(async () => {
    await prisma.syncedMutation.deleteMany({ where: { userId: { in: users } } });
    await prisma.executedSession.deleteMany({ where: { studentId: { in: users } } });
    await prisma.mesocycle.deleteMany({ where: { ownerId: trainerId } });
    await prisma.exercise.deleteMany({ where: { id: { in: [exerciseId, alternativeId] } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
  });

  it('10 vezes em sequência e 10 ao mesmo tempo gravam uma vez', async () => {
    const { studentId, prescribedSessionId, itemId } = await studentWithWorkout();
    const w = workout(prescribedSessionId, itemId);
    const lote = {
      deviceId: ids.next(),
      mutations: [w.start, w.set(1), w.set(2), w.set(3), w.finish],
    };

    for (let i = 0; i < 10; i++) await push.execute(studentId, lote);
    await Promise.all(Array.from({ length: 10 }, () => push.execute(studentId, lote)));

    expect(await stored(studentId)).toEqual({ sessions: 1, sets: 3, keys: 5 });
    const finished = await prisma.executedSession.findUniqueOrThrow({ where: { id: w.sessionId } });
    expect(finished).toMatchObject({ status: 'FINISHED', completedSets: 3, rpe: 8 });
    expect(finished.volumeKg?.toNumber()).toBe(1800);
  });

  it('recusa no meio desfaz só ela, grava a chave REJECTED e o reenvio é DUPLICATE', async () => {
    const { studentId, prescribedSessionId, itemId } = await studentWithWorkout();
    const w = workout(prescribedSessionId, itemId);
    const bad = w.set(2, { loadKg: 5000 });
    const lote = { deviceId: ids.next(), mutations: [w.start, w.set(1), bad, w.set(3)] };

    const first = await push.execute(studentId, lote);
    const again = await push.execute(studentId, lote);

    expect(first.map((r) => r.status)).toEqual(['APPLIED', 'APPLIED', 'REJECTED', 'APPLIED']);
    expect(again.map((r) => r.status)).toEqual(Array(4).fill('DUPLICATE'));
    expect(await stored(studentId)).toEqual({ sessions: 1, sets: 2, keys: 4 });
    const key = await prisma.syncedMutation.findUniqueOrThrow({
      where: { clientMutationId: bad.clientMutationId },
    });
    expect(key).toMatchObject({ result: 'REJECTED', errorCode: 'VALIDATION_ERROR' });
  });

  it('fluxo completo: troca, anota, corrige série, pula e finaliza com totais', async () => {
    const { studentId, prescribedSessionId, itemId } = await studentWithWorkout();
    const w = workout(prescribedSessionId, itemId);
    const swapped = { exerciseId: alternativeId };
    const second = w.set(2, { ...swapped, reps: 4 });
    const mutation = (type: 'EXERCISE_SUBSTITUTE' | 'EXERCISE_NOTE', payload: object) => ({
      clientMutationId: ids.next(),
      type,
      occurredAt: at(2),
      payload: { sessionId: w.sessionId, prescribedItemId: itemId, ...payload },
    });

    const results = await push.execute(studentId, {
      deviceId: ids.next(),
      mutations: [
        w.start,
        mutation('EXERCISE_SUBSTITUTE', { substituteExerciseId: alternativeId }),
        w.set(1, swapped),
        second,
        { ...w.set(2), payload: { ...second.payload, reps: 9 } },
        mutation('EXERCISE_NOTE', { text: 'Sem halteres de 30 kg.' }),
        w.finish,
      ],
    });

    expect(results.map((r) => r.status)).toEqual(Array(7).fill('APPLIED'));
    const row = await prisma.executedSession.findUniqueOrThrow({
      where: { id: w.sessionId },
      include: { items: true, sets: { orderBy: { setNumber: 'asc' } } },
    });
    expect(row.prescribedSessionId).toBe(prescribedSessionId);
    expect(row.sets.map((set) => [set.exerciseId, set.reps])).toEqual([
      [alternativeId, 10],
      [alternativeId, 9],
    ]);
    expect(row.items).toEqual([
      expect.objectContaining({
        prescribedItemId: itemId,
        substituteExerciseId: alternativeId,
        note: 'Sem halteres de 30 kg.',
      }),
    ]);
    expect(row).toMatchObject({ status: 'FINISHED', completedSets: 2, prescribedSets: 3 });
    expect(row.volumeKg?.toNumber()).toBe(1140);
  });
});
