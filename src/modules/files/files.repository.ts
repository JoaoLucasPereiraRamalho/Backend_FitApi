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
}
