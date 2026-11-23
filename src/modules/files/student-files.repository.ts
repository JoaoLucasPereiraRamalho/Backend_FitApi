import { Injectable } from '@nestjs/common';
import type { StoredFile, StudentFile } from '../../generated/prisma/client.js';
import type { TransactionContext } from '../../platform/database/index.js';

export type StudentFileRow = StudentFile & { file: StoredFile };

@Injectable()
export class StudentFilesRepository {
  create(tx: TransactionContext, row: StudentFile): Promise<StudentFile> {
    return tx.studentFile.create({ data: row });
  }

  findByFile(tx: TransactionContext, fileId: string): Promise<StudentFile | null> {
    return tx.studentFile.findUnique({ where: { fileId } });
  }

  /** Mais recentes primeiro, só com arquivo ainda em circulação. */
  listOf(tx: TransactionContext, studentId: string): Promise<StudentFileRow[]> {
    return tx.studentFile.findMany({
      where: { studentId, file: { deletedAt: null } },
      include: { file: true },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
  }

  findOf(tx: TransactionContext, studentId: string, id: string): Promise<StudentFileRow | null> {
    return tx.studentFile.findFirst({
      where: { id, studentId, file: { deletedAt: null } },
      include: { file: true },
    });
  }

  async delete(tx: TransactionContext, id: string): Promise<void> {
    await tx.studentFile.delete({ where: { id } });
  }
}
