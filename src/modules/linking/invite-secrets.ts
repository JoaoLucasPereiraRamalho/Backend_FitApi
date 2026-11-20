import { createHash, randomBytes, randomInt } from 'node:crypto';

/** Token do link: 256 bits aleatórios; o banco guarda só o SHA-256. */
export function generateInviteToken(): { token: string; tokenHash: string } {
  const token = randomBytes(32).toString('base64url');
  return { token, tokenHash: hashInviteToken(token) };
}

export function hashInviteToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

// Sem I, L, O e U: o aluno digita o código e não confunde com 1 e 0.
const CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const CODE_LENGTH = 6;

/** Iniciais do treinador e 6 caracteres aleatórios (cerca de 10⁹ combinações), ex.: JS-7K2QX9. */
export function generateInviteCode(trainerName: string): string {
  const initials =
    trainerName
      .normalize('NFD')
      .replace(/[^A-Za-z\s]/g, '')
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map((word) => word[0]?.toUpperCase() ?? '')
      .filter((letter, index, all) => index === 0 || index === all.length - 1)
      .join('') || 'FT';
  let suffix = '';
  for (let i = 0; i < CODE_LENGTH; i++) suffix += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return `${initials}-${suffix}`;
}

/** Código como o aluno digitou: sem espaços, maiúsculo e com o hífen opcional. */
export function normalizeInviteCode(code: string): string {
  const compact = code.replace(/[\s-]/g, '').toUpperCase();
  return compact.length > CODE_LENGTH
    ? `${compact.slice(0, -CODE_LENGTH)}-${compact.slice(-CODE_LENGTH)}`
    : compact;
}
