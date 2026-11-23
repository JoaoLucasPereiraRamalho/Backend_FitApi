import { z } from 'zod';

// Formato das respostas da execução, para o OpenAPI. A forma real sai dos casos de uso.

const sessionSummary = z.object({
  sessionId: z.uuid(),
  durationSeconds: z.number().int(),
  volumeKg: z.number(),
  completedSets: z.number().int(),
  prescribedSets: z.number().int(),
  personalRecords: z.array(
    z.object({ exerciseId: z.uuid(), type: z.literal('LOAD'), valueKg: z.number() }),
  ),
  countedForGamification: z
    .boolean()
    .nullable()
    .meta({ description: 'null quando a gamificação não avaliou (o worker recalcula depois)' }),
  notCountedReason: z
    .enum([
      'NO_PRESCRIBED_SETS',
      'LESS_THAN_50_PERCENT_SETS',
      'SHORTER_THAN_15_MINUTES',
      'LATE_SYNC_WINDOW_EXPIRED',
    ])
    .nullable(),
  lateAccepted: z.boolean().nullable().meta({
    description:
      'Sessão recebida depois da semana dela: true se ainda contou (até lateSyncWindowDays), false se ficou fora; null se chegou a tempo',
  }),
  unlockedBadges: z.array(
    z.object({ key: z.string(), name: z.string(), icon: z.string(), unlockedAt: z.iso.datetime() }),
  ),
  pendingConfirmations: z.array(z.unknown()),
});

export const syncPushResponse = z.object({
  results: z.array(
    z.object({
      clientMutationId: z.uuid(),
      status: z.enum(['APPLIED', 'DUPLICATE', 'REJECTED', 'DEFERRED']),
      sessionSummary: sessionSummary.optional(),
      error: z
        .object({ code: z.string(), message: z.string(), details: z.array(z.unknown()) })
        .optional(),
    }),
  ),
});

const timestamp = z.iso.datetime();
const group = z.object({ key: z.string(), type: z.enum(['BISET', 'SUPERSET', 'CIRCUIT']) });

export const todayWorkoutResponse = z.object({
  greetingName: z.string(),
  workout: z
    .object({
      prescribedSessionId: z.uuid(),
      mesocycleId: z.uuid(),
      name: z.string(),
      subtitle: z.string().nullable(),
      order: z.number().int(),
      estimatedMinutes: z.number().int(),
      exerciseCount: z.number().int(),
      items: z.array(
        z.object({
          prescribedItemId: z.uuid(),
          order: z.number().int(),
          exercise: z
            .object({ id: z.uuid(), name: z.string(), thumbnailUrl: z.url().nullable() })
            .nullable(),
          sets: z.number().int(),
          repsMin: z.number().int(),
          repsMax: z.number().int(),
          restSeconds: z.number().int(),
          cadence: z.string().nullable(),
          note: z.string().nullable(),
          group: group.nullable(),
          previousSets: z.array(
            z.object({ setNumber: z.number().int(), loadKg: z.number(), reps: z.number().int() }),
          ),
          canSubstitute: z.boolean(),
        }),
      ),
    })
    .nullable()
    .meta({ description: 'null sem ficha ativa' }),
  weekFrequency: z.array(
    z.object({
      localDate: z.iso.date(),
      weekday: z.enum(['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN']),
      trained: z.boolean(),
      isToday: z.boolean(),
    }),
  ),
  lastTrainerMessage: z.null().meta({ description: 'Preenchido a partir da Sprint 6' }),
  gamification: z.object({
    currentStreak: z.number().int(),
    trainedDaysThisWeek: z.number().int(),
    goalDays: z.number().int(),
  }),
  activeSession: z
    .object({ sessionId: z.uuid(), prescribedSessionId: z.uuid(), startedAt: timestamp })
    .nullable(),
});

export const sessionSummaryResponse = z.object({
  id: z.uuid(),
  prescribedSessionId: z.uuid(),
  workoutName: z.string(),
  status: z.enum(['IN_PROGRESS', 'FINISHED']),
  closedBy: z.enum(['STUDENT', 'SYSTEM']).nullable(),
  startedAt: timestamp,
  finishedAt: timestamp.nullable(),
  localDate: z.iso.date(),
  durationSeconds: z.number().int().nullable(),
  rpe: z.number().int().nullable(),
  volumeKg: z.number().nullable(),
  completedSets: z.number().int().nullable(),
  prescribedSets: z.number().int().nullable(),
  countedForGamification: z.boolean().nullable(),
});

const exerciseRef = z.object({ id: z.uuid(), name: z.string() });

export const sessionDetailResponse = sessionSummaryResponse.extend({
  editableUntil: timestamp.nullable(),
  exercises: z.array(
    z.object({
      prescribedItemId: z.uuid(),
      exercise: exerciseRef.nullable(),
      status: z.enum(['DONE', 'PARTIAL', 'SKIPPED', 'SUBSTITUTED', 'PENDING']),
      substitutedFrom: exerciseRef.nullable(),
      note: z.string().nullable(),
      sets: z.array(
        z.object({
          setId: z.uuid(),
          setNumber: z.number().int(),
          loadKg: z.number(),
          reps: z.number().int(),
          actualRestSeconds: z.number().int().nullable(),
          isExtra: z.boolean(),
          completedAt: timestamp,
        }),
      ),
    }),
  ),
});

export const syncPullResponse = z.object({
  activeMesocycle: z.object({ id: z.uuid(), version: z.number().int() }).nullable(),
  mesocycleChanged: z.boolean(),
  link: z.object({ status: z.enum(['ACTIVE', 'NONE']), trainerId: z.uuid().nullable() }),
  gamification: z.object({
    currentStreak: z.number().int(),
    bestStreak: z.number().int(),
    completedWeeks: z.number().int(),
  }),
  newMessages: z.null().meta({ description: 'Preenchido a partir das mensagens' }),
  unreadNotifications: z.number().int(),
  sessionChanges: z.array(
    z.object({
      sessionId: z.uuid(),
      status: z.enum(['IN_PROGRESS', 'FINISHED']),
      closedBy: z.enum(['STUDENT', 'SYSTEM']).nullable(),
      finishedAt: z.iso.datetime().nullable(),
      deleted: z.boolean(),
      updatedAt: z.iso.datetime(),
    }),
  ),
  hasMore: z.boolean(),
  nextPullCursor: z.string(),
});
