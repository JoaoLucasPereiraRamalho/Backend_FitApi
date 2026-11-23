import { Injectable } from '@nestjs/common';
import type { FilePurpose, StoredFile } from '../../generated/prisma/client.js';
import type { TransactionContext } from '../../platform/database/index.js';

export interface NewFile {
  id: string;
  ownerId: string;
  purpose: FilePurpose;
  storageKey: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  createdAt: Date;
}

@Injectable()
export class FilesRepository {
  create(tx: TransactionContext, file: NewFile): Promise<StoredFile> {
    return tx.storedFile.create({ data: file });
  }

  /** Arquivo do próprio usuário; de outro dono é tratado como inexistente. */
  findOwned(tx: TransactionContext, id: string, ownerId: string): Promise<StoredFile | null> {
    return tx.storedFile.findFirst({ where: { id, ownerId, deletedAt: null } });
  }

  findReadyByIds(tx: TransactionContext, ids: string[]): Promise<StoredFile[]> {
    return tx.storedFile.findMany({ where: { id: { in: ids }, status: 'READY', deletedAt: null } });
  }

  findById(tx: TransactionContext, id: string): Promise<StoredFile | null> {
    return tx.storedFile.findFirst({ where: { id, deletedAt: null } });
  }

  /** Só muda arquivo ainda pendente; devolve `null` se outra confirmação chegou antes. */
  async markReady(
    tx: TransactionContext,
    id: string,
    facts: { contentType: string; sizeBytes: number; completedAt: Date },
  ): Promise<StoredFile | null> {
    const { count } = await tx.storedFile.updateMany({
      where: { id, status: 'PENDING' },
      data: { status: 'READY', ...facts },
    });
    return count === 0 ? null : tx.storedFile.findUnique({ where: { id } });
  }

  /** Envios nunca confirmados, mais antigos primeiro. */
  listPendingCreatedBefore(
    tx: TransactionContext,
    before: Date,
    limit: number,
  ): Promise<StoredFile[]> {
    return tx.storedFile.findMany({
      where: { status: 'PENDING', createdAt: { lt: before } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: limit,
    });
  }

  /** Remove as linhas; quem apontava para o arquivo perde a referência (SetNull/Cascade). */
  async deleteMany(tx: TransactionContext, ids: string[]): Promise<number> {
    const { count } = await tx.storedFile.deleteMany({ where: { id: { in: ids } } });
    return count;
  }

  /** Tira o arquivo de circulação (some das leituras); os bytes saem pelo armazenamento. */
  async markDeleted(tx: TransactionContext, id: string, at: Date): Promise<void> {
    await tx.storedFile.updateMany({ where: { id, deletedAt: null }, data: { deletedAt: at } });
  }
}
