import { Injectable } from '@nestjs/common';
import type { TransactionContext } from '../../platform/database/index.js';
import type { MailMessage } from '../../platform/mail/index.js';
import { AccountService } from './account.service.js';
import {
  IdentityService,
  type CreatedUser,
  type RegisterStudentCommand,
} from './identity.service.js';

/**
 * Criação de conta de aluno para outros módulos (API pública): o linking abre a transação,
 * cria a conta e resgata o convite nela, e manda o e-mail de verificação depois do commit.
 */
@Injectable()
export class StudentAccounts {
  constructor(
    private readonly identity: IdentityService,
    private readonly account: AccountService,
  ) {}

  /** Fora da transação: valida e calcula o hash da senha. */
  prepare(command: RegisterStudentCommand): Promise<string> {
    return this.identity.prepareStudent(command);
  }

  create(
    tx: TransactionContext,
    command: RegisterStudentCommand,
    passwordHash: string,
  ): Promise<{ student: CreatedUser; verification: MailMessage }> {
    return this.identity.insertStudent(tx, command, passwordHash);
  }

  /** Depois do commit; false se o envio falhou (o usuário pede outro link). */
  deliverVerification(message: MailMessage): Promise<boolean> {
    return this.account.deliver(message);
  }
}
