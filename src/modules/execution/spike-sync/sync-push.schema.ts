import { z } from 'zod';

// Formato de docs/API.md, seção 6. O spike só aplica os tipos do cenário de 20 séries; os demais
// são recusados por mutação (REJECTED), sem derrubar o lote.
export const SPIKE_SUPPORTED_TYPES = ['SESSION_START', 'SET_UPSERT', 'SESSION_FINISH'] as const;

export const syncPushSchema = z.object({
  deviceId: z.uuid(),
  mutations: z
    .array(
      z.object({
        clientMutationId: z.uuid(),
        type: z.string().min(1),
        occurredAt: z.iso.datetime(),
        payload: z.record(z.string(), z.unknown()),
      }),
    )
    .min(1)
    .max(100),
});

export type SyncPushInput = z.infer<typeof syncPushSchema>;
export type SyncMutationInput = SyncPushInput['mutations'][number];

export const sessionStartPayload = z.object({
  sessionId: z.uuid(),
  prescribedSessionId: z.uuid(),
});

export const setUpsertPayload = z.object({
  sessionId: z.uuid(),
  setId: z.uuid(),
  prescribedItemId: z.uuid(),
  exerciseId: z.uuid(),
  setNumber: z.int().min(1),
  loadKg: z.number().min(0).max(1000),
  reps: z.int().min(1).max(100),
  actualRestSeconds: z.int().min(0).nullable().optional(),
  isExtra: z.boolean().default(false),
  completedAt: z.iso.datetime(),
});

export const sessionFinishPayload = z.object({
  sessionId: z.uuid(),
  rpe: z.int().min(1).max(10),
});

export const studentHeaderSchema = z.uuid();
