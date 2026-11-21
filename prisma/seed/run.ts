import type { Prisma, PrismaClient } from '../../src/generated/prisma/client.js';
import { FixedClock, UuidV7Generator } from '../../src/platform/clock-and-ids/index.js';
import { BADGES } from './badges.js';
import { EQUIPMENT, MUSCLE_GROUPS } from './catalogs.js';
import { loadExerciseSeed, type ExerciseSeed } from './exercises.js';
import { SYSTEM_SETTINGS_SEED } from './system-settings.js';

export interface SeedSummary {
  muscleGroups: number;
  equipment: number;
  badges: number;
  systemSettings: number;
  exercises: number;
}

/**
 * Seed idempotente: rodar de novo não duplica nada. Catálogos e badges são definidos no código e
 * o seed atualiza rótulos e critérios; parâmetros de sistema só são criados quando faltam, para não
 * desfazer um ajuste feito na base. Exercícios base vêm de prisma/seed-data/exercises.json e são
 * atualizados pela chave estável (seedKey); os criados por treinadores nunca são tocados. Tudo numa
 * transação.
 */
export async function runSeed(
  prisma: PrismaClient,
  now: Date,
  exercises: ExerciseSeed[] = loadExerciseSeed(),
): Promise<SeedSummary> {
  await prisma.$transaction(async (tx) => {
    for (const [sortOrder, { key, label }] of MUSCLE_GROUPS.entries()) {
      await tx.muscleGroup.upsert({
        where: { key },
        create: { key, label, sortOrder },
        update: { label, sortOrder },
      });
    }
    for (const [sortOrder, { key, label }] of EQUIPMENT.entries()) {
      await tx.equipment.upsert({
        where: { key },
        create: { key, label, sortOrder },
        update: { label, sortOrder },
      });
    }
    for (const [sortOrder, { key, ...badge }] of BADGES.entries()) {
      await tx.badge.upsert({
        where: { key },
        create: { key, ...badge, sortOrder },
        update: { ...badge, sortOrder },
      });
    }
    for (const [key, value] of Object.entries(SYSTEM_SETTINGS_SEED)) {
      await tx.systemSetting.upsert({
        where: { key },
        create: { key, value, updatedAt: now },
        update: {},
      });
    }
    await seedExercises(tx, exercises, now);
  });

  return {
    muscleGroups: MUSCLE_GROUPS.length,
    equipment: EQUIPMENT.length,
    badges: BADGES.length,
    systemSettings: Object.keys(SYSTEM_SETTINGS_SEED).length,
    exercises: exercises.length,
  };
}

/**
 * Upsert por seedKey: conteúdo do JSON prevalece (nome, catálogo, instruções, badgeKey); mídia
 * enviada depois pelo painel fica, e o vídeo externo só muda se o JSON trouxer um. Depois, as
 * alternativas da base (approvedById nulo) são regravadas na ordem do arquivo.
 */
async function seedExercises(
  tx: Prisma.TransactionClient,
  exercises: ExerciseSeed[],
  now: Date,
): Promise<void> {
  const ids = new UuidV7Generator(new FixedClock(now));
  const idByKey = new Map<string, string>();
  for (const item of exercises) {
    const content = {
      name: item.name,
      muscleGroupKey: item.muscleGroup,
      equipmentKey: item.equipment,
      instructions: item.instructions,
      badgeKey: item.badgeKey ?? null,
      ...(item.videoUrl && { videoUrl: item.videoUrl }),
    };
    const row = await tx.exercise.upsert({
      where: { seedKey: item.key },
      create: {
        id: ids.next(),
        seedKey: item.key,
        ownerId: null,
        ...content,
        createdAt: now,
        updatedAt: now,
      },
      update: { ...content, updatedAt: now },
      select: { id: true },
    });
    idByKey.set(item.key, row.id);
  }
  for (const item of exercises) {
    const exerciseId = idByKey.get(item.key);
    if (!exerciseId) continue;
    await tx.exerciseAlternative.deleteMany({ where: { exerciseId, approvedById: null } });
    const alternatives = (item.alternatives ?? []).flatMap((key) => idByKey.get(key) ?? []);
    if (alternatives.length === 0) continue;
    await tx.exerciseAlternative.createMany({
      data: alternatives.map((alternativeId) => ({
        id: ids.next(),
        exerciseId,
        alternativeId,
        approvedById: null,
        createdAt: now,
      })),
    });
  }
}
