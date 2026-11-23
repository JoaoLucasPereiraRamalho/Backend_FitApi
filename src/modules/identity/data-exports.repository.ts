import { Injectable } from '@nestjs/common';
import type { DataExport } from '../../generated/prisma/client.js';
import type { TransactionContext } from '../../platform/database/index.js';

@Injectable()
export class DataExportsRepository {
  async create(
    tx: TransactionContext,
    input: { id: string; userId: string; requestedAt: Date },
  ): Promise<void> {
    await tx.dataExport.create({ data: { ...input, status: 'PENDING' } });
  }

  findById(tx: TransactionContext, id: string): Promise<DataExport | null> {
    return tx.dataExport.findUnique({ where: { id } });
  }

  latestOf(tx: TransactionContext, userId: string): Promise<DataExport | null> {
    return tx.dataExport.findFirst({ where: { userId }, orderBy: { requestedAt: 'desc' } });
  }

  async markReady(
    tx: TransactionContext,
    input: { id: string; fileKey: string; sizeBytes: number; completedAt: Date; expiresAt: Date },
  ): Promise<void> {
    const { id, ...data } = input;
    await tx.dataExport.update({ where: { id }, data: { ...data, status: 'READY' } });
  }
}
