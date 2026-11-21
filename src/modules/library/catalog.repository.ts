import { Injectable } from '@nestjs/common';
import type { Equipment, MuscleGroup } from '../../generated/prisma/client.js';
import type { TransactionContext } from '../../platform/database/index.js';

@Injectable()
export class CatalogRepository {
  muscleGroups(tx: TransactionContext): Promise<MuscleGroup[]> {
    return tx.muscleGroup.findMany({ orderBy: { sortOrder: 'asc' } });
  }

  equipment(tx: TransactionContext): Promise<Equipment[]> {
    return tx.equipment.findMany({ orderBy: { sortOrder: 'asc' } });
  }
}
