import { Injectable } from '@nestjs/common';
import { UnitOfWork } from '../../platform/database/index.js';
import { PublicConfigService } from './public-config.service.js';
import { UsersRepository, type TrainerCard } from './users.repository.js';

export type { TrainerCard } from './users.repository.js';

/** Consultas de identity para outros módulos (API pública, via index.ts). */
@Injectable()
export class IdentityQueries {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly users: UsersRepository,
    private readonly config: PublicConfigService,
  ) {}

  /** Treinador ativo (não excluído) com perfil, ou null. */
  getTrainerCard(userId: string): Promise<TrainerCard | null> {
    return this.uow.run((tx) => this.users.findTrainerCard(tx, userId));
  }

  /** Validade do convite em dias (system_settings), para o linking calcular o vencimento. */
  async getInviteExpiresInDays(): Promise<number> {
    return (await this.config.get()).inviteExpiresInDays;
  }
}
