import { Inject, Injectable } from '@nestjs/common';
import type { LoadUnit, Role, User } from '../../generated/prisma/client.js';
import {
  CLOCK,
  ID_GENERATOR,
  type Clock,
  type IdGenerator,
} from '../../platform/clock-and-ids/index.js';
import { UnitOfWork, type TransactionContext } from '../../platform/database/index.js';
import { ValidationError } from '../../shared-kernel/errors/index.js';
import { normalizeEmail } from './email.js';
import { EmailAlreadyExistsError } from './identity.errors.js';
import { PasswordHasher } from './password-hasher.js';
import { checkPassword } from './password-policy.js';
import { UsersRepository } from './users.repository.js';

export interface CreateUserInput {
  name: string;
  email: string;
  password: string;
  role: Role;
  timezone: string;
  loadUnit?: LoadUnit;
}

export interface CreatedUser {
  id: string;
  name: string;
  email: string;
  role: Role;
  timezone: string;
  loadUnit: LoadUnit;
  emailVerified: boolean;
  createdAt: Date;
}

const toCreatedUser = (user: User): CreatedUser => ({
  id: user.id,
  name: user.name,
  email: user.email,
  role: user.role,
  timezone: user.timezone,
  loadUnit: user.loadUnit,
  emailVerified: user.emailVerifiedAt !== null,
  createdAt: user.createdAt,
});

@Injectable()
export class IdentityService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly users: UsersRepository,
    private readonly hasher: PasswordHasher,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(ID_GENERATOR) private readonly ids: IdGenerator,
  ) {}

  /** Cria o usuário numa transação própria. */
  async createUser(input: CreateUserInput): Promise<CreatedUser> {
    const passwordHash = await this.prepare(input);
    return this.uow.run((tx) => this.insertUser(tx, input, passwordHash));
  }

  /**
   * Para o cadastro que cria usuário, perfil e consentimento na mesma transação: valida e
   * calcula o hash fora dela (o Argon2id leva dezenas de ms e não precisa segurar a conexão).
   */
  async prepare(input: CreateUserInput): Promise<string> {
    const violations = checkPassword(input.password);
    if (violations.length > 0) {
      throw new ValidationError(
        violations.map(({ rule, message }) => ({ field: 'password', rule, message })),
      );
    }
    return this.hasher.hash(input.password);
  }

  async insertUser(
    tx: TransactionContext,
    input: CreateUserInput,
    passwordHash: string,
  ): Promise<CreatedUser> {
    const email = normalizeEmail(input.email);
    if (await this.users.findByEmail(tx, email)) throw new EmailAlreadyExistsError();
    const user = await this.users.create(tx, {
      id: this.ids.next(),
      name: input.name.trim(),
      email,
      passwordHash,
      role: input.role,
      timezone: input.timezone,
      loadUnit: input.loadUnit ?? 'KG',
      now: this.clock.now(),
    });
    return toCreatedUser(user);
  }
}
