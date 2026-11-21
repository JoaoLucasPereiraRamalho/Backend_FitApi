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

  /** Aceite mais recente ainda não revogado daquele tipo. */
  findActive(tx: TransactionContext, userId: string, type: ConsentType): Promise<Consent | null> {
    return tx.consent.findFirst({
      where: { userId, type, revokedAt: null },
      orderBy: { grantedAt: 'desc' },
    });
  }
}
