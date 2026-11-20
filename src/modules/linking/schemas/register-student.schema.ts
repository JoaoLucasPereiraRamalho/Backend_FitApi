import { z } from 'zod';
import { isValidTimezone } from '../../../shared-kernel/time/index.js';

const LOCAL_DATE = /^\d{4}-\d{2}-\d{2}$/;

const isRealDate = (value: string) => {
  const [year, month, day] = value.split('-').map(Number);
  const parsed = new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, day ?? 1));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() + 1 === month &&
    parsed.getUTCDate() === day
  );
};

/** POST /auth/register/student (docs/API.md, seção 3). */
export const registerStudentSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.email().max(254),
  // A política de senha é conferida em identity (StudentAccounts.prepare), com 422 no campo password.
  password: z.string().min(1).max(1024),
  birthDate: z
    .string()
    .regex(LOCAL_DATE, 'Data no formato AAAA-MM-DD.')
    .refine(isRealDate, 'Data inexistente.')
    .refine((value) => value >= '1900-01-01', 'Data de nascimento inválida.')
    .optional(),
  timezone: z.string().refine(isValidTimezone, 'Fuso horário IANA inválido.'),
  loadUnit: z.enum(['KG', 'LBS']).default('KG'),
  acceptedTerms: z.literal(true, 'É preciso aceitar os termos de uso e a política de privacidade.'),
  /** Token do link do convite; sem ele, o aluno é autônomo (sem treinador). */
  inviteToken: z.string().min(1).max(128).optional(),
});

export type RegisterStudentInput = z.infer<typeof registerStudentSchema>;
