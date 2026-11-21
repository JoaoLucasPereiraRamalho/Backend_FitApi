import { z } from 'zod';

// Formato das respostas de linking, para o OpenAPI. A forma real sai dos mappers e services;
// os testes HTTP conferem as duas.

const timestamp = z.iso.datetime();
const inviteStatus = z.enum(['PENDING', 'USED', 'EXPIRED', 'REVOKED']);

export const trainerCardResponse = z.object({
  id: z.uuid(),
  name: z.string(),
  cref: z.string(),
  specialties: z.array(z.string()),
});

export const linkResponse = z.object({
  id: z.uuid(),
  status: z.literal('ACTIVE'),
  startedAt: timestamp,
  trainer: trainerCardResponse,
});

export const studentRegistrationResponse = z.object({
  userId: z.uuid(),
  name: z.string(),
  email: z.email(),
  role: z.literal('STUDENT'),
  emailVerified: z.boolean(),
  emailVerificationSent: z.boolean(),
  link: linkResponse.nullable().meta({ description: 'null para aluno autônomo' }),
});

export const inviteResponse = z.object({
  id: z.uuid(),
  code: z.string().meta({ description: 'Código curto digitado no app, ex.: JS-7K2QX9' }),
  status: inviteStatus,
  invitedEmail: z.email().nullable(),
  expiresAt: timestamp,
  createdAt: timestamp,
});

export const createdInviteResponse = inviteResponse.extend({
  url: z.url().meta({ description: 'Link de uso único; só aparece na criação' }),
  qrPayload: z.string().meta({ description: 'Conteúdo do QR Code, desenhado pelo cliente' }),
});

export const resolvedInviteResponse = z.object({
  inviteId: z.uuid(),
  trainer: trainerCardResponse.omit({ id: true }),
});
