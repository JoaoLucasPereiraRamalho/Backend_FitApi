import { Injectable } from '@nestjs/common';
import type { TrainerProfile } from '../../generated/prisma/client.js';
import type { TransactionContext } from '../../platform/database/index.js';

@Injectable()
export class TrainerProfilesRepository {
  create(
    tx: TransactionContext,
    profile: { userId: string; cref: string; specialties: string[] },
  ): Promise<TrainerProfile> {
    return tx.trainerProfile.create({ data: profile });
  }
}
