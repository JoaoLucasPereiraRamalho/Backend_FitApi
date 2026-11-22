import { z } from 'zod';

// Formato das respostas de progress, para o OpenAPI. A forma real sai dos casos de uso.

export const timelineItemResponse = z.object({
  sessionId: z.uuid(),
  student: z.object({ id: z.uuid(), name: z.string() }),
  workoutName: z.string(),
  finishedAt: z.iso.datetime(),
  localDate: z.iso.date().meta({ description: 'Dia local do aluno em que a sessão começou' }),
  durationSeconds: z.number().int().nullable(),
  volumeKg: z.number().nullable(),
  rpe: z.number().int().nullable(),
  highRpe: z.boolean().meta({ description: 'RPE 9 ou 10' }),
  hasSubstitutions: z.boolean(),
  hasNotes: z.boolean(),
});

export const progressResponse = z.object({
  metric: z.enum(['VOLUME', 'LOAD', 'ONE_RM']),
  unit: z.literal('KG'),
  period: z.enum(['4W', '3M', '6M', 'ALL']),
  points: z.array(
    z.object({
      weekStart: z.iso.date(),
      label: z.string(),
      value: z.number().nullable().meta({ description: 'null: semana sem dado (carga)' }),
    }),
  ),
  variationPercent: z.number().nullable(),
  variationComparedTo: z.literal('PREVIOUS_PERIOD'),
  estimatedOneRepMax: z
    .object({
      valueKg: z
        .number()
        .nullable()
        .meta({ description: 'Estimativa (Epley); null sem base mínima' }),
      reason: z.enum(['INSUFFICIENT_DATA']).nullable(),
      basedOn: z
        .object({ localDate: z.iso.date(), loadKg: z.number(), reps: z.number().int() })
        .nullable(),
      validExecutions: z.number().int(),
      requiredExecutions: z.number().int(),
      missingExecutions: z.number().int(),
    })
    .nullable()
    .meta({ description: 'Só com exerciseId (LOAD ou ONE_RM)' }),
  cards: z.object({
    oneRm: z.array(
      z.object({
        exerciseId: z.uuid(),
        exerciseName: z.string(),
        valueKg: z.number().nullable(),
        reason: z.enum(['INSUFFICIENT_DATA']).nullable(),
        missingExecutions: z.number().int(),
      }),
    ),
    completedSessionsThisMonth: z.number().int(),
  }),
  availableExercises: z.array(z.object({ id: z.uuid(), name: z.string() })),
});

const studentRef = z.object({ id: z.uuid(), name: z.string() });

export const dashboardResponse = z.object({
  cards: z.object({
    activeStudents: z.object({ value: z.number().int(), variationThisMonth: z.number().int() }),
    workoutsToday: z.object({ completed: z.number().int(), expected: z.number().int() }),
    expiringMesocycles: z.object({ count: z.number().int(), withinDays: z.number().int() }),
    averageWeeklyFrequency: z.object({ value: z.number(), unit: z.literal('DAYS') }),
    unreadMessages: z.null().meta({ description: 'Preenchido quando o chat existir' }),
  }),
  alerts: z.array(
    z.discriminatedUnion('type', [
      z.object({
        type: z.literal('HIGH_RPE'),
        student: studentRef,
        sessionId: z.uuid(),
        occurredAt: z.iso.datetime(),
        rpe: z.number().int(),
      }),
      z.object({
        type: z.literal('INACTIVE_4_DAYS'),
        student: studentRef,
        daysSinceLastWorkout: z.number().int(),
      }),
      z.object({ type: z.literal('NO_MESOCYCLE_NEXT_WEEK'), student: studentRef }),
    ]),
  ),
  agenda: z.array(
    z.object({
      type: z.literal('MESOCYCLE_EXPIRING'),
      date: z.iso.date(),
      student: studentRef,
      mesocycleId: z.uuid(),
      mesocycleName: z.string(),
    }),
  ),
  recentActivities: z.array(
    z.object({
      sessionId: z.uuid(),
      student: studentRef,
      workoutName: z.string(),
      finishedAt: z.iso.datetime(),
    }),
  ),
});
