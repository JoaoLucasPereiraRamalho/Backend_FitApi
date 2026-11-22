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
    .meta({ description: 'null até a gamificação avaliar a sessão' }),
  notCountedReason: z.string().nullable(),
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
