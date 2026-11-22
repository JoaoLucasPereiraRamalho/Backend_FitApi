import 'dotenv/config';
import type { Prisma } from '../../src/generated/prisma/client.js';
import { content, day, session } from '../../src/modules/prescription/__tests__/fixtures.js';
import { Mesocycle } from '../../src/modules/prescription/domain/mesocycle.js';
import { PrismaMesocycleRepository } from '../../src/modules/prescription/infrastructure/prisma-mesocycle.repository.js';
import { PasswordHasher } from '../../src/modules/identity/password-hasher.js';
import {
  FixedClock,
  SystemClock,
  UuidV7Generator,
} from '../../src/platform/clock-and-ids/index.js';
import { loadConfig } from '../../src/platform/config/index.js';
import { PrismaService } from '../../src/platform/database/index.js';

/**
 * Massa do teste de carga (docs/perf/sprint-06.md): um treinador com PERF_STUDENTS alunos
 * (padrão 200), cada um com ficha ativa de 3 sessões × 5 exercícios e PERF_MONTHS meses
 * (padrão 6) de histórico, 3 treinos por semana com 15 séries cada. Só para homologação: recusa
 * rodar se o treinador de carga já existe.
 *
 *   PERF_PASSWORD=... pnpm perf:seed
 */
const STUDENTS = Number(process.env.PERF_STUDENTS ?? 200);
const MONTHS = Number(process.env.PERF_MONTHS ?? 6);
const PASSWORD = process.env.PERF_PASSWORD ?? 'Carga!2026perf';
// O histórico termina agora: a massa é criada para o momento em que o teste vai rodar.
const NOW = new SystemClock().now();
const ids = new UuidV7Generator(new FixedClock(NOW));
const DAY = 86_400_000;

async function main() {
  const prisma = new PrismaService(loadConfig(process.env));
  await prisma.onModuleInit();
  const trainerEmail = 'perf-trainer@perf.local';
  if (await prisma.user.findUnique({ where: { email: trainerEmail } })) {
    throw new Error('A massa de carga já existe; apague os usuários @perf.local antes.');
  }
  const passwordHash = await new PasswordHasher().hash(PASSWORD);
  const user = (email: string, name: string, role: 'TRAINER' | 'STUDENT') => ({
    id: ids.next(),
    name,
    email,
    passwordHash,
    role,
    timezone: 'America/Sao_Paulo',
    emailVerifiedAt: NOW,
    createdAt: NOW,
    updatedAt: NOW,
  });

  const trainer = user(trainerEmail, 'Treinador de Carga', 'TRAINER');
  await prisma.user.create({ data: trainer });
  await prisma.trainerProfile.create({
    data: { userId: trainer.id, cref: '000000-G/SP', specialties: ['Carga'] },
  });
  const exerciseIds = Array.from({ length: 15 }, () => ids.next());
  await prisma.exercise.createMany({
    data: exerciseIds.map((id, i) => ({
      id,
      ownerId: trainer.id,
      name: `Exercício de carga ${i + 1}`,
      muscleGroupKey: 'CHEST',
      equipmentKey: 'BARBELL',
      instructions: [],
      createdAt: NOW,
      updatedAt: NOW,
    })),
  });

  const repository = new PrismaMesocycleRepository();
  const weeks = Math.round((MONTHS * 30) / 7);
  for (let n = 1; n <= STUDENTS; n++) {
    const student = user(`perf-student-${n}@perf.local`, `Aluno de Carga ${n}`, 'STUDENT');
    await prisma.user.create({ data: student });
    await prisma.link.create({
      data: {
        id: ids.next(),
        trainerId: trainer.id,
        studentId: student.id,
        status: 'ACTIVE',
        startedAt: new Date(NOW.getTime() - (weeks + 1) * 7 * DAY),
      },
    });
    const mesocycle = Mesocycle.draft({
      id: ids.next(),
      ownerId: trainer.id,
      studentId: student.id,
      content: content(
        ['A', 'B', 'C']
          .map((letter, s) => ({
            ...session(
              `Treino ${letter}`,
              exerciseIds
                .slice(s * 5, s * 5 + 5)
                .map((exerciseId, i) => ({ exerciseId, position: i + 1 })),
            ),
            id: ids.next(),
            position: s + 1,
          }))
          .map((s) => ({ ...s, items: s.items.map((i) => ({ ...i, id: ids.next() })) })),
      ),
      now: NOW,
    });
    mesocycle.activate(NOW, day(NOW.toISOString().slice(0, 10)));
    await prisma.$transaction((tx) => repository.save(tx, mesocycle));
    const sessions = mesocycle.snapshot.sessions;

    const executed: Prisma.ExecutedSessionCreateManyInput[] = [];
    const sets: Prisma.ExecutedSetCreateManyInput[] = [];
    for (let w = 0; w < weeks; w++) {
      for (const offset of [0, 2, 4]) {
        const startedAt = new Date(NOW.getTime() - (weeks - w) * 7 * DAY + offset * DAY);
        const finishedAt = new Date(startedAt.getTime() + 55 * 60_000);
        const prescribed = sessions[(w * 3 + offset / 2) % 3]!;
        const id = ids.next();
        executed.push({
          id,
          studentId: student.id,
          prescribedSessionId: prescribed.id,
          status: 'FINISHED',
          startedAt,
          lastActivityAt: finishedAt,
          finishedAt,
          closedBy: 'STUDENT',
          timezone: student.timezone,
          localDate: new Date(startedAt.toISOString().slice(0, 10)),
          rpe: 6 + ((w + offset) % 5),
          durationSeconds: 3300,
          volumeKg: 6000,
          completedSets: 15,
          prescribedSets: 15,
          createdAt: finishedAt,
          updatedAt: finishedAt,
        });
        prescribed.items.forEach((item) => {
          for (let setNumber = 1; setNumber <= 3; setNumber++) {
            sets.push({
              id: ids.next(),
              sessionId: id,
              prescribedItemId: item.id,
              exerciseId: item.exerciseId,
              setNumber,
              loadKg: 40 + w,
              reps: 10,
              isExtra: false,
              completedAt: finishedAt,
              createdAt: finishedAt,
              updatedAt: finishedAt,
            });
          }
        });
      }
    }
    await prisma.executedSession.createMany({ data: executed });
    for (let i = 0; i < sets.length; i += 5000) {
      await prisma.executedSet.createMany({ data: sets.slice(i, i + 5000) });
    }
    if (n % 20 === 0) process.stdout.write(`${n}/${STUDENTS} alunos\n`);
  }
  await prisma.onModuleDestroy();
}

await main();
