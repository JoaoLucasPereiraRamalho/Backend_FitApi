import { Injectable } from '@nestjs/common';
import type { ConsentType } from '../../generated/prisma/client.js';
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
}
