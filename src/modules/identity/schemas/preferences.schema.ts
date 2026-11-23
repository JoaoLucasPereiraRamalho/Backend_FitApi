import { z } from 'zod';

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Horário no formato HH:MM.');
const weekday = z.enum(['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN']);

/** PATCH /me/preferences: só o que vier muda. */
export const updatePreferencesSchema = z
  .object({
    categories: z
      .object({
        newWorkout: z.boolean(),
        messages: z.boolean(),
        workoutReminder: z.boolean(),
        streakAtRisk: z.boolean(),
        achievements: z.boolean(),
      })
      .partial()
      .optional(),
    workoutReminder: z
      .object({
        time: time.nullable(),
        weekdays: z
          .array(weekday)
          .max(7)
          .refine((days) => new Set(days).size === days.length, 'Dia repetido.'),
      })
      .partial()
      .optional(),
    quietHours: z
      .object({ start: time, end: time })
      .refine((value) => value.start !== value.end, {
        message: 'Início e fim precisam ser diferentes.',
        path: ['end'],
      })
      .nullable()
      .optional(),
    messagePreview: z.boolean().optional(),
  })
  .strict();

export type UpdatePreferencesInput = z.infer<typeof updatePreferencesSchema>;

export const preferencesResponse = z.object({
  categories: z.object({
    newWorkout: z.boolean(),
    messages: z.boolean(),
    workoutReminder: z.boolean(),
    streakAtRisk: z.boolean(),
    achievements: z.boolean(),
  }),
  workoutReminder: z.object({
    time: time.nullable().meta({ description: 'null = lembrete desligado' }),
    weekdays: z.array(weekday),
  }),
  quietHours: z.object({ start: time, end: time }).nullable().meta({
    description: 'Sem push nesse intervalo (fuso do usuário); null = sem horário silencioso',
  }),
  messagePreview: z
    .boolean()
    .meta({ description: 'false = a push de mensagem não mostra o texto' }),
});
