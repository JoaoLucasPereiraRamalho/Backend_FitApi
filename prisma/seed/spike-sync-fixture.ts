import 'dotenv/config';
import { pathToFileURL } from 'node:url';
import { PrismaClient } from '../../src/generated/prisma/client.js';
import { createPgAdapter } from '../../src/platform/database/pg-adapter.js';
import { runSeed } from './run.js';

// Cenário do spike de sincronização (FT-5): aluno com ficha ativa de 5 exercícios x 4 séries
// = 20 séries. Ids fixos para o protótipo mobile e o teste de queda de rede usarem os mesmos.
// Só para a branch spike/sync; nunca rodar em homologação.
const id = (n: number) => `0193f000-0000-7000-8000-${n.toString().padStart(12, '0')}`;

export const SPIKE_FIXTURE = {
  trainerId: id(1),
  studentId: id(2),
  mesocycleId: id(3),
  prescribedSessionId: id(4),
  items: [0, 1, 2, 3, 4].map((i) => ({ prescribedItemId: id(20 + i), exerciseId: id(10 + i) })),
  setsPerItem: 4,
} as const;

export async function createSpikeFixture(prisma: PrismaClient, now: Date): Promise<void> {
  await runSeed(prisma, now);
  const user = (userId: string, role: 'TRAINER' | 'STUDENT', name: string) =>
    prisma.user.upsert({
      where: { id: userId },
      create: {
        id: userId,
        name,
        email: `${userId}@spike.local`,
        role,
        timezone: 'America/Sao_Paulo',
        createdAt: now,
        updatedAt: now,
      },
      update: {},
    });
  await user(SPIKE_FIXTURE.trainerId, 'TRAINER', 'Treinador do spike');
  await user(SPIKE_FIXTURE.studentId, 'STUDENT', 'Aluno do spike');

  for (const [i, { exerciseId }] of SPIKE_FIXTURE.items.entries()) {
    await prisma.exercise.upsert({
      where: { id: exerciseId },
      create: {
        id: exerciseId,
        ownerId: SPIKE_FIXTURE.trainerId,
        name: `Exercício do spike ${i + 1}`,
        muscleGroupKey: 'CHEST',
        equipmentKey: 'BARBELL',
        instructions: [],
        createdAt: now,
        updatedAt: now,
      },
      update: {},
    });
  }

  await prisma.mesocycle.upsert({
    where: { id: SPIKE_FIXTURE.mesocycleId },
    create: {
      id: SPIKE_FIXTURE.mesocycleId,
      ownerId: SPIKE_FIXTURE.trainerId,
      studentId: SPIKE_FIXTURE.studentId,
      name: 'Ficha do spike',
      status: 'ACTIVE',
      activatedAt: now,
      createdAt: now,
      updatedAt: now,
    },
    update: {},
  });
  await prisma.prescribedSession.upsert({
    where: { id: SPIKE_FIXTURE.prescribedSessionId },
    create: {
      id: SPIKE_FIXTURE.prescribedSessionId,
      mesocycleId: SPIKE_FIXTURE.mesocycleId,
      name: 'Treino A',
      position: 1,
    },
    update: {},
  });
  for (const [i, { prescribedItemId, exerciseId }] of SPIKE_FIXTURE.items.entries()) {
    await prisma.prescribedItem.upsert({
      where: { id: prescribedItemId },
      create: {
        id: prescribedItemId,
        sessionId: SPIKE_FIXTURE.prescribedSessionId,
        exerciseId,
        position: i + 1,
        sets: SPIKE_FIXTURE.setsPerItem,
        repsMin: 8,
        repsMax: 12,
      },
      update: {},
    });
  }
}

async function main(): Promise<void> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL não definida');
  const prisma = new PrismaClient({ adapter: createPgAdapter(connectionString) });
  try {
    await createSpikeFixture(prisma, new Date());
    console.log(JSON.stringify(SPIKE_FIXTURE, null, 2));
  } finally {
    await prisma.$disconnect();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    console.error(error);
    process.exit(1);
  });
}
