import { z } from 'zod';

// Formato das respostas da gamificação, para o OpenAPI. A forma real sai de GamificationQueries.

const localDate = z.iso.date();
const timestamp = z.iso.datetime();

const badgeSummary = z.object({ key: z.string(), name: z.string(), unlockedAt: timestamp });

export const gamificationResponse = z.object({
  weeklyGoalDays: z.number().int(),
  currentStreak: z.number().int(),
  bestStreak: z.number().int(),
  completedWeeks: z.number().int(),
  currentWeek: z.object({
    weekStart: localDate,
    weekEnd: localDate,
    trainedDays: z.number().int(),
    remainingDays: z.number().int().meta({ description: 'Treinos que faltam para a meta' }),
    completed: z.boolean(),
    trainedLocalDates: z.array(localDate),
  }),
  nextGoal: z
    .object({
      badgeKey: z.string(),
      name: z.string(),
      targetWeeks: z.number().int(),
      progressPercent: z.number().int(),
    })
    .nullable()
    .meta({ description: 'null quando todos os marcos de sequência foram conquistados' }),
  track: z.array(
    z.object({
      weekNumber: z.number().int(),
      weekStart: localDate,
      state: z.enum(['COMPLETED', 'CURRENT', 'FUTURE']),
    }),
  ),
  recentBadges: z.array(badgeSummary),
  streakAtRisk: z.boolean(),
});

const week = z.object({
  weekStart: localDate,
  weekEnd: localDate,
  trainedDays: z.number().int(),
  goalDays: z.number().int(),
  completed: z.boolean(),
  completedAt: timestamp.nullable(),
  closed: z.boolean(),
});

export const weekResponse = week;

export const weekDetailResponse = week.extend({
  days: z.array(
    z.object({
      localDate,
      valid: z.boolean(),
      reason: z
        .enum([
          'NO_PRESCRIBED_SETS',
          'LESS_THAN_50_PERCENT_SETS',
          'SHORTER_THAN_15_MINUTES',
          'LATE_SYNC_WINDOW_EXPIRED',
        ])
        .nullable(),
    }),
  ),
});

export const badgeResponse = z.object({
  key: z.string(),
  name: z.string(),
  description: z.string(),
  category: z.enum(['CONSISTENCY', 'VOLUME', 'STRENGTH']),
  icon: z.string(),
  state: z.enum(['LOCKED', 'IN_PROGRESS', 'UNLOCKED']),
  progress: z.object({
    current: z.number(),
    target: z.number(),
    unit: z.enum(['SESSIONS', 'WEEKS', 'KG']),
    percent: z.number().int(),
  }),
  unlockedAt: timestamp.nullable(),
  origin: z
    .discriminatedUnion('type', [
      z.object({ type: z.literal('SESSION'), sessionId: z.uuid() }),
      z.object({ type: z.literal('WEEK'), weekStart: localDate }),
    ])
    .nullable(),
});

export const badgesResponse = z.array(badgeResponse);

export const studentGamificationResponse = z.object({
  currentStreak: z.number().int(),
  bestStreak: z.number().int(),
  completedWeeks: z.number().int(),
  trainedDaysThisWeek: z.number().int(),
  goalDays: z.number().int(),
  latestBadges: z.array(badgeSummary),
});

export const portfolioItemResponse = z.object({
  student: z.object({ id: z.uuid(), name: z.string() }),
  currentStreak: z.number().int(),
  bestStreak: z.number().int(),
  latestBadge: badgeSummary.nullable(),
  streakAtRisk: z.boolean(),
});
