import { Inject, Injectable } from '@nestjs/common';
import type { Invite, Link } from '../../generated/prisma/client.js';
import { ID_GENERATOR, type IdGenerator } from '../../platform/clock-and-ids/index.js';
import type { TransactionContext } from '../../platform/database/index.js';
import { NotFoundError } from '../../shared-kernel/errors/index.js';
import { IdentityQueries, type TrainerCard } from '../identity/index.js';
import { hashInviteToken } from './invite-secrets.js';
import { inviteStatus } from './invite.mapper.js';
import { InvitesRepository } from './invites.repository.js';
import { LinksRepository } from './links.repository.js';
import {
  AlreadyLinkedError,
  InviteExpiredError,
  InviteRevokedError,
  InviteUsedError,
} from './linking.errors.js';

export type InviteReference = { inviteToken: string } | { inviteId: string };

export interface RedeemedInvite {
  link: Link;
  trainer: TrainerCard;
}

/**
 * Convite → vínculo, dentro da transação de quem chama (cadastro do aluno ou aceite). O convite
 * é marcado como usado de forma atômica e o vínculo nasce na mesma transação: se qualquer passo
 * falhar, o convite volta a valer.
 */
@Injectable()
export class InviteRedemption {
  constructor(
    private readonly invites: InvitesRepository,
    private readonly links: LinksRepository,
    private readonly identity: IdentityQueries,
    @Inject(ID_GENERATOR) private readonly ids: IdGenerator,
  ) {}

  async redeem(
    tx: TransactionContext,
    reference: InviteReference,
    studentId: string,
    now: Date,
  ): Promise<RedeemedInvite> {
    const invite = await this.find(tx, reference);
    if (!invite) throw new NotFoundError('Convite não encontrado.');
    assertRedeemable(invite, now);

    const trainer = await this.identity.getTrainerCard(invite.trainerId);
    if (!trainer) throw new NotFoundError('Convite não encontrado.');
    if (await this.links.findActiveByStudent(tx, studentId)) throw new AlreadyLinkedError();

    if (!(await this.invites.claim(tx, invite.id, studentId, now))) {
      // Outro aceite levou o convite entre a leitura e a marcação.
      throw new InviteUsedError();
    }
    const link = await this.links.create(tx, {
      id: this.ids.next(),
      trainerId: invite.trainerId,
      studentId,
      inviteId: invite.id,
      startedAt: now,
    });
    return { link, trainer };
  }

  private find(tx: TransactionContext, reference: InviteReference): Promise<Invite | null> {
    return 'inviteToken' in reference
      ? this.invites.findByTokenHash(tx, hashInviteToken(reference.inviteToken))
      : this.invites.findById(tx, reference.inviteId);
  }
}

function assertRedeemable(invite: Invite, now: Date): void {
  const status = inviteStatus(invite, now);
  if (status === 'REVOKED') throw new InviteRevokedError();
  if (status === 'USED') throw new InviteUsedError();
  if (status === 'EXPIRED') throw new InviteExpiredError();
}
