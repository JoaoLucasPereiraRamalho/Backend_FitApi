import { Inject, Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';
import {
  CLOCK,
  ID_GENERATOR,
  type Clock,
  type IdGenerator,
} from '../../platform/clock-and-ids/index.js';
import { APP_CONFIG, type AppConfig } from '../../platform/config/index.js';
import { UnitOfWork } from '../../platform/database/index.js';
import { MAILER, type Mailer, type MailMessage } from '../../platform/mail/index.js';
import type { AuthenticatedUser } from '../../shared-kernel/auth/index.js';
import { NotFoundError } from '../../shared-kernel/errors/index.js';
import { buildPage, decodeCursor, type PageEnvelope } from '../../shared-kernel/http/index.js';
import { IdentityQueries } from '../identity/index.js';
import {
  generateInviteCode,
  generateInviteToken,
  hashInviteToken,
  normalizeInviteCode,
} from './invite-secrets.js';
import {
  inviteStatus,
  toInviteResponse,
  type CreatedInviteResponse,
  type InviteResponse,
  type ResolvedInviteResponse,
} from './invite.mapper.js';
import { InvitesRepository } from './invites.repository.js';
import { InviteExpiredError, InviteRevokedError, InviteUsedError } from './linking.errors.js';
import type { ListInvitesQuery, ResolveInviteQuery } from './schemas/invites.schema.js';

const DAY_MS = 86_400_000;
const CODE_ATTEMPTS = 5;
const cursorSchema = z.object({ createdAt: z.iso.datetime(), id: z.uuid() });

@Injectable()
export class InvitesService {
  private readonly logger = new Logger(InvitesService.name);

  constructor(
    private readonly uow: UnitOfWork,
    private readonly invites: InvitesRepository,
    private readonly identity: IdentityQueries,
    @Inject(MAILER) private readonly mailer: Mailer,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(ID_GENERATOR) private readonly ids: IdGenerator,
  ) {}

  /**
   * Convite de 7 dias (inviteExpiresInDays) com link de uso único e código curto. O e-mail,
   * quando informado, sai depois do commit; falha de envio não desfaz o convite.
   */
  async create(trainer: AuthenticatedUser, email?: string): Promise<CreatedInviteResponse> {
    const card = await this.identity.getTrainerCard(trainer.id);
    if (!card) throw new NotFoundError();
    const days = await this.identity.getInviteExpiresInDays();
    const now = this.clock.now();
    const { token, tokenHash } = generateInviteToken();

    const invite = await this.uow.run(async (tx) => {
      let code = generateInviteCode(card.name);
      for (let attempt = 1; await this.invites.codeExists(tx, code); attempt++) {
        if (attempt >= CODE_ATTEMPTS) throw new Error('Não foi possível gerar um código único.');
        code = generateInviteCode(card.name);
      }
      return this.invites.create(tx, {
        id: this.ids.next(),
        trainerId: trainer.id,
        code,
        tokenHash,
        invitedEmail: email?.trim().toLowerCase() ?? null,
        createdAt: now,
        expiresAt: new Date(now.getTime() + days * DAY_MS),
      });
    });

    const url = `${this.config.webAppUrl}/convite/${token}`;
    if (invite.invitedEmail) {
      await this.send(inviteMessage(invite.invitedEmail, card.name, url, invite.code, days));
    }
    return { ...toInviteResponse(invite, now), url, qrPayload: url };
  }

  async list(
    trainer: AuthenticatedUser,
    query: ListInvitesQuery,
  ): Promise<PageEnvelope<InviteResponse>> {
    const now = this.clock.now();
    const after = query.cursor ? decodeCursor(query.cursor, cursorSchema) : undefined;
    const rows = await this.uow.run((tx) =>
      this.invites.list(tx, trainer.id, {
        status: query.status,
        after: after && { createdAt: new Date(after.createdAt), id: after.id },
        limit: query.limit,
        now,
      }),
    );
    return buildPage(
      rows,
      query.limit,
      (row) => toInviteResponse(row, now),
      (row) => ({ createdAt: row.createdAt.toISOString(), id: row.id }),
    );
  }

  /** Revoga convite pendente do próprio treinador; repetir a revogação não muda nada. */
  async revoke(trainer: AuthenticatedUser, inviteId: string): Promise<void> {
    const now = this.clock.now();
    await this.uow.run(async (tx) => {
      const invite = await this.invites.findOwned(tx, inviteId, trainer.id);
      if (!invite) throw new NotFoundError();
      const status = inviteStatus(invite, now);
      if (status === 'REVOKED') return;
      if (status === 'USED') throw new InviteUsedError();
      if (status === 'EXPIRED') throw new InviteExpiredError();
      if (!(await this.invites.revoke(tx, invite.id, now))) throw new InviteUsedError();
    });
  }

  /**
   * Consulta pública antes do aceite. Mesmo formato de erro para todos os casos; só o código
   * diz por que o convite não vale. Treinador excluído conta como convite inexistente.
   */
  async resolve(query: ResolveInviteQuery): Promise<ResolvedInviteResponse> {
    const now = this.clock.now();
    const invite = await this.uow.run((tx) =>
      query.token
        ? this.invites.findByTokenHash(tx, hashInviteToken(query.token))
        : this.invites.findByCode(tx, normalizeInviteCode(query.code ?? '')),
    );
    if (!invite) throw new NotFoundError('Convite não encontrado.');

    const status = inviteStatus(invite, now);
    if (status === 'REVOKED') throw new InviteRevokedError();
    if (status === 'USED') throw new InviteUsedError();
    if (status === 'EXPIRED') throw new InviteExpiredError();

    const trainer = await this.identity.getTrainerCard(invite.trainerId);
    if (!trainer) throw new NotFoundError('Convite não encontrado.');
    return {
      inviteId: invite.id,
      trainer: { name: trainer.name, cref: trainer.cref, specialties: trainer.specialties },
    };
  }

  private async send(message: MailMessage): Promise<void> {
    try {
      await this.mailer.send(message);
    } catch (error) {
      this.logger.error({ msg: 'falha ao enviar convite', template: message.template, err: error });
    }
  }
}

function inviteMessage(
  to: string,
  trainerName: string,
  url: string,
  code: string,
  days: number,
): MailMessage {
  return {
    template: 'invite',
    to,
    subject: `${trainerName} convidou você para treinar no FitTrack`,
    actionUrl: url,
    text: [
      `${trainerName} convidou você para acompanhar seus treinos no FitTrack.`,
      '',
      'Para aceitar, abra o link no celular:',
      url,
      '',
      `Ou digite o código ${code} no app.`,
      `O convite vale por ${days} dias e só pode ser usado uma vez.`,
    ].join('\n'),
  };
}
