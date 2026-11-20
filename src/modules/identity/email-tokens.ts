import { createHash, randomBytes } from 'node:crypto';

/** 256 bits aleatórios: forte o bastante para guardar só um SHA-256, sem sal nem custo. */
export function generateEmailToken(): { token: string; tokenHash: string } {
  const token = randomBytes(32).toString('base64url');
  return { token, tokenHash: hashEmailToken(token) };
}

export function hashEmailToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
