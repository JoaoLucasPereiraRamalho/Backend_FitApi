import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../platform/clock-and-ids/index.js';
import { UnitOfWork } from '../../platform/database/index.js';
import type { AuthenticatedUser } from '../../shared-kernel/auth/index.js';
import { NotFoundError } from '../../shared-kernel/errors/index.js';
import { InviteRedemption } from './invite-redemption.js';
import { LinkNotActiveError } from './linking.errors.js';
import { LinksRepository } from './links.repository.js';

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
    private readonly links: LinksRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** Aluno já cadastrado aceita o convite: convite usado e vínculo criado na mesma transação. */
  async acceptInvite(student: AuthenticatedUser, inviteId: string): Promise<LinkResponse> {
    const now = this.clock.now();
    const { link, trainer } = await this.uow.run((tx) =>
      this.redemption.redeem(tx, { inviteId }, student.id, now),
    );
    return {
      id: link.id,
      status: 'ACTIVE',
      startedAt: link.startedAt,
      trainer: {
        id: trainer.id,
        name: trainer.name,
        cref: trainer.cref,
        specialties: trainer.specialties,
      },
    };
  }

  /** O aluno encerra o próprio vínculo; a linha fica como histórico (ENDED, endedBy STUDENT). */
  async leaveTrainer(student: AuthenticatedUser): Promise<void> {
    const now = this.clock.now();
    await this.uow.run(async (tx) => {
      const link = await this.links.findActiveByStudent(tx, student.id);
      if (!link || !(await this.links.end(tx, link.id, 'STUDENT', now))) {
        throw new LinkNotActiveError();
      }
    });
  }

  /** O treinador remove o aluno da carteira; aluno de outro treinador responde 404. */
  async removeStudent(trainer: AuthenticatedUser, studentId: string): Promise<void> {
    const now = this.clock.now();
    await this.uow.run(async (tx) => {
      const link = await this.links.findActive(tx, trainer.id, studentId);
      if (!link || !(await this.links.end(tx, link.id, 'TRAINER', now))) {
        throw new NotFoundError();
      }
    });
  }
}
