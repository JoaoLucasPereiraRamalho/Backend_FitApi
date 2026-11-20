import { z } from 'zod';
import { isValidTimezone } from '../../../shared-kernel/time/index.js';
import { checkPassword } from '../password-policy.js';

// Número, categoria (G graduado, P provisionado) e UF do conselho: 123456-G/SP.
const CREF = /^\d{1,6}-[GP]\/[A-Z]{2}$/;

const password = z.string().superRefine((value, ctx) => {
  for (const violation of checkPassword(value)) {
    ctx.addIssue({ code: 'custom', message: violation.message, params: { rule: violation.rule } });
  }
});

/** POST /auth/register/trainer (docs/API.md, seção 3). */
export const registerTrainerSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.email().max(254),
  password,
  timezone: z.string().refine(isValidTimezone, 'Fuso horário IANA inválido.'),
  loadUnit: z.enum(['KG', 'LBS']).default('KG'),
  cref: z.string().trim().toUpperCase().regex(CREF, 'CREF no formato 123456-G/SP.'),
  specialties: z.array(z.string().trim().min(1).max(60)).max(10).default([]),
  acceptedTerms: z.literal(true, 'É preciso aceitar os termos de uso e a política de privacidade.'),
});

export type RegisterTrainerInput = z.infer<typeof registerTrainerSchema>;
