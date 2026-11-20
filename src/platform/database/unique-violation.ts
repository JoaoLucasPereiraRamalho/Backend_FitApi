import { Prisma } from '../../generated/prisma/client.js';

/**
 * Violação de índice único (P2002) que envolve a coluna ou o índice informado. O Prisma põe o
 * detalhe em `meta.target` ou, com adaptador de driver, dentro de `meta.driverAdapterError`;
 * por isso a busca olha o `meta` inteiro.
 */
export function isUniqueViolation(error: unknown, ...hints: string[]): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') {
    return false;
  }
  const meta = JSON.stringify(error.meta ?? {});
  return hints.some((hint) => meta.includes(hint));
}
