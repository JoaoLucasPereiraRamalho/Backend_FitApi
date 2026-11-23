import type { StoredFile, StudentFile } from '../../../generated/prisma/client.js';
import type { StudentFilesRepository } from '../student-files.repository.js';

/** Tabela student_files em memória, olhando os arquivos de `filesOf` (o InMemoryFiles). */
export class InMemoryStudentFiles {
  rows: StudentFile[] = [];

  constructor(private readonly filesOf: () => StoredFile[]) {}

  readonly repository = {
    create: (_tx: unknown, row: StudentFile) => {
      this.rows.push({ ...row });
      return Promise.resolve({ ...row });
    },
    findByFile: (_tx: unknown, fileId: string) =>
      Promise.resolve(this.rows.find((row) => row.fileId === fileId) ?? null),
    listOf: (_tx: unknown, studentId: string) =>
      Promise.resolve(
        this.withFile(this.rows.filter((row) => row.studentId === studentId)).sort(
          (a, b) => b.createdAt.getTime() - a.createdAt.getTime(),
        ),
      ),
    findOf: (_tx: unknown, studentId: string, id: string) =>
      Promise.resolve(
        this.withFile(this.rows.filter((row) => row.id === id && row.studentId === studentId))[0] ??
          null,
      ),
    delete: (_tx: unknown, id: string) => {
      this.rows = this.rows.filter((row) => row.id !== id);
      return Promise.resolve();
    },
  } as unknown as StudentFilesRepository;

  private withFile(rows: StudentFile[]) {
    return rows.flatMap((row) => {
      const file = this.filesOf().find((f) => f.id === row.fileId && f.deletedAt === null);
      return file ? [{ ...row, file }] : [];
    });
  }
}
