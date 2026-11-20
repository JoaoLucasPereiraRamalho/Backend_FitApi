import { Prisma } from '../../../generated/prisma/client.js';
import type { TransactionContext } from '../../../platform/database/index.js';
import { EmailAlreadyExistsError } from '../identity.errors.js';
import { UsersRepository, type NewUser } from '../users.repository.js';

const user: NewUser = {
  id: '00000000-0000-7000-8000-000000000001',
  name: 'João',
  email: 'joao@exemplo.com',
  passwordHash: '$argon2id$...',
  role: 'TRAINER',
  timezone: 'America/Sao_Paulo',
  loadUnit: 'KG',
  now: new Date('2026-11-20T12:00:00Z'),
};

function txThatFails(error: unknown): TransactionContext {
  return { user: { create: vi.fn().mockRejectedValue(error) } } as unknown as TransactionContext;
}

const uniqueViolation = (target: unknown) =>
  new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
    code: 'P2002',
    clientVersion: 'test',
    meta: { target },
  });

describe('UsersRepository.create', () => {
  const repository = new UsersRepository();

  it('traduz a violação do índice único de e-mail em EmailAlreadyExistsError', async () => {
    await expect(
      repository.create(txThatFails(uniqueViolation(['email'])), user),
    ).rejects.toBeInstanceOf(EmailAlreadyExistsError);
    await expect(
      repository.create(txThatFails(uniqueViolation('users_email_key')), user),
    ).rejects.toBeInstanceOf(EmailAlreadyExistsError);
  });

  it('não esconde outros erros do banco', async () => {
    const otherUnique = uniqueViolation(['id']);
    await expect(repository.create(txThatFails(otherUnique), user)).rejects.toBe(otherUnique);

    const offline = new Error('connection refused');
    await expect(repository.create(txThatFails(offline), user)).rejects.toBe(offline);
  });
});
