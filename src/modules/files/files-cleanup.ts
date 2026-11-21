import { Inject, Injectable, Logger } from '@nestjs/common';
import { CLOCK, type Clock } from '../../platform/clock-and-ids/index.js';
import { UnitOfWork } from '../../platform/database/index.js';
import { OBJECT_STORAGE, type ObjectStorage } from '../../platform/storage/index.js';
import { FilesRepository } from './files.repository.js';

/**
 * Envio não confirmado em 24 h foi abandonado (o cliente desistiu ou o arquivo foi recusado).
 * É prazo técnico de retenção, não regra de negócio, por isso não vem de system_settings.
 */
export const ABANDONED_UPLOAD_HOURS = 24;
const BATCH_SIZE = 100;

/** Remove do armazenamento e do banco os arquivos que nunca foram confirmados. */
@Injectable()
export class FilesCleanup {
  private readonly logger = new Logger(FilesCleanup.name);

  constructor(
    private readonly uow: UnitOfWork,
    private readonly files: FilesRepository,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** Rodar de novo não muda nada: só sobra o que ainda não venceu. Devolve quantos removeu. */
  async removeAbandonedUploads(): Promise<number> {
    const before = new Date(this.clock.now().getTime() - ABANDONED_UPLOAD_HOURS * 3_600_000);
    let removed = 0;
    for (;;) {
      const batch = await this.uow.run((tx) =>
        this.files.listPendingCreatedBefore(tx, before, BATCH_SIZE),
      );
      if (batch.length === 0) break;
      // Objeto primeiro: se a remoção da linha falhar, a próxima execução tenta de novo.
      for (const file of batch) await this.storage.delete(file.storageKey);
      removed += await this.uow.run((tx) =>
        this.files.deleteMany(
          tx,
          batch.map((file) => file.id),
        ),
      );
      if (batch.length < BATCH_SIZE) break;
    }
    if (removed > 0) this.logger.log(`${removed} envio(s) abandonado(s) removido(s)`);
    return removed;
  }
}
