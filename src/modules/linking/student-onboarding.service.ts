import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../platform/clock-and-ids/index.js';
import { UnitOfWork } from '../../platform/database/index.js';
import { StudentAccounts, type RegisterStudentCommand } from '../identity/index.js';
import { InviteRedemption } from './invite-redemption.js';

export interface StudentRegistrationResponse {
  userId: string;
  name: string;
  email: string;
  role: 'STUDENT';
  emailVerified: boolean;
  emailVerificationSent: boolean;
  /** Treinador do convite usado no cadastro; null para aluno autônomo. */
  link: {
    id: string;
    status: 'ACTIVE';
    startedAt: Date;
    trainer: { id: string; name: string; cref: string; specialties: string[] };
  } | null;
}

/**
 * Cadastro do aluno: conta (identity) e, com convite, o vínculo, na mesma transação. Convite
 * inválido recusa o cadastro inteiro; o aluno pode se cadastrar sem convite e aceitar depois.
 */
@Injectable()
export class StudentOnboardingService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly accounts: StudentAccounts,
    private readonly redemption: InviteRedemption,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async register(
    command: RegisterStudentCommand & { inviteToken?: string },
  ): Promise<StudentRegistrationResponse> {
    const { inviteToken, ...account } = command;
    const passwordHash = await this.accounts.prepare(account);

    const { student, verification, redeemed } = await this.uow.run(async (tx) => {
      const created = await this.accounts.create(tx, account, passwordHash);
      const redeemed = inviteToken
        ? await this.redemption.redeem(tx, { inviteToken }, created.student.id, this.clock.now())
        : null;
      return { ...created, redeemed };
    });
    const emailVerificationSent = await this.accounts.deliverVerification(verification);

    return {
      userId: student.id,
      name: student.name,
      email: student.email,
      role: 'STUDENT',
      emailVerified: student.emailVerified,
      emailVerificationSent,
      link: redeemed && {
        id: redeemed.link.id,
        status: 'ACTIVE',
        startedAt: redeemed.link.startedAt,
        trainer: {
          id: redeemed.trainer.id,
          name: redeemed.trainer.name,
          cref: redeemed.trainer.cref,
          specialties: redeemed.trainer.specialties,
        },
      },
    };
  }
}
