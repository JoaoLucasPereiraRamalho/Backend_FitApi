import { Injectable } from '@nestjs/common';
import type { ClientKind, FeedbackCategory } from '../../generated/prisma/client.js';
import type { TransactionContext } from '../../platform/database/index.js';

export interface NewFeedback {
  id: string;
  userId: string;
  category: FeedbackCategory;
  message: string;
  screen: string | null;
  client: ClientKind;
  appVersion: string | null;
  createdAt: Date;
}

@Injectable()
export class FeedbackRepository {
  async create(tx: TransactionContext, feedback: NewFeedback): Promise<void> {
    await tx.feedback.create({ data: feedback });
  }
}
