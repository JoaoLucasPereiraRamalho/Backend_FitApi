import { z } from 'zod';
import { newPasswordSchema } from './new-password.schema.js';

const linkToken = z.string().min(1).max(256);

/** POST /auth/verify-email */
export const verifyEmailSchema = z.object({ token: linkToken });

/** POST /auth/resend-verification e POST /auth/forgot-password */
export const emailOnlySchema = z.object({ email: z.email().max(254) });

/** POST /auth/reset-password */
export const resetPasswordSchema = z.object({ token: linkToken, password: newPasswordSchema });

export type VerifyEmailInput = z.infer<typeof verifyEmailSchema>;
export type EmailOnlyInput = z.infer<typeof emailOnlySchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
