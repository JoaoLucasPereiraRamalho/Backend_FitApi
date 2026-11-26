import 'dotenv/config';
import type { Prisma } from '../../src/generated/prisma/client.js';
import { GAMIFICATION_BACKFILL } from '../../src/modules/gamification/gamification-backfill.job.js';
import { PasswordHasher } from '../../src/modules/identity/password-hasher.js';
import { Mesocycle } from '../../src/modules/prescription/domain/mesocycle.js';
import type { PrescribedSession } from '../../src/modules/prescription/domain/prescribed-session.js';
import { PrismaMesocycleRepository } from '../../src/modules/prescription/infrastructure/prisma-mesocycle.repository.js';
import {
  FixedClock,
  SystemClock,
  UuidV7Generator,
} from '../../src/platform/clock-and-ids/index.js';
import { loadConfig } from '../../src/platform/config/index.js';
import { PrismaService } from '../../src/platform/database/index.js';
import { createJobQueue } from '../../src/platform/queue/index.js';
import { addDays, localDateOf, weekStartOf } from '../../src/shared-kernel/time/index.js';
import { SYSTEM_SETTINGS_SEED } from './system-settings.js';

/**
 * Dados de demonstração (FT-59): uma treinadora com cinco alunos fictícios, dez semanas de
 * treinos com carga progressiva, medidas, mensagens e um convite pendente. A gamificação sai do
 * recálculo de verdade: o seed enfileira o backfill (sem avisar ninguém) e o worker calcula. Nunca
 * em produção: recusa NODE_ENV production e recusa rodar de novo sobre a demonstração existente.
 *
 *   pnpm db:seed            # antes: catálogos, exercícios base e parâmetros
 *   pnpm dev:worker         # o worker cria as filas ao subir; sem ele o backfill não é enfileirado
 *   pnpm db:seed:demo
 *
 * Entrar como demo-treinadora@fittrack.demo (painel) ou demo-lucas@fittrack.demo (app), com a
 * senha DEMO_PASSWORD (padrão Demo!2026fit).
 */
const PASSWORD = process.env.DEMO_PASSWORD ?? 'Demo!2026fit';
const DOMAIN = 'fittrack.demo';
const TIMEZONE = 'America/Sao_Paulo';
const WEEKS = 10;
const NOW = new SystemClock().now();
const ids = new UuidV7Generator(new FixedClock(NOW));
const MINUTE = 60_000;
const DAY = 86_400_000;

/** Exercícios base da ficha (chaves estáveis do seed), por sessão, com a carga inicial em kg. */
const PLAN: { name: string; subtitle: string; items: [string, number][] }[] = [
  {
    name: 'Treino A',
    subtitle: 'Peito, ombro e tríceps',
    items: [
      ['BENCH_PRESS_BARBELL', 40],
      ['INCLINE_BENCH_PRESS_DUMBBELL', 14],
      ['LATERAL_RAISE', 6],
      ['TRICEPS_ROPE_PUSHDOWN', 15],
    ],
  },
  {
    name: 'Treino B',
    subtitle: 'Costas e bíceps',
    items: [
      ['LAT_PULLDOWN', 35],
      ['BENT_OVER_ROW_BARBELL', 30],
      ['SEATED_CABLE_ROW', 30],
      ['BARBELL_CURL', 15],
    ],
  },
  {
    name: 'Treino C',
    subtitle: 'Pernas',
    items: [
      ['BACK_SQUAT', 40],
      ['LEG_PRESS', 100],
      ['LYING_LEG_CURL', 25],
      ['STANDING_CALF_RAISE', 30],
    ],
  },
];

interface StudentProfile {
  slug: string;
  name: string;
  /** Dias da semana (0 = segunda) em que treina, por semana desde a mais antiga. */
  days: (week: number) => number[];
  rpe: (week: number) => number;
  /** Ganho de carga a cada duas semanas, em kg (pessoas progridem em ritmos diferentes). */
  step: number;
}

const STUDENTS: StudentProfile[] = [
  {
    slug: 'lucas',
    name: 'Lucas Andrade',
    days: () => [0, 1, 2, 3, 4],
    rpe: (w) => 7 + (w % 2),
    step: 2.5,
  },
  {
    slug: 'beatriz',
    name: 'Beatriz Souza',
    days: (w) => (w % 3 === 0 ? [0, 1, 2, 3, 4] : [0, 2, 4]),
    rpe: () => 7,
    step: 1.25,
  },
  {
    slug: 'rafael',
    name: 'Rafael Lima',
    // Treinou bem e sumiu nas últimas três semanas.
    days: (w) => (w < WEEKS - 3 ? [0, 1, 2, 3, 4] : []),
    rpe: () => 8,
    step: 2.5,
  },
  {
    slug: 'juliana',
    name: 'Juliana Costa',
    // Começou há duas semanas.
    days: (w) => (w >= WEEKS - 2 ? [0, 2, 3, 4] : []),
    rpe: () => 6,
    step: 1.25,
  },
  {
    slug: 'pedro',
    name: 'Pedro Alves',
    days: () => [0, 1, 2, 3, 4],
    // Esforço alto nas últimas semanas: aparece em alerta para a treinadora.
    rpe: (w) => (w >= WEEKS - 2 ? 10 : 8),
    step: 2.5,
  },
];

