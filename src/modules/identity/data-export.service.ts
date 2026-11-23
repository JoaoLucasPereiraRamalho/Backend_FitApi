import { Inject, Injectable } from '@nestjs/common';
import type { DataExport } from '../../generated/prisma/client.js';
import {
  CLOCK,
  ID_GENERATOR,
  type Clock,
  type IdGenerator,
} from '../../platform/clock-and-ids/index.js';
import { UnitOfWork } from '../../platform/database/index.js';
import { OutboxWriter } from '../../platform/outbox/index.js';
import { OBJECT_STORAGE, type ObjectStorage } from '../../platform/storage/index.js';
import type { AuthenticatedUser } from '../../shared-kernel/auth/index.js';
import { NotFoundError, ValidationError } from '../../shared-kernel/errors/index.js';
import { DataExportsRepository } from './data-exports.repository.js';
import { DataExportTooSoonError } from './identity.errors.js';
import { PasswordHasher } from './password-hasher.js';
import { DATA_EXPORT_REQUESTED } from './personal-data.js';
import type { RequestDataExportInput } from './schemas/data-export.schema.js';
import { SystemSettingsRepository } from './system-settings.repository.js';
import { UsersRepository } from './users.repository.js';

const HOUR_MS = 3_600_000;
/** O link de download é curto; o arquivo continua disponível até expiresAt. */
export const DOWNLOAD_URL_TTL_SECONDS = 15 * 60;
/** Pedido parado há mais que isso (job que falhou de vez) não segura o próximo. */
const STALE_PENDING_MS = HOUR_MS;

export interface DataExportView {
  id: string;
  status: 'PENDING' | 'READY' | 'EXPIRED' | 'FAILED';
  requestedAt: string;
  completedAt: string | null;
  expiresAt: string | null;
  downloadUrl: string | null;
  sizeBytes: number | null;
}

/**
 * Pedido e acompanhamento da exportação (POST/GET /me/data-export). O pedido só grava a linha e o
 * evento; o arquivo é montado no worker (DataExportJob), fora da requisição.
 */
@Injectable()
export class DataExportService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly exports: DataExportsRepository,
    private readonly users: UsersRepository,
    private readonly settings: SystemSettingsRepository,
    private readonly hasher: PasswordHasher,
    private readonly outbox: OutboxWriter,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(ID_GENERATOR) private readonly ids: IdGenerator,
  ) {}

  async request(user: AuthenticatedUser, input: RequestDataExportInput): Promise<DataExportView> {
    const account = await this.uow.run((tx) => this.users.findById(tx, user.id));
    if (!account || account.deletedAt) throw new NotFoundError();
    // Senha conferida fora da transação: o Argon2id leva dezenas de ms.
    if (
      !account.passwordHash ||
      !(await this.hasher.verify(input.password, account.passwordHash))
    ) {
      throw new ValidationError([
        { field: 'password', rule: 'password', message: 'Senha incorreta.' },
      ]);
    }
    const now = this.clock.now();
    return this.uow.run(async (tx) => {
      const cooldownHours = await this.settings.getPositiveInt(tx, 'dataExportCooldownHours');
      const latest = await this.exports.latestOf(tx, user.id);
      if (latest && this.holdsNext(latest, now)) {
        const nextAt = latest.requestedAt.getTime() + cooldownHours * HOUR_MS;
        if (nextAt > now.getTime()) {
          throw new DataExportTooSoonError(Math.ceil((nextAt - now.getTime()) / 1000));
        }
      }
      const id = this.ids.next();
      await this.exports.create(tx, { id, userId: user.id, requestedAt: now });
      await this.outbox.append(tx, {
        type: DATA_EXPORT_REQUESTED,
        payload: { exportId: id, userId: user.id },
      });
      return this.view({
        id,
        userId: user.id,
        status: 'PENDING',
        requestedAt: now,
        completedAt: null,
        fileKey: null,
        sizeBytes: null,
        expiresAt: null,
      });
    });
  }

  async latest(user: AuthenticatedUser): Promise<DataExportView | null> {
    const latest = await this.uow.run((tx) => this.exports.latestOf(tx, user.id));
    return latest ? this.view(latest) : null;
  }

  private holdsNext(latest: DataExport, now: Date): boolean {
    if (latest.status === 'READY') return true;
    return (
      latest.status === 'PENDING' && now.getTime() - latest.requestedAt.getTime() < STALE_PENDING_MS
    );
  }

  private async view(row: DataExport): Promise<DataExportView> {
    const now = this.clock.now();
    const expired = row.status === 'READY' && row.expiresAt !== null && row.expiresAt <= now;
    const downloadUrl =
      row.status === 'READY' && !expired && row.fileKey
        ? await this.storage.presignDownload({
            key: row.fileKey,
            expiresInSeconds: DOWNLOAD_URL_TTL_SECONDS,
            fileName: `fittrack-meus-dados-${row.requestedAt.toISOString().slice(0, 10)}.json`,
          })
        : null;
    return {
      id: row.id,
      status: expired ? 'EXPIRED' : row.status,
      requestedAt: row.requestedAt.toISOString(),
      completedAt: row.completedAt?.toISOString() ?? null,
      expiresAt: row.expiresAt?.toISOString() ?? null,
      downloadUrl,
      sizeBytes: row.sizeBytes,
    };
  }
}
