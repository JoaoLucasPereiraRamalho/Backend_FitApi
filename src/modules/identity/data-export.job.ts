import { Inject, Injectable, Optional } from '@nestjs/common';
import { z } from 'zod';
import { CLOCK, type Clock } from '../../platform/clock-and-ids/index.js';
import { APP_CONFIG, type AppConfig } from '../../platform/config/index.js';
import { UnitOfWork } from '../../platform/database/index.js';
import { MAILER, type Mailer } from '../../platform/mail/index.js';
import type { OutboxHandler } from '../../platform/outbox/index.js';
import type { JobSender, QueuedJob } from '../../platform/queue/index.js';
import { OBJECT_STORAGE, type ObjectStorage } from '../../platform/storage/index.js';
import { dataExportReadyMessage } from './account-emails.js';
import { DataExportsRepository } from './data-exports.repository.js';
import { IdentityPersonalData } from './identity-personal-data.js';
import {
  DATA_EXPORT_QUEUE,
  DATA_EXPORT_REQUESTED,
  PERSONAL_DATA_SOURCES,
  type PersonalDataSource,
} from './personal-data.js';
import { SystemSettingsRepository } from './system-settings.repository.js';
import { UsersRepository } from './users.repository.js';

const DAY_MS = 86_400_000;
const data = z.object({ exportId: z.uuid() });

/**
 * Monta o arquivo da exportação no worker: uma seção por módulo, JSON legível, gravado no
 * armazenamento e avisado por e-mail. Idempotente: pedido que já não está PENDING é ignorado.
 */
@Injectable()
export class DataExportJob implements QueuedJob {
  readonly name = DATA_EXPORT_QUEUE;
  readonly retryLimit = 3;
  readonly retryDelaySeconds = 60;

  constructor(
    private readonly uow: UnitOfWork,
    private readonly exports: DataExportsRepository,
    private readonly users: UsersRepository,
    private readonly settings: SystemSettingsRepository,
    private readonly account: IdentityPersonalData,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
    @Inject(MAILER) private readonly mailer: Mailer,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(CLOCK) private readonly clock: Clock,
    // Só o worker liga as seções dos outros módulos; na API o job não roda.
    @Optional()
    @Inject(PERSONAL_DATA_SOURCES)
    private readonly sources: PersonalDataSource[] = [],
  ) {}

  async run(payload: unknown): Promise<void> {
    const { exportId } = data.parse(payload);
    const request = await this.uow.run((tx) => this.exports.findById(tx, exportId));
    if (!request || request.status !== 'PENDING') return;
    const user = await this.uow.run((tx) => this.users.findById(tx, request.userId));
    if (!user || user.deletedAt) return;

    const subject = { id: user.id, role: user.role };
    const sections: Record<string, unknown> = {};
    for (const source of [this.account, ...this.sources]) {
      sections[source.section] = await source.collect(subject);
    }
    const now = this.clock.now();
    const document = {
      formato: 'fittrack-dados-pessoais',
      versao: 1,
      geradoEm: now.toISOString(),
      pedidoEm: request.requestedAt.toISOString(),
      ...sections,
    };
    const body = new TextEncoder().encode(JSON.stringify(document, null, 2));
    const fileKey = `exports/${user.id}/${request.id}.json`;
    await this.storage.putObject({ key: fileKey, body, contentType: 'application/json' });

    const expiresAt = await this.uow.run(async (tx) => {
      const days = await this.settings.getPositiveInt(tx, 'dataExportRetentionDays');
      const until = new Date(now.getTime() + days * DAY_MS);
      await this.exports.markReady(tx, {
        id: request.id,
        fileKey,
        sizeBytes: body.byteLength,
        completedAt: now,
        expiresAt: until,
      });
      return until;
    });
    // Depois de marcar pronto: uma nova tentativa do job não manda o e-mail duas vezes.
    await this.mailer.send(
      dataExportReadyMessage(user, user.role, this.config.webAppUrl, expiresAt),
    );
  }
}

/** DataExportRequested → job no worker, um por pedido. */
export function exportOnRequest(sender: JobSender): OutboxHandler {
  return {
    eventType: DATA_EXPORT_REQUESTED,
    async handle(event) {
      const { exportId } = data.parse(event.payload);
      await sender.send(DATA_EXPORT_QUEUE, { exportId }, { singletonKey: exportId });
    },
  };
}
