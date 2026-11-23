import { Inject, Injectable } from '@nestjs/common';
import {
  CLOCK,
  ID_GENERATOR,
  type Clock,
  type IdGenerator,
} from '../../platform/clock-and-ids/index.js';
import { UnitOfWork } from '../../platform/database/index.js';
import { OBJECT_STORAGE, type ObjectStorage } from '../../platform/storage/index.js';
import type { AuthenticatedUser } from '../../shared-kernel/auth/index.js';
import { NotFoundError, ValidationError } from '../../shared-kernel/errors/index.js';
import { LinkingQueries } from '../linking/index.js';
import { HEALTH_READ_LOG, type HealthReadLog } from './files.ports.js';
import { FilesRepository } from './files.repository.js';
import type { AttachStudentFileInput } from './schemas/student-files.schema.js';
import { StudentFilesRepository, type StudentFileRow } from './student-files.repository.js';

const DOWNLOAD_URL_TTL_SECONDS = 5 * 60;

export interface StudentFileView {
  id: string;
  title: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  uploadedAt: string;
}

const toView = (row: StudentFileRow): StudentFileView => ({
  id: row.id,
  title: row.title,
  fileName: row.file.fileName,
  contentType: row.file.contentType,
  sizeBytes: row.file.sizeBytes,
  uploadedAt: row.createdAt.toISOString(),
});

/**
 * Arquivos que o aluno envia (exames, fotos), visíveis ao treinador com vínculo ativo. São dado de
 * saúde: toda leitura do treinador (lista e download) entra no registro de acessos do aluno.
 */
@Injectable()
export class StudentFilesService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly studentFiles: StudentFilesRepository,
    private readonly files: FilesRepository,
    private readonly linking: LinkingQueries,
    @Inject(HEALTH_READ_LOG) private readonly audit: HealthReadLog,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(ID_GENERATOR) private readonly ids: IdGenerator,
  ) {}

  /** POST /me/attachments: o arquivo precisa estar pronto, ser do aluno e enviado como STUDENT_UPLOAD. */
  attach(student: AuthenticatedUser, input: AttachStudentFileInput): Promise<StudentFileView> {
    return this.uow.run(async (tx) => {
      const file = await this.files.findOwned(tx, input.fileId, student.id);
      if (!file || file.status !== 'READY' || file.purpose !== 'STUDENT_UPLOAD') {
        throw new ValidationError([
          { field: 'fileId', rule: 'file', message: 'Envie o arquivo antes de anexar.' },
        ]);
      }
      if (await this.studentFiles.findByFile(tx, file.id)) {
        throw new ValidationError([
          { field: 'fileId', rule: 'unique', message: 'Este arquivo já foi anexado.' },
        ]);
      }
      const row = await this.studentFiles.create(tx, {
        id: this.ids.next(),
        fileId: file.id,
        studentId: student.id,
        title: input.title,
        createdAt: this.clock.now(),
      });
      return toView({ ...row, file });
    });
  }

  async listMine(student: AuthenticatedUser): Promise<StudentFileView[]> {
    return (await this.uow.run((tx) => this.studentFiles.listOf(tx, student.id))).map(toView);
  }

  async removeMine(student: AuthenticatedUser, id: string): Promise<void> {
    await this.uow.run(async (tx) => {
      const row = await this.studentFiles.findOf(tx, student.id, id);
      if (!row) throw new NotFoundError('Arquivo não encontrado.');
      await this.studentFiles.delete(tx, row.id);
      await this.files.markDeleted(tx, row.fileId, this.clock.now());
    });
  }

  async downloadMine(student: AuthenticatedUser, id: string) {
    const row = await this.uow.run((tx) => this.studentFiles.findOf(tx, student.id, id));
    if (!row) throw new NotFoundError('Arquivo não encontrado.');
    return this.signed(row);
  }

  /** GET /students/:id/attachments. Sem vínculo ativo é 404; com vínculo, a leitura é registrada. */
  async listForTrainer(trainer: AuthenticatedUser, studentId: string): Promise<StudentFileView[]> {
    await this.linking.assertTrainerOwnsStudent(trainer.id, studentId);
    return this.uow.run(async (tx) => {
      const rows = await this.studentFiles.listOf(tx, studentId);
      for (const row of rows) {
        await this.audit.recordRead(tx, { studentId, readerId: trainer.id, resourceId: row.id });
      }
      return rows.map(toView);
    });
  }

  async downloadForTrainer(trainer: AuthenticatedUser, studentId: string, id: string) {
    await this.linking.assertTrainerOwnsStudent(trainer.id, studentId);
    const row = await this.uow.run(async (tx) => {
      const found = await this.studentFiles.findOf(tx, studentId, id);
      if (!found) throw new NotFoundError('Arquivo não encontrado.');
      await this.audit.recordRead(tx, { studentId, readerId: trainer.id, resourceId: found.id });
      return found;
    });
    return this.signed(row);
  }

  private async signed(row: StudentFileRow): Promise<{ url: string; expiresAt: string }> {
    const url = await this.storage.presignDownload({
      key: row.file.storageKey,
      expiresInSeconds: DOWNLOAD_URL_TTL_SECONDS,
      fileName: row.file.fileName,
    });
    return {
      url,
      expiresAt: new Date(
        this.clock.now().getTime() + DOWNLOAD_URL_TTL_SECONDS * 1000,
      ).toISOString(),
    };
  }
}
