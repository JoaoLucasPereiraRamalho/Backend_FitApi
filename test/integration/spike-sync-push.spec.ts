import 'dotenv/config';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { createSpikeFixture, SPIKE_FIXTURE } from '../../prisma/seed/spike-sync-fixture.js';
import {
  FixedClock,
  SystemClock,
  UuidV7Generator,
} from '../../src/platform/clock-and-ids/index.js';
import { loadConfig } from '../../src/platform/config/index.js';
import { PrismaService } from '../../src/platform/database/index.js';
import { createFastifyAdapter } from '../../src/platform/logging/index.js';

// Spike do FT-5, Parte 2: reenviar o mesmo lote não grava duas vezes.
const START = new Date('2026-11-16T20:00:00Z');
const ids = new UuidV7Generator(new FixedClock(START));

type Result = { clientMutationId: string; status: string; error?: { code: string } };

describe('spike: POST /v1/sync/push idempotente (PostgreSQL)', () => {
  let app: NestFastifyApplication;
  let prisma: PrismaService;
  const students: string[] = [];

  const newStudent = async () => {
    const id = ids.next();
    students.push(id);
    await prisma.user.create({
      data: {
        id,
        name: 'Aluno do teste',
        email: `${id}@teste.local`,
        role: 'STUDENT',
        timezone: 'America/Sao_Paulo',
        createdAt: START,
        updatedAt: START,
      },
    });
    return id;
  };

  const at = (seconds: number) => new Date(START.getTime() + seconds * 1000).toISOString();

  /** Lote do cenário: início, 20 séries (5 exercícios x 4) e fim. */
  const workoutBatch = () => {
    const sessionId = ids.next();
    const sets = SPIKE_FIXTURE.items.flatMap(({ prescribedItemId, exerciseId }, item) =>
      [1, 2, 3, 4].map((setNumber) => {
        const seconds = 60 + (item * 4 + setNumber) * 90;
        return {
          clientMutationId: ids.next(),
          type: 'SET_UPSERT',
          occurredAt: at(seconds),
          payload: {
            sessionId,
            setId: ids.next(),
            prescribedItemId,
            exerciseId,
            setNumber,
            loadKg: 50 + item * 10,
            reps: 10,
            actualRestSeconds: 90,
            isExtra: false,
            completedAt: at(seconds),
          },
        };
      }),
    );
    return {
      sessionId,
      mutations: [
        {
          clientMutationId: ids.next(),
          type: 'SESSION_START',
          occurredAt: at(0),
          payload: { sessionId, prescribedSessionId: SPIKE_FIXTURE.prescribedSessionId },
        },
        ...sets,
        {
          clientMutationId: ids.next(),
          type: 'SESSION_FINISH',
          occurredAt: at(2000),
          payload: { sessionId, rpe: 8 },
        },
      ],
    };
  };

  const push = (studentId: string, mutations: unknown[], deviceId = SPIKE_FIXTURE.trainerId) =>
    request(app.getHttpServer())
      .post('/v1/sync/push')
      .set('X-Student-Id', studentId)
      .send({ deviceId, mutations });

  const results = (res: { body: unknown }) =>
    (res.body as { data: { results: Result[] } }).data.results;
  const statuses = (res: { body: unknown }) => results(res).map((r) => r.status);

  const stored = async (studentId: string) => ({
    sessions: await prisma.executedSession.count({ where: { studentId } }),
    sets: await prisma.executedSet.count({ where: { session: { studentId } } }),
    keys: await prisma.syncedMutation.count({ where: { userId: studentId } }),
  });

  beforeAll(async () => {
    process.env.LOG_LEVEL = 'fatal';
    prisma = new PrismaService(loadConfig(process.env));
    await prisma.onModuleInit();
    await createSpikeFixture(prisma, START);

    const { AppModule } = await import('../../src/app.module.js');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestFastifyApplication>(
      createFastifyAdapter(new UuidV7Generator(new SystemClock())),
    );
    app.setGlobalPrefix('v1');
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });

  afterAll(async () => {
    await prisma.executedSession.deleteMany({ where: { studentId: { in: students } } });
    await prisma.user.deleteMany({ where: { id: { in: students } } });
    await app?.close();
    await prisma.onModuleDestroy();
  });

  it('reenviar o mesmo lote 10 vezes grava uma vez', async () => {
    const student = await newStudent();
    const { mutations } = workoutBatch();

    const first = await push(student, mutations).expect(200);
    expect(statuses(first)).toEqual(mutations.map(() => 'APPLIED'));
    for (let i = 0; i < 9; i++) {
      const again = await push(student, mutations).expect(200);
      expect(statuses(again)).toEqual(mutations.map(() => 'DUPLICATE'));
    }

    expect(await stored(student)).toEqual({ sessions: 1, sets: 20, keys: 22 });
  });

  it('10 cópias do mesmo lote em paralelo aplicam cada mutação uma única vez', async () => {
    const student = await newStudent();
    const { sessionId, mutations } = workoutBatch();

    const responses = await Promise.all(
      Array.from({ length: 10 }, () => push(student, mutations).expect(200)),
    );

    const appliedPerMutation = mutations.map(
      (m) =>
        responses.filter((r) =>
          results(r).some(
            (res) => res.clientMutationId === m.clientMutationId && res.status === 'APPLIED',
          ),
        ).length,
    );
    expect(appliedPerMutation).toEqual(mutations.map(() => 1));
    expect(await stored(student)).toEqual({ sessions: 1, sets: 20, keys: 22 });
    expect(
      await prisma.executedSession.findUniqueOrThrow({ where: { id: sessionId } }),
    ).toMatchObject({ status: 'FINISHED', completedSets: 20, prescribedSets: 20 });
  });

  it('resposta perdida no meio: reenviar o lote inteiro não duplica o que já foi gravado', async () => {
    const student = await newStudent();
    const { mutations } = workoutBatch();

    await push(student, mutations.slice(0, 11)).expect(200);
    const resend = await push(student, mutations).expect(200);

    expect(statuses(resend)).toEqual([
      ...Array<string>(11).fill('DUPLICATE'),
      ...Array<string>(11).fill('APPLIED'),
    ]);
    expect(await stored(student)).toEqual({ sessions: 1, sets: 20, keys: 22 });
  });

  it('série que chega antes do início da sessão volta DEFERRED e é aplicada depois', async () => {
    const student = await newStudent();
    const { mutations } = workoutBatch();
    const [start, firstSet] = mutations;

    const early = await push(student, [firstSet]).expect(200);
    expect(statuses(early)).toEqual(['DEFERRED']);
    expect(await stored(student)).toEqual({ sessions: 0, sets: 0, keys: 0 });

    const later = await push(student, [start, firstSet]).expect(200);
    expect(statuses(later)).toEqual(['APPLIED', 'APPLIED']);
  });

  it('mutação recusada volta REJECTED uma vez e DUPLICATE no reenvio', async () => {
    const student = await newStudent();
    const unsupported = {
      clientMutationId: ids.next(),
      type: 'MESSAGE_SEND',
      occurredAt: at(0),
      payload: {},
    };

    const first = await push(student, [unsupported]).expect(200);
    expect(first.body.data.results[0]).toMatchObject({
      status: 'REJECTED',
      error: { code: 'VALIDATION_ERROR' },
    });
    const again = await push(student, [unsupported]).expect(200);
    expect(statuses(again)).toEqual(['DUPLICATE']);
  });

  it('recusa uma segunda sessão em andamento com ACTIVE_SESSION_EXISTS', async () => {
    const student = await newStudent();
    const first = workoutBatch().mutations[0];
    const second = workoutBatch().mutations[0];

    const res = await push(student, [first, second]).expect(200);

    expect(res.body.data.results).toMatchObject([
      { status: 'APPLIED' },
      { status: 'REJECTED', error: { code: 'ACTIVE_SESSION_EXISTS' } },
    ]);
    expect(await stored(student)).toMatchObject({ sessions: 1 });
  });

  it('lote mal formado responde 422 sem gravar nada', async () => {
    const student = await newStudent();

    await push(student, []).expect(422);
    await request(app.getHttpServer())
      .post('/v1/sync/push')
      .send({ deviceId: SPIKE_FIXTURE.trainerId, mutations: workoutBatch().mutations })
      .expect(422);
    expect(await stored(student)).toEqual({ sessions: 0, sets: 0, keys: 0 });
  });
});
