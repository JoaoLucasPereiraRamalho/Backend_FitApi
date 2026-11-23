import { z } from 'zod';
import { isValidTimezone } from '../../../shared-kernel/time/index.js';

/** PATCH /me: nome, fuso e unidade de carga, todos opcionais (docs/API.md, seção 3). */
export const updateProfileSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  timezone: z.string().refine(isValidTimezone, 'Fuso horário IANA inválido.').optional(),
  loadUnit: z.enum(['KG', 'LBS']).optional(),
});

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;

const trainerCard = z.object({
  id: z.uuid(),
  name: z.string(),
  cref: z.string(),
  specialties: z.array(z.string()),
});

export const profileResponse = z.object({
  id: z.uuid(),
  name: z.string(),
  email: z.email(),
  role: z.enum(['TRAINER', 'STUDENT']),
  timezone: z.string(),
  loadUnit: z.enum(['KG', 'LBS']),
  studentProfile: z
    .object({
      birthDate: z.iso.date().nullable(),
      heightCm: z.number().int().nullable(),
      goal: z.string().nullable(),
      level: z.enum(['BEGINNER', 'INTERMEDIATE', 'ADVANCED']).nullable(),
    })
    .nullable()
    .meta({ description: 'null para treinador' }),
  trainerProfile: z
    .object({
      cref: z.string(),
      specialties: z.array(z.string()),
      plan: z.string().meta({ description: 'Informativo, sem limite de alunos (RN01)' }),
    })
    .nullable()
    .meta({ description: 'null para aluno' }),
  link: z
    .object({ status: z.literal('ACTIVE'), trainer: trainerCard })
    .nullable()
    .meta({ description: 'Vínculo ativo do aluno; null para treinador e aluno autônomo' }),
  unreadNotifications: z.number().int(),
});
