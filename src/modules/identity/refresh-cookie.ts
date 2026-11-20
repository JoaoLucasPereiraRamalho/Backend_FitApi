/** Refresh da web: cookie só para as rotas de auth, invisível ao JavaScript da página. */
export const REFRESH_COOKIE = 'ft_refresh';
const COOKIE_PATH = '/v1/auth';

// Painel e API ficam em sites diferentes (Cloudflare Pages e Render): só SameSite=None com
// Secure deixa o navegador mandar o cookie; a proteção contra CSRF fica no cabeçalho exigido.
const ATTRIBUTES = `Path=${COOKIE_PATH}; HttpOnly; Secure; SameSite=None`;

export function refreshCookie(token: string, maxAgeSeconds: number): string {
  return `${REFRESH_COOKIE}=${token}; ${ATTRIBUTES}; Max-Age=${maxAgeSeconds}`;
}

export function clearedRefreshCookie(): string {
  return `${REFRESH_COOKIE}=; ${ATTRIBUTES}; Max-Age=0`;
}

export function readRefreshCookie(header: string | undefined): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const [name, ...value] = part.trim().split('=');
    if (name === REFRESH_COOKIE) return value.join('=') || null;
  }
  return null;
}
