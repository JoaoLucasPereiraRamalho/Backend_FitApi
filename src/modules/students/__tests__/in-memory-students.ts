import type { HealthDataAccess, Prisma } from '../../../generated/prisma/client.js';
import type { TransactionContext } from '../../../platform/database/index.js';
import type { StoredAnamnesisVersion } from '../anamnesis.repository.js';
import type { NewHealthDataAccess } from '../health-data-access.repository.js';

interface AnamnesisRow {
  id: string;
  studentId: string;
  versions: (StoredAnamnesisVersion & { id: string })[];
}

/** Tabelas de students em memória, com o mesmo contrato dos repositórios. */
export class InMemoryStudents {
  anamneses: AnamnesisRow[] = [];
  accesses: HealthDataAccess[] = [];

  readonly healthDataAccessRepository = {
    record: (_tx: TransactionContext, entry: NewHealthDataAccess): Promise<void> => {
      this.accesses.push({ ...entry });
      return Promise.resolve();
    },
    listForStudent: (
      _tx: TransactionContext,
      studentId: string,
      options: { after?: { readAt: Date; id: string }; limit: number },
    ): Promise<HealthDataAccess[]> =>
      Promise.resolve(
        this.accesses
          .filter((row) => row.studentId === studentId)
          .sort((a, b) => b.readAt.getTime() - a.readAt.getTime() || (a.id < b.id ? 1 : -1))
          .filter(
            (row) =>
              !options.after ||
              row.readAt < options.after.readAt ||
              (row.readAt.getTime() === options.after.readAt.getTime() &&
                row.id < options.after.id),
          )
          .slice(0, options.limit + 1),
      ),
  };

  readonly anamnesisRepository = {
    findCurrent: (_tx: TransactionContext, studentId: string) => {
      const row = this.anamneses.find((item) => item.studentId === studentId);
      const last = row?.versions.at(-1);
      return Promise.resolve(last ? { ...last } : null);
    },
    addVersion: (
      _tx: TransactionContext,
      input: {
        anamnesisId: string;
        versionId: string;
        studentId: string;
        authorId: string;
        content: Prisma.InputJsonValue;
        now: Date;
      },
    ): Promise<StoredAnamnesisVersion> => {
      let row = this.anamneses.find((item) => item.studentId === input.studentId);
      if (!row) {
        row = { id: input.anamnesisId, studentId: input.studentId, versions: [] };
        this.anamneses.push(row);
      }
      const version = {
        id: input.versionId,
        number: row.versions.length + 1,
        content: structuredClone(input.content) as Prisma.JsonValue,
        authorId: input.authorId,
        createdAt: input.now,
      };
      row.versions.push(version);
      return Promise.resolve({ ...version });
    },
  };
}
