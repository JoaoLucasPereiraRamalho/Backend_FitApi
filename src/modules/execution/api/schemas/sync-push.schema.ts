import { z } from 'zod';

// Formato de docs/API.md, seção 6. O payload de cada tipo é validado no caso de uso dele: um
// payload inválido recusa só aquela mutação (REJECTED), sem derrubar o lote.
export const MUTATION_TYPES = [
  'SESSION_START',
  'SET_UPSERT',
  'SET_DELETE',
  'EXERCISE_NOTE',
  'EXERCISE_SUBSTITUTE',
  'EXERCISE_SKIP',
  'SESSION_FINISH',
  'SESSION_DELETE',
  'BODY_MEASUREMENT_ADD',
  'MESSAGE_SEND',
] as const;

export const syncPushSchema = z.object({
  deviceId: z.uuid(),
  mutations: z
    .array(
      z.object({
        clientMutationId: z.uuid(),
        type: z.enum(MUTATION_TYPES),
        occurredAt: z.iso.datetime(),
        payload: z.record(z.string(), z.unknown()),
      }),
    )
    .min(1)
    .max(100),
});

export type SyncPushBody = z.infer<typeof syncPushSchema>;

/** GET /sync/pull?cursor= (sem cursor: estado inicial) */
export const syncPullQuerySchema = z.object({ cursor: z.string().min(1).optional() });
export type SyncPullQuery = z.infer<typeof syncPullQuerySchema>;
