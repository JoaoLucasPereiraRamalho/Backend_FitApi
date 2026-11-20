export const PASSWORD_MIN_LENGTH = 8;
/** Alto o bastante para frases-senha, baixo o bastante para não custar caro no hash. */
export const PASSWORD_MAX_LENGTH = 128;

export type PasswordRule = 'min_length' | 'max_length' | 'letter' | 'number';

const MESSAGES: Record<PasswordRule, string> = {
  min_length: `A senha precisa ter no mínimo ${PASSWORD_MIN_LENGTH} caracteres.`,
  max_length: `A senha pode ter no máximo ${PASSWORD_MAX_LENGTH} caracteres.`,
  letter: 'A senha precisa ter ao menos uma letra.',
  number: 'A senha precisa ter ao menos um número.',
};

export interface PasswordViolation {
  rule: PasswordRule;
  message: string;
}

/** Política da API (docs/API.md, seção 3): no mínimo 8 caracteres, com letra e número. */
export function checkPassword(password: string): PasswordViolation[] {
  const length = [...password].length;
  const rules: PasswordRule[] = [];
  if (length < PASSWORD_MIN_LENGTH) rules.push('min_length');
  if (length > PASSWORD_MAX_LENGTH) rules.push('max_length');
  if (!/\p{L}/u.test(password)) rules.push('letter');
  if (!/\p{N}/u.test(password)) rules.push('number');
  return rules.map((rule) => ({ rule, message: MESSAGES[rule] }));
}