const email = (slug: string) => `demo-${slug}@${DOMAIN}`;

async function main(): Promise<void> {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('db:seed:demo não roda com NODE_ENV=production.');
  }
  const config = loadConfig(process.env);
  const prisma = new PrismaService(config);
  await prisma.onModuleInit();
  try {
    if (await prisma.user.findUnique({ where: { email: email('treinadora') } })) {
      throw new Error(`A demonstração já existe; apague os usuários @${DOMAIN} antes.`);
    }
    const exercises = await prisma.exercise.findMany({
      where: { ownerId: null, seedKey: { in: PLAN.flatMap((s) => s.items.map(([key]) => key)) } },
      select: { id: true, seedKey: true },
    });
    const exerciseId = (key: string) => {
      const found = exercises.find((exercise) => exercise.seedKey === key);
      if (!found) throw new Error(`Exercício base ${key} ausente: rode pnpm db:seed antes.`);
      return found.id;
    };

    const passwordHash = await new PasswordHasher().hash(PASSWORD);
    const createUser = async (slug: string, name: string, role: 'TRAINER' | 'STUDENT') => {
      const id = ids.next();
      const createdAt = new Date(NOW.getTime() - (WEEKS + 1) * 7 * DAY);
      await prisma.user.create({
        data: {
          id,
          name,
          email: email(slug),
          passwordHash,
          role,
          timezone: TIMEZONE,
          emailVerifiedAt: createdAt,
          createdAt,
          updatedAt: createdAt,
        },
      });
      await prisma.consent.createMany({
        data: (['TERMS_OF_USE', 'PRIVACY_POLICY'] as const).map((type) => ({
          id: ids.next(),
          userId: id,
          type,
          version:
            type === 'TERMS_OF_USE'
              ? SYSTEM_SETTINGS_SEED.termsOfUseVersion
              : SYSTEM_SETTINGS_SEED.privacyPolicyVersion,
          grantedAt: createdAt,
        })),
      });
      return id;
    };

    const trainerId = await createUser('treinadora', 'Carla Mendes', 'TRAINER');
    await prisma.trainerProfile.create({
      data: { userId: trainerId, cref: '123456-G/SP', specialties: ['Hipertrofia', 'Força'] },
    });
    await prisma.invite.create({
      data: {
        id: ids.next(),
        trainerId,
        code: 'DM-0001',
        tokenHash: `demo-${ids.next()}`,
        status: 'PENDING',
        expiresAt: new Date(NOW.getTime() + 5 * DAY),
        createdAt: new Date(NOW.getTime() - 2 * DAY),
      },
    });

    const today = localDateOf(NOW, TIMEZONE);
    const firstMonday = addDays(weekStartOf(today), -7 * (WEEKS - 1));
    const repository = new PrismaMesocycleRepository();
    const studentIds: string[] = [];

    for (const profile of STUDENTS) {
      const studentId = await createUser(profile.slug, profile.name, 'STUDENT');
      studentIds.push(studentId);
      const linkId = ids.next();
      const startedAt = new Date(NOW.getTime() - WEEKS * 7 * DAY);
      await prisma.link.create({
        data: { id: linkId, trainerId, studentId, status: 'ACTIVE', startedAt },
      });

      const sessions: PrescribedSession[] = PLAN.map((plan, s) => ({
        id: ids.next(),
        name: plan.name,
        subtitle: plan.subtitle,
        position: s + 1,
        items: plan.items.map(([key], i) => ({
          id: ids.next(),
          exerciseId: exerciseId(key),
          position: i + 1,
          sets: 3,
          repsMin: 8,
          repsMax: 12,
          restSeconds: 90,
          cadence: null,
          note: null,
          group: null,
        })),
      }));
      const mesocycle = Mesocycle.draft({
        id: ids.next(),
        ownerId: trainerId,
        studentId,
        content: {
          name: 'Hipertrofia ABC',
          focus: 'Hipertrofia',
          startsOn: today,
          endsOn: addDays(today, 7 * 8 - 1),
          sessions,
        },
        now: NOW,
      });
      // Como no painel: o repositório só grava sessões e itens do rascunho, depois ativa.
      await prisma.$transaction(async (tx) => {
        await repository.save(tx, mesocycle);
        mesocycle.activate(NOW, today);
        await repository.save(tx, mesocycle);
      });
      const prescribed = mesocycle.snapshot.sessions;

      const executed: Prisma.ExecutedSessionCreateManyInput[] = [];
      const sets: Prisma.ExecutedSetCreateManyInput[] = [];
      let rotation = 0;
      for (let week = 0; week < WEEKS; week++) {
        for (const weekday of profile.days(week)) {
          const localDate = addDays(firstMonday, week * 7 + weekday);
          if (localDate > today) continue;
          // 18h no fuso do aluno (UTC-3), 55 minutos de treino.
          const startedAt = new Date(`${localDate}T21:00:00Z`);
          const finishedAt = new Date(startedAt.getTime() + 55 * MINUTE);
          if (finishedAt > NOW) continue;
          const session = prescribed[rotation % prescribed.length]!;
          rotation += 1;
          const id = ids.next();
          let volume = 0;
          session.items.forEach((item, i) => {
            const base = PLAN[session.position - 1]!.items[i]![1];
            const loadKg = base + Math.floor(week / 2) * profile.step;
            for (let setNumber = 1; setNumber <= item.sets; setNumber++) {
              const reps = 12 - setNumber;
              volume += loadKg * reps;
              const completedAt = new Date(
                startedAt.getTime() + (i * item.sets + setNumber) * 4 * MINUTE,
              );
              sets.push({
                id: ids.next(),
                sessionId: id,
                prescribedItemId: item.id,
                exerciseId: item.exerciseId,
                setNumber,
                loadKg,
                reps,
                actualRestSeconds: 90,
                isExtra: false,
                completedAt,
                createdAt: completedAt,
                updatedAt: completedAt,
              });
            }
          });
          const prescribedSets = session.items.reduce((sum, item) => sum + item.sets, 0);
          executed.push({
            id,
            studentId,
            prescribedSessionId: session.id,
            status: 'FINISHED',
            startedAt,
            lastActivityAt: finishedAt,
            finishedAt,
            // Como se o app tivesse sincronizado na hora: a semana conta para a gamificação.
            finishReceivedAt: finishedAt,
            closedBy: 'STUDENT',
            timezone: TIMEZONE,
            localDate: new Date(`${localDate}T00:00:00Z`),
            rpe: profile.rpe(week),
            durationSeconds: 55 * 60,
            volumeKg: volume,
            completedSets: prescribedSets,
            prescribedSets,
            countedForGamification: true,
            createdAt: finishedAt,
            updatedAt: finishedAt,
          });
        }
      }
      await prisma.executedSession.createMany({ data: executed });
      for (let i = 0; i < sets.length; i += 5000) {
        await prisma.executedSet.createMany({ data: sets.slice(i, i + 5000) });
      }

      await prisma.bodyMeasurement.createMany({
        data: Array.from({ length: 4 }, (_, n) => ({
          id: ids.next(),
          studentId,
          measuredAt: new Date(NOW.getTime() - (WEEKS - n * 3) * 7 * DAY),
          weightKg: 78 - n * 0.8,
          bodyFatPercent: 22 - n * 0.7,
          waistCm: 86 - n,
          createdAt: NOW,
        })),
      });

      const conversationId = ids.next();
      const lastMessageAt = new Date(NOW.getTime() - DAY);
      await prisma.conversation.create({
        data: {
          id: conversationId,
          linkId,
          trainerId,
          studentId,
          createdAt: startedAt,
          lastMessageAt,
        },
      });
      await prisma.message.createMany({
        data: [
          {
            id: ids.next(),
            conversationId,
            senderId: trainerId,
            text: `Oi, ${profile.name.split(' ')[0]}! Sua ficha nova está no app.`,
            sentAt: new Date(lastMessageAt.getTime() - 2 * DAY),
            readAt: new Date(lastMessageAt.getTime() - DAY),
          },
          {
            id: ids.next(),
            conversationId,
            senderId: studentId,
            text: 'Valeu! Fiz o Treino A hoje.',
            sentAt: lastMessageAt,
            readAt: null,
          },
        ],
      });
      process.stdout.write(`${profile.name}: ${executed.length} treinos\n`);
    }

    // Gamificação pelo recálculo de verdade, sem notificar (é histórico). Pela fila, como o
    // pnpm gamification:backfill: subir o AppModule aqui exigiria os metadados de decorators, que
    // o tsx não gera.
    const queue = createJobQueue(config.databaseUrl);
    await queue.start();
    try {
      if (await queue.getQueue(GAMIFICATION_BACKFILL)) {
        await queue.send(GAMIFICATION_BACKFILL, { studentIds });
        process.stdout.write('Gamificação enfileirada: o worker calcula em alguns segundos.\n');
      } else {
        process.stdout.write(
          `Fila ${GAMIFICATION_BACKFILL} ainda não existe: suba o worker (pnpm dev:worker) e rode pnpm build && pnpm gamification:backfill ${studentIds.join(' ')}\n`,
        );
      }
    } finally {
      await queue.stop({ graceful: true });
    }
    process.stdout.write(
      `Demonstração pronta. Painel: ${email('treinadora')}; app: ${email('lucas')}; senha: ${PASSWORD}\n`,
    );
  } finally {
    await prisma.onModuleDestroy();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
