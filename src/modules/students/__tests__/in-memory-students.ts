import {
  Prisma,
  type BodyMeasurement,
  type HealthDataAccess,
  type TrainerNote,
} from '../../../generated/prisma/client.js';
import type { TransactionContext } from '../../../platform/database/index.js';
import type { StoredAnamnesisVersion } from '../anamnesis.repository.js';
import type { NewBodyMeasurement } from '../body-measurements.repository.js';
import type { NewHealthDataAccess } from '../health-data-access.repository.js';
import type { NewTrainerNote } from '../trainer-notes.repository.js';

interface AnamnesisRow {
  id: string;
  studentId: string;
  versions: (StoredAnamnesisVersion & { id: string })[];
}

/** Tabelas de students em memória, com o mesmo contrato dos repositórios. */
export class InMemoryStudents {
  anamneses: AnamnesisRow[] = [];
  accesses: HealthDataAccess[] = [];
  measurements: BodyMeasurement[] = [];
  notes: TrainerNote[] = [];

  readonly trainerNotesRepository = {
    create: (_tx: TransactionContext, note: NewTrainerNote): Promise<TrainerNote> => {
      const row = { ...note, updatedAt: note.createdAt };
      this.notes.push(row);
      return Promise.resolve({ ...row });
    },
    list: (
      _tx: TransactionContext,
      owner: { trainerId: string; studentId: string },
      options: { after?: { createdAt: Date; id: string }; limit: number },
    ): Promise<TrainerNote[]> =>
      Promise.resolve(
        this.notes
          .filter((row) => row.trainerId === owner.trainerId && row.studentId === owner.studentId)
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1))
          .filter(
            (row) =>
              !options.after ||
              row.createdAt < options.after.createdAt ||
              (row.createdAt.getTime() === options.after.createdAt.getTime() &&
                row.id < options.after.id),
          )
          .slice(0, options.limit + 1),
      ),
    update: (
      _tx: TransactionContext,
      owner: { id: string; trainerId: string; studentId: string },
      content: string,
      now: Date,
    ): Promise<TrainerNote | null> => {
      const row = this.notes.find(
        (note) =>
          note.id === owner.id &&
          note.trainerId === owner.trainerId &&
          note.studentId === owner.studentId,
      );
      if (!row) return Promise.resolve(null);
      Object.assign(row, { content, updatedAt: now });
      return Promise.resolve({ ...row });
    },
    delete: (
      _tx: TransactionContext,
      owner: { id: string; trainerId: string; studentId: string },
    ): Promise<boolean> => {
      const before = this.notes.length;
      this.notes = this.notes.filter(
        (note) =>
          !(
            note.id === owner.id &&
            note.trainerId === owner.trainerId &&
            note.studentId === owner.studentId
          ),
      );
      return Promise.resolve(this.notes.length < before);
    },
  };

  readonly bodyMeasurementsRepository = {
    create: (_tx: TransactionContext, input: NewBodyMeasurement): Promise<BodyMeasurement> => {
      const decimal = (value: number | null) => (value === null ? null : new Prisma.Decimal(value));
      const row: BodyMeasurement = {
        ...input,
        weightKg: new Prisma.Decimal(input.weightKg),
        bodyFatPercent: decimal(input.bodyFatPercent),
        waistCm: decimal(input.waistCm),
        armCm: decimal(input.armCm),
        thighCm: decimal(input.thighCm),
      };
      this.measurements.push(row);
      return Promise.resolve(row);
    },
    list: (
      _tx: TransactionContext,
      studentId: string,
      options: { from?: Date; to?: Date; after?: { measuredAt: Date; id: string }; limit: number },
    ): Promise<BodyMeasurement[]> =>
      Promise.resolve(
        this.measurements
          .filter((row) => row.studentId === studentId)
          .filter((row) => !options.from || row.measuredAt >= options.from)
          .filter((row) => !options.to || row.measuredAt <= options.to)
          .sort((a, b) => b.measuredAt.getTime() - a.measuredAt.getTime() || (a.id < b.id ? 1 : -1))
          .filter(
            (row) =>
              !options.after ||
              row.measuredAt < options.after.measuredAt ||
              (row.measuredAt.getTime() === options.after.measuredAt.getTime() &&
                row.id < options.after.id),
          )
          .slice(0, options.limit + 1),
      ),
    findLatest: (_tx: TransactionContext, studentId: string) =>
      Promise.resolve(
        this.measurements
          .filter((row) => row.studentId === studentId)
          .sort((a, b) => b.measuredAt.getTime() - a.measuredAt.getTime())[0] ?? null,
      ),
    deleteOwned: (_tx: TransactionContext, id: string, studentId: string): Promise<boolean> => {
      const before = this.measurements.length;
      this.measurements = this.measurements.filter(
        (row) => !(row.id === id && row.studentId === studentId),
      );
      return Promise.resolve(this.measurements.length < before);
    },
  };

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
