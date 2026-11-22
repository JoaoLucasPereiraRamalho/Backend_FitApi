import { z } from 'zod';
import { anamnesisContentSchema } from './anamnesis.schema.js';

// Formato das respostas de students, para o OpenAPI. A forma real sai dos mappers.

const timestamp = z.iso.datetime();

export const userSummaryResponse = z.object({
  id: z.uuid(),
  name: z.string(),
  role: z.enum(['TRAINER', 'STUDENT']),
});

export const anamnesisResponse = anamnesisContentSchema.extend({
  version: z.number().int().meta({ description: 'Cada salvamento cria uma versão nova' }),
  updatedAt: timestamp,
  updatedBy: userSummaryResponse,
  painAlerts: z.array(z.string()).meta({ description: 'Dores atuais, para o destaque' }),
});

export const accessLogItemResponse = z.object({
  id: z.uuid(),
  reader: userSummaryResponse,
  resource: z.enum(['ANAMNESIS', 'BODY_MEASUREMENTS', 'STUDENT_ATTACHMENT']),
  readAt: timestamp,
});

export const bodyMeasurementResponse = z.object({
  id: z.uuid(),
  measuredAt: timestamp,
  weightKg: z.number(),
  bodyFatPercent: z.number().nullable(),
  waistCm: z.number().nullable(),
  armCm: z.number().nullable(),
  thighCm: z.number().nullable(),
});

export const trainerNoteResponse = z.object({
  id: z.uuid(),
  content: z.string(),
  createdAt: timestamp,
  updatedAt: timestamp,
});

export const studentOverviewResponse = z.object({
  id: z.uuid(),
  name: z.string(),
  age: z.number().int().nullable(),
  heightCm: z.number().int().nullable(),
  goal: z.string().nullable(),
  level: z.enum(['BEGINNER', 'INTERMEDIATE', 'ADVANCED']).nullable(),
  status: z.enum(['ACTIVE', 'ALERT', 'INACTIVE']).meta({ description: 'Calculado no servidor' }),
  statusReason: z
    .enum(['HIGH_RPE', 'NO_WORKOUT_4_6_DAYS', 'NO_WORKOUT_7_DAYS', 'LINK_ENDED'])
    .nullable(),
  lastWorkoutAt: timestamp.nullable(),
  lastAccessAt: timestamp.nullable(),
  link: z.object({ since: z.iso.date() }),
  latestMeasurement: z.object({ weightKg: z.number(), measuredAt: timestamp }).nullable(),
  anamnesisSummary: z.object({
    hasAnamnesis: z.boolean(),
    painAlerts: z.array(z.string()),
    updatedAt: timestamp.nullable(),
  }),
  activeMesocycle: z.null().meta({ description: 'Sprint 4 (prescrição)' }),
  lastSession: z.null().meta({ description: 'Sprint 5 (execução)' }),
});

export const studentListItemResponse = z.object({
  id: z.uuid(),
  name: z.string(),
  avatarUrl: z.url().nullable(),
  goal: z.string().nullable(),
  status: z.enum(['ACTIVE', 'ALERT', 'INACTIVE']).meta({ description: 'Calculado no servidor' }),
  statusReason: z
    .enum(['HIGH_RPE', 'NO_WORKOUT_4_6_DAYS', 'NO_WORKOUT_7_DAYS', 'LINK_ENDED'])
    .nullable(),
  lastWorkoutAt: timestamp.nullable(),
  lastAccessAt: timestamp.nullable(),
  linkedSince: timestamp,
  linkStatus: z.enum(['ACTIVE', 'ENDED']).meta({ description: 'ENDED só no filtro de inativos' }),
  linkEndedAt: timestamp.nullable(),
});
