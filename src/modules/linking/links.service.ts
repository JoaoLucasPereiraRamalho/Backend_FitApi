import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../platform/clock-and-ids/index.js';
import { UnitOfWork } from '../../platform/database/index.js';
import type { AuthenticatedUser } from '../../shared-kernel/auth/index.js';
import { InviteRedemption } from './invite-redemption.js';

export interface LinkResponse {
  id: string;
  status: 'ACTIVE';
  startedAt: Date;
  trainer: { id: string; name: string; cref: string; specialties: string[] };
}

@Injectable()
export class LinksService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly redemption: InviteRedemption,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** Aluno já cadastrado aceita o convite: convite usado e vínculo criado na mesma transação. */
  async acceptInvite(student: AuthenticatedUser, inviteId: string): Promise<LinkResponse> {
    const now = this.clock.now();
    const { link, trainer } = await this.uow.run((tx) =>
      this.redemption.redeem(tx, { inviteId }, student.id, now),
    );
    return { id: link.id, status: 'ACTIVE', startedAt: link.startedAt, trainer };
  }
}
