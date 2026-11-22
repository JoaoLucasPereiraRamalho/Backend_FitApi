import { Injectable } from '@nestjs/common';
import type { TransactionContext } from '../../../platform/database/index.js';
import type {
  MutationKey,
  SyncedMutationRepository,
} from '../application/ports/synced-mutation.repository.js';

@Injectable()
export class PrismaSyncedMutationRepository implements SyncedMutationRepository {
  async record(tx: TransactionContext, key: MutationKey): Promise<boolean> {
    const { count } = await tx.syncedMutation.createMany({ data: key, skipDuplicates: true });
    return count === 1;
  }
}
