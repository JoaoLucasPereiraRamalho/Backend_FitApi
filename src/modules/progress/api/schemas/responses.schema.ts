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
  metric: z.enum(['VOLUME', 'LOAD']),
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
  cards: z.object({
    oneRm: z.array(z.never()),
    completedSessionsThisMonth: z.number().int(),
  }),
  availableExercises: z.array(z.object({ id: z.uuid(), name: z.string() })),
});
