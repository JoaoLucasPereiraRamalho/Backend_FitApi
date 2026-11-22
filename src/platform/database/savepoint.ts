import type { TransactionContext } from './unit-of-work.js';

const NAME = /^[a-z_]+$/;

/**
 * Roda `work` dentro de um SAVEPOINT da transação recebida. Se falhar, desfaz só o que ele gravou
 * e relança: quem chamou decide se a transação segue. Sem isso, um erro no PostgreSQL aborta a
 * transação inteira.
 */
export async function withSavepoint<T>(
  tx: TransactionContext,
  name: string,
  work: () => Promise<T>,
): Promise<T> {
  if (!NAME.test(name)) throw new Error(`Nome de savepoint inválido: ${name}`);
  await tx.$executeRawUnsafe(`SAVEPOINT ${name}`);
  try {
    const result = await work();
    await tx.$executeRawUnsafe(`RELEASE SAVEPOINT ${name}`);
    return result;
  } catch (error) {
    await tx.$executeRawUnsafe(`ROLLBACK TO SAVEPOINT ${name}`);
    throw error;
  }
}
