import { Injectable } from '@nestjs/common';
import type { Consent, ConsentType } from '../../generated/prisma/client.js';
import type { TransactionContext } from '../../platform/database/index.js';

export interface NewConsent {
  id: string;
  userId: string;
  type: ConsentType;
  version: string;
  grantedAt: Date;
}

@Injectable()
export class ConsentsRepository {
  async createMany(tx: TransactionContext, consents: NewConsent[]): Promise<void> {
    await tx.consent.createMany({ data: consents });
  }

  /** Histórico completo do usuário, mais recentes primeiro. */
  listByUser(tx: TransactionContext, userId: string): Promise<Consent[]> {
    return tx.consent.findMany({ where: { userId }, orderBy: { grantedAt: 'desc' } });
  }

  /** Revoga os aceites ativos do tipo; devolve quantos estavam ativos. */
  async revokeActive(
    tx: TransactionContext,
    input: { userId: string; type: ConsentType; now: Date },
  ): Promise<number> {
    const { count } = await tx.consent.updateMany({
      where: { userId: input.userId, type: input.type, revokedAt: null },
      data: { revokedAt: input.now },
    });
    return count;
  }

  /** Aceite mais recente ainda não revogado daquele tipo. */
  findActive(tx: TransactionContext, userId: string, type: ConsentType): Promise<Consent | null> {
    return tx.consent.findFirst({
      where: { userId, type, revokedAt: null },
      orderBy: { grantedAt: 'desc' },
    });
  }
}
