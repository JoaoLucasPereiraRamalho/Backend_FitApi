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
