/**
 * Forma única do e-mail para guardar e comparar: sem espaços nas pontas e em minúsculas.
 * Não remove pontos nem sufixos `+tag`; isso muda o endereço em vários provedores.
 */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}
