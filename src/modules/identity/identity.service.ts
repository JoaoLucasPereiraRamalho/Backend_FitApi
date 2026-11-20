import { Inject, Injectable } from '@nestjs/common';
import type { LoadUnit, Role, User } from '../../generated/prisma/client.js';
import {
  CLOCK,
  ID_GENERATOR,
  type Clock,
  type IdGenerator,
} from '../../platform/clock-and-ids/index.js';
import { UnitOfWork, type TransactionContext } from '../../platform/database/index.js';
import type { MailMessage } from '../../platform/mail/index.js';
import { ValidationError } from '../../shared-kernel/errors/index.js';
import { localDateOf } from '../../shared-kernel/time/index.js';
import { AccountService } from './account.service.js';
import { normalizeEmail } from './email.js';
import { EmailAlreadyExistsError } from './identity.errors.js';
import { PasswordHasher } from './password-hasher.js';
import { checkPassword } from './password-policy.js';
import { ConsentsRepository } from './consents.repository.js';
import { SystemSettingsRepository } from './system-settings.repository.js';
import { StudentProfilesRepository } from './student-profiles.repository.js';
import { TrainerProfilesRepository } from './trainer-profiles.repository.js';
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

export interface RegisterTrainerCommand {
  name: string;
  email: string;
  password: string;
  timezone: string;
  loadUnit?: LoadUnit;
  cref: string;
  specialties: string[];
}

export interface RegisterStudentCommand {
  name: string;
  email: string;
  password: string;
  /** YYYY-MM-DD, opcional. */
  birthDate?: string;
  timezone: string;
  loadUnit?: LoadUnit;
}

const studentInput = (command: RegisterStudentCommand): CreateUserInput => ({
  name: command.name,
  email: command.email,
  password: command.password,
  role: 'STUDENT',
  timezone: command.timezone,
  loadUnit: command.loadUnit,
});

export interface RegisteredTrainer extends CreatedUser {
  trainerProfile: { cref: string; specialties: string[] };
  emailVerificationSent: boolean;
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
    private readonly trainerProfiles: TrainerProfilesRepository,
    private readonly studentProfiles: StudentProfilesRepository,
    private readonly consents: ConsentsRepository,
    private readonly settings: SystemSettingsRepository,
    private readonly hasher: PasswordHasher,
    private readonly account: AccountService,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(ID_GENERATOR) private readonly ids: IdGenerator,
  ) {}

  /** Cria o usuário numa transação própria. */
  async createUser(input: CreateUserInput): Promise<CreatedUser> {
    const passwordHash = await this.prepare(input);
    return this.uow.run((tx) => this.insertUser(tx, input, passwordHash));
  }

  /**
   * Cadastro do treinador: usuário, perfil com CREF, consentimento dos termos de uso e da
   * política de privacidade nas versões vigentes e link de verificação, tudo na mesma
   * transação. O e-mail sai depois do commit.
   */
  async registerTrainer(command: RegisterTrainerCommand): Promise<RegisteredTrainer> {
    const input: CreateUserInput = {
      name: command.name,
      email: command.email,
      password: command.password,
      role: 'TRAINER',
      timezone: command.timezone,
      loadUnit: command.loadUnit,
    };
    const passwordHash = await this.prepare(input);
    const specialties = [...new Set(command.specialties)];

    const { trainer, verification } = await this.uow.run(async (tx) => {
      const user = await this.insertUser(tx, input, passwordHash);
      await this.trainerProfiles.create(tx, { userId: user.id, cref: command.cref, specialties });
      await this.recordLegalConsents(tx, user);
      return {
        trainer: { ...user, trainerProfile: { cref: command.cref, specialties } },
        verification: await this.account.createEmailVerification(tx, user),
      };
    });
    const emailVerificationSent = await this.account.deliver(verification);
    return { ...trainer, emailVerificationSent };
  }

  /**
   * Conta de aluno dentro da transação de quem chama (o cadastro do linking, que também resgata
   * o convite): usuário, perfil, consentimentos e link de verificação. O e-mail sai depois do
   * commit, com `account.deliver`.
   */
  async insertStudent(
    tx: TransactionContext,
    command: RegisterStudentCommand,
    passwordHash: string,
  ): Promise<{ student: CreatedUser; verification: MailMessage }> {
    const student = await this.insertUser(tx, studentInput(command), passwordHash);
    await this.studentProfiles.create(tx, {
      userId: student.id,
      birthDate: command.birthDate ? new Date(`${command.birthDate}T00:00:00Z`) : null,
    });
    await this.recordLegalConsents(tx, student);
    return { student, verification: await this.account.createEmailVerification(tx, student) };
  }

  /** Valida e calcula o hash da senha do aluno, fora da transação. */
  prepareStudent(command: RegisterStudentCommand): Promise<string> {
    if (command.birthDate && command.birthDate > localDateOf(this.clock.now(), command.timezone)) {
      throw new ValidationError([
        {
          field: 'birthDate',
          rule: 'past',
          message: 'A data de nascimento precisa estar no passado.',
        },
      ]);
    }
    return this.prepare(studentInput(command));
  }

  /** Termos de uso e política de privacidade nas versões vigentes (LGPD), com data do aceite. */
  private async recordLegalConsents(tx: TransactionContext, user: CreatedUser): Promise<void> {
    const termsVersion = await this.settings.getString(tx, 'termsOfUseVersion');
    const privacyVersion = await this.settings.getString(tx, 'privacyPolicyVersion');
    await this.consents.createMany(tx, [
      {
        id: this.ids.next(),
        userId: user.id,
        type: 'TERMS_OF_USE',
        version: termsVersion,
        grantedAt: user.createdAt,
      },
      {
        id: this.ids.next(),
        userId: user.id,
        type: 'PRIVACY_POLICY',
        version: privacyVersion,
        grantedAt: user.createdAt,
      },
    ]);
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
