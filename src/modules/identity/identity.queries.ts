import { Injectable } from '@nestjs/common';
import { UnitOfWork } from '../../platform/database/index.js';
import { PublicConfigService } from './public-config.service.js';
import { UsersRepository, type TrainerCard } from './users.repository.js';

export type { TrainerCard } from './users.repository.js';

/** Quem fez algo, para exibição (auditoria, autor da versão). */
export interface UserSummary {
  id: string;
  name: string;
  role: 'TRAINER' | 'STUDENT';
}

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

  /** Nome e papel por id; conta excluída (LGPD) aparece como "Usuário removido". */
  async getUserSummaries(ids: string[]): Promise<Map<string, UserSummary>> {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return new Map();
    const rows = await this.uow.run((tx) => this.users.findSummaries(tx, unique));
    return new Map(
      rows.map((row) => [
        row.id,
        { id: row.id, name: row.deletedAt ? 'Usuário removido' : row.name, role: row.role },
      ]),
    );
  }
}
