import { Injectable } from '@nestjs/common';
import type { Invite } from '../../generated/prisma/client.js';
import type { TransactionContext } from '../../platform/database/index.js';

/** Status como o cliente vê: PENDING vencido aparece como EXPIRED, sem job de limpeza. */
export type InviteStatusView = 'PENDING' | 'USED' | 'EXPIRED' | 'REVOKED';

export interface NewInvite {
  id: string;
  trainerId: string;
  code: string;
  tokenHash: string;
  invitedEmail: string | null;
  createdAt: Date;
  expiresAt: Date;
}

export interface InvitePosition {
  createdAt: Date;
  id: string;
}

function statusWhere(status: InviteStatusView | undefined, now: Date) {
  switch (status) {
    case 'PENDING':
      return { status: 'PENDING' as const, expiresAt: { gt: now } };
    case 'EXPIRED':
      return { status: 'PENDING' as const, expiresAt: { lte: now } };
    case 'USED':
    case 'REVOKED':
      return { status };
    default:
      return {};
  }
}

@Injectable()
export class InvitesRepository {
  async create(tx: TransactionContext, invite: NewInvite): Promise<Invite> {
    return tx.invite.create({ data: invite });
  }

  async codeExists(tx: TransactionContext, code: string): Promise<boolean> {
    return (await tx.invite.count({ where: { code } })) > 0;
  }

  /** Convites do treinador, mais novos primeiro; lê `limit + 1` para saber se há próxima página. */
  list(
    tx: TransactionContext,
    trainerId: string,
    options: { status?: InviteStatusView; after?: InvitePosition; limit: number; now: Date },
  ): Promise<Invite[]> {
    const { status, after, limit, now } = options;
    return tx.invite.findMany({
      where: {
        trainerId,
        ...statusWhere(status, now),
        ...(after && {
          OR: [
            { createdAt: { lt: after.createdAt } },
            { createdAt: after.createdAt, id: { lt: after.id } },
          ],
        }),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
    });
  }

  /** Convite do próprio treinador; de outro treinador é tratado como inexistente. */
  findOwned(tx: TransactionContext, id: string, trainerId: string): Promise<Invite | null> {
    return tx.invite.findFirst({ where: { id, trainerId } });
  }

  findByTokenHash(tx: TransactionContext, tokenHash: string): Promise<Invite | null> {
    return tx.invite.findUnique({ where: { tokenHash } });
  }

  findByCode(tx: TransactionContext, code: string): Promise<Invite | null> {
    return tx.invite.findUnique({ where: { code } });
  }

  /** Revoga só se ainda estiver pendente; um aceite simultâneo vence e a revogação não vale. */
  async revoke(tx: TransactionContext, id: string, now: Date): Promise<boolean> {
    const { count } = await tx.invite.updateMany({
      where: { id, status: 'PENDING' },
      data: { status: 'REVOKED', revokedAt: now },
    });
    return count === 1;
  }

  findById(tx: TransactionContext, id: string): Promise<Invite | null> {
    return tx.invite.findUnique({ where: { id } });
  }

  /**
   * Marca como usado se ainda estiver pendente e no prazo. Condicional e atômico: de dois aceites
   * simultâneos do mesmo convite, só um passa.
   */
  async claim(tx: TransactionContext, id: string, studentId: string, now: Date): Promise<boolean> {
    const { count } = await tx.invite.updateMany({
      where: { id, status: 'PENDING', expiresAt: { gt: now } },
      data: { status: 'USED', usedAt: now, usedById: studentId },
    });
    return count === 1;
  }
}
