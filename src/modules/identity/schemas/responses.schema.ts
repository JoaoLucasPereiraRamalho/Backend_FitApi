import { z } from 'zod';

// Formato das respostas de identity, para o OpenAPI. A forma real sai dos mappers e services;
// os testes HTTP conferem as duas.

const timestamp = z.iso.datetime();
const role = z.enum(['TRAINER', 'STUDENT']);
const loadUnit = z.enum(['KG', 'LBS']);

export const trainerRegistrationResponse = z.object({
  userId: z.uuid(),
  name: z.string(),
  email: z.email(),
  role: z.literal('TRAINER'),
  emailVerified: z.boolean(),
  emailVerificationSent: z.boolean(),
  trainerProfile: z.object({ cref: z.string(), specialties: z.array(z.string()) }),
});

export const tokensResponse = z.object({
  accessToken: z.string().meta({ description: 'JWT EdDSA; vai em Authorization: Bearer' }),
  expiresIn: z.number().int().meta({ description: 'Validade do access token em segundos' }),
  refreshToken: z
    .string()
    .optional()
    .meta({ description: 'Só no mobile; na web vai no cookie ft_refresh (HttpOnly)' }),
});

export const loginResponse = tokensResponse.extend({
  user: z.object({
    id: z.uuid(),
    name: z.string(),
    email: z.email(),
    role,
    timezone: z.string(),
    loadUnit,
    emailVerified: z.boolean(),
  }),
});

export const activeSessionResponse = z.object({
  id: z.uuid(),
  client: z.enum(['WEB', 'MOBILE']),
  userAgent: z.string().nullable(),
  createdAt: timestamp,
  lastUsedAt: timestamp,
  current: z.boolean().meta({ description: 'Sessão do token que fez a consulta' }),
});
