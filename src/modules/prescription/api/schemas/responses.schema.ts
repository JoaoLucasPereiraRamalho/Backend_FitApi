import { z } from 'zod';

// Formato das respostas da prescrição, para o OpenAPI. A forma real sai de mesocycle-view.ts.

const timestamp = z.iso.datetime();
const catalogItem = z.object({ key: z.string(), label: z.string() });

const itemResponse = z.object({
  prescribedItemId: z.uuid(),
  order: z.number().int(),
  exerciseId: z.uuid(),
  exercise: z
    .object({
      id: z.uuid(),
      name: z.string(),
      thumbnailUrl: z.url().nullable(),
      muscleGroup: catalogItem,
      equipment: catalogItem,
    })
    .nullable(),
  sets: z.number().int(),
  repsMin: z.number().int(),
  repsMax: z.number().int(),
  restSeconds: z.number().int(),
  cadence: z.string().nullable(),
  note: z.string().nullable(),
  group: z.object({ key: z.string(), type: z.enum(['BISET', 'SUPERSET', 'CIRCUIT']) }).nullable(),
});

const summaryFields = {
  id: z.uuid(),
  status: z.enum(['DRAFT', 'ACTIVE', 'ARCHIVED']),
  version: z.number().int().meta({ description: 'Envie de volta no PUT (controle otimista)' }),
  ownerId: z.uuid(),
  studentId: z.uuid(),
  clonedFromId: z.uuid().nullable(),
  name: z.string(),
  focus: z.string().nullable(),
  startsOn: z.iso.date().nullable(),
  endsOn: z.iso.date().nullable(),
  createdAt: timestamp,
  updatedAt: timestamp,
  activatedAt: timestamp.nullable(),
  archivedAt: timestamp.nullable(),
};

export const mesocycleResponse = z.object({
  ...summaryFields,
  sessions: z.array(
    z.object({
      prescribedSessionId: z.uuid(),
      name: z.string(),
      subtitle: z.string().nullable(),
      order: z.number().int(),
      estimatedMinutes: z.number().int(),
      items: z.array(itemResponse),
    }),
  ),
});

export const mesocycleSummaryResponse = z.object({
  ...summaryFields,
  sessionCount: z.number().int(),
  itemCount: z.number().int(),
});

export const cloneResponse = mesocycleResponse.extend({
  removedItems: z.array(
    z.object({
      sessionName: z.string(),
      exerciseId: z.uuid(),
      exerciseName: z.string().nullable(),
    }),
  ),
});

export const versionResponse = z.object({
  id: z.uuid(),
  versionNumber: z.number().int(),
  name: z.string(),
  status: z.enum(['DRAFT', 'ACTIVE', 'ARCHIVED']),
  clonedFromId: z.uuid().nullable(),
  createdAt: timestamp,
  activatedAt: timestamp.nullable(),
  archivedAt: timestamp.nullable(),
  isCurrent: z.boolean(),
});

export const templateSummaryResponse = z.object({
  id: z.uuid(),
  name: z.string(),
  description: z.string().nullable(),
  focus: z.string().nullable(),
  weeks: z.number().int().nullable().meta({ description: 'Duração da ficha de origem' }),
  sessionCount: z.number().int(),
  itemCount: z.number().int(),
  createdAt: timestamp,
  updatedAt: timestamp,
});

export const templateResponse = templateSummaryResponse.extend({
  sessions: z.array(
    z.object({
      name: z.string(),
      subtitle: z.string().nullable(),
      order: z.number().int(),
      estimatedMinutes: z.number().int(),
      items: z.array(itemResponse.omit({ prescribedItemId: true })),
    }),
  ),
});

export const workoutSummaryResponse = z.object({
  prescribedSessionId: z.uuid(),
  name: z.string(),
  subtitle: z.string().nullable(),
  order: z.number().int(),
  estimatedMinutes: z.number().int(),
  exerciseCount: z.number().int(),
});

export const workoutResponse = workoutSummaryResponse.extend({
  mesocycleId: z.uuid(),
  mesocycleName: z.string(),
  items: z.array(itemResponse),
});
