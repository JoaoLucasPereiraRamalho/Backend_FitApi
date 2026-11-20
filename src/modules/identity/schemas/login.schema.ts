import { z } from 'zod';

/**
 * POST /auth/login. Sem validar formato de e-mail nem política de senha: qualquer combinação
 * errada recebe o mesmo 401, e a política vale só para senhas novas.
 */
export const loginSchema = z.object({
  email: z.string().min(1).max(254),
  password: z.string().min(1).max(1024),
});

export type LoginInput = z.infer<typeof loginSchema>;
