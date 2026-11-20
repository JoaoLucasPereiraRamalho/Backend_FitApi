import type { User } from '../../../generated/prisma/client.js';
import { FixedClock, SequentialIdGenerator } from '../../../platform/clock-and-ids/index.js';
import type { TransactionContext, UnitOfWork } from '../../../platform/database/index.js';
import { DomainError } from '../../../shared-kernel/errors/index.js';
import { EmailAlreadyExistsError } from '../identity.errors.js';
import { IdentityService, type CreateUserInput } from '../identity.service.js';
import { PasswordHasher } from '../password-hasher.js';
import type { NewUser } from '../users.repository.js';

const NOW = '2026-11-20T12:00:00Z';
const tx = {} as TransactionContext;

/** Repositório em memória com o mesmo contrato do UsersRepository. */
class InMemoryUsers {
  readonly rows: User[] = [];

  findByEmail(_tx: TransactionContext, email: string): Promise<User | null> {
    return Promise.resolve(this.rows.find((row) => row.email === email) ?? null);
  }

  create(_tx: TransactionContext, user: NewUser): Promise<User> {
    const row: User = {
      id: user.id,
      name: user.name,
      email: user.email,
      passwordHash: user.passwordHash,
      role: user.role,
      timezone: user.timezone,
      loadUnit: user.loadUnit,
      emailVerifiedAt: null,
      createdAt: user.now,
      updatedAt: user.now,
      deletedAt: null,
      failedLoginCount: 0,
      lockedUntil: null,
    };
    this.rows.push(row);
    return Promise.resolve(row);
  }
}

function setup() {
  const users = new InMemoryUsers();
  const uow = { run: vi.fn((work: (t: TransactionContext) => Promise<unknown>) => work(tx)) };
  const hasher = new PasswordHasher();
  const service = new IdentityService(
    uow as unknown as UnitOfWork,
    users,
    hasher,
    new FixedClock(NOW),
    new SequentialIdGenerator(['user-1', 'user-2', 'user-3']),
  );
  return { service, users, uow, hasher };
}

const trainer: CreateUserInput = {
  name: '  João Silva ',
  email: '  Joao.Silva@Exemplo.com ',
  password: 'Senha1234',
  role: 'TRAINER',
  timezone: 'America/Sao_Paulo',
};

describe('IdentityService.createUser', () => {
  it('guarda só o hash Argon2id da senha, com e-mail normalizado', async () => {
    const { service, users, hasher } = setup();

    const created = await service.createUser(trainer);

    const [row] = users.rows;
    expect(row?.passwordHash).toMatch(/^\$argon2id\$/);
    expect(row?.passwordHash).not.toContain('Senha1234');
    await expect(hasher.verify('Senha1234', row?.passwordHash ?? '')).resolves.toBe(true);
    expect(created).toEqual({
      id: row?.id,
      name: 'João Silva',
      email: 'joao.silva@exemplo.com',
      role: 'TRAINER',
      timezone: 'America/Sao_Paulo',
      loadUnit: 'KG',
      emailVerified: false,
      createdAt: new Date(NOW),
    });
    expect(created).not.toHaveProperty('passwordHash');
  });

  it('recusa e-mail que já tem conta, mesmo com outra caixa, com 409 EMAIL_ALREADY_EXISTS', async () => {
    const { service, users } = setup();
    await service.createUser(trainer);

    const duplicate = service.createUser({ ...trainer, email: 'JOAO.SILVA@exemplo.COM' });

    await expect(duplicate).rejects.toBeInstanceOf(EmailAlreadyExistsError);
    await expect(duplicate).rejects.toMatchObject({
      code: 'EMAIL_ALREADY_EXISTS',
      httpStatus: 409,
    });
    expect(users.rows).toHaveLength(1);
  });

  it('recusa senha fora da política com 422 no campo password, sem abrir transação', async () => {
    const { service, users, uow } = setup();

    const weak = service.createUser({ ...trainer, password: 'curta1' });

    await expect(weak).rejects.toBeInstanceOf(DomainError);
    await expect(weak).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      details: [{ field: 'password', rule: 'min_length', message: expect.any(String) }],
    });
    expect(uow.run).not.toHaveBeenCalled();
    expect(users.rows).toHaveLength(0);
  });

  it('repassa o erro de e-mail duplicado que o banco detecta numa corrida', async () => {
    const { service, users } = setup();
    vi.spyOn(users, 'create').mockRejectedValueOnce(new EmailAlreadyExistsError());

    await expect(service.createUser(trainer)).rejects.toBeInstanceOf(EmailAlreadyExistsError);
  });

  it('usa a unidade de carga informada', async () => {
    const { service } = setup();
    const created = await service.createUser({ ...trainer, loadUnit: 'LBS' });
    expect(created.loadUnit).toBe('LBS');
  });
});
