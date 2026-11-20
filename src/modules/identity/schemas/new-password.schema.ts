import { z } from 'zod';
import { checkPassword } from '../password-policy.js';

/** Senha nova (cadastro, redefinição): cada regra da política vira um erro com `rule` própria. */
export const newPasswordSchema = z.string().superRefine((value, ctx) => {
  for (const violation of checkPassword(value)) {
    ctx.addIssue({ code: 'custom', message: violation.message, params: { rule: violation.rule } });
  }
});
