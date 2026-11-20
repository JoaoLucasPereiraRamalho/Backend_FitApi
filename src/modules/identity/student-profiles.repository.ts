import { Injectable } from '@nestjs/common';
import type { TransactionContext } from '../../platform/database/index.js';

@Injectable()
export class StudentProfilesRepository {
  async create(
    tx: TransactionContext,
    profile: { userId: string; birthDate: Date | null },
  ): Promise<void> {
    await tx.studentProfile.create({ data: profile });
  }
}
