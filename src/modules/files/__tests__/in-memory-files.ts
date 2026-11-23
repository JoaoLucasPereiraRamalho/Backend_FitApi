import type { StoredFile } from '../../../generated/prisma/client.js';
import type { TransactionContext } from '../../../platform/database/index.js';
import type { ObjectStorage, StoredObject } from '../../../platform/storage/index.js';
import type { NewFile } from '../files.repository.js';

/** Tabela `files` em memória, com o mesmo contrato do FilesRepository. */
export class InMemoryFiles {
  rows: StoredFile[] = [];

  readonly repository = {
    create: (_tx: TransactionContext, file: NewFile): Promise<StoredFile> => {
      const row: StoredFile = { ...file, status: 'PENDING', completedAt: null, deletedAt: null };
      this.rows.push(row);
      return Promise.resolve({ ...row });
    },
    findOwned: (_tx: TransactionContext, id: string, ownerId: string) =>
      Promise.resolve(this.find((row) => row.id === id && row.ownerId === ownerId)),
    findReadyByIds: (_tx: TransactionContext, ids: string[]) =>
      Promise.resolve(
        this.rows
          .filter((row) => ids.includes(row.id) && row.status === 'READY' && !row.deletedAt)
          .map((row) => ({ ...row })),
      ),
    findById: (_tx: TransactionContext, id: string) =>
      Promise.resolve(this.find((row) => row.id === id)),
    markReady: (
      _tx: TransactionContext,
      id: string,
      facts: { contentType: string; sizeBytes: number; completedAt: Date },
    ): Promise<StoredFile | null> => {
      const row = this.rows.find((file) => file.id === id && file.status === 'PENDING');
      if (!row) return Promise.resolve(null);
      Object.assign(row, { status: 'READY', ...facts });
      return Promise.resolve({ ...row });
    },
    listPendingCreatedBefore: (_tx: TransactionContext, before: Date, limit: number) =>
      Promise.resolve(
        this.rows
          .filter((row) => row.status === 'PENDING' && row.createdAt < before)
          .slice(0, limit)
          .map((row) => ({ ...row })),
      ),
    deleteMany: (_tx: TransactionContext, ids: string[]): Promise<number> => {
      const before = this.rows.length;
      this.rows = this.rows.filter((row) => !ids.includes(row.id));
      return Promise.resolve(before - this.rows.length);
    },
    markDeleted: (_tx: TransactionContext, id: string, at: Date): Promise<void> => {
      const row = this.rows.find((item) => item.id === id && item.deletedAt === null);
      if (row) row.deletedAt = at;
      return Promise.resolve();
    },
  };

  private find(predicate: (row: StoredFile) => boolean): StoredFile | null {
    const row = this.rows.find((file) => file.deletedAt === null && predicate(file));
    return row ? { ...row } : null;
  }
}

/** Armazenamento falso: guarda os bytes "enviados" e registra o que foi apagado. */
export class FakeObjectStorage implements ObjectStorage {
  objects = new Map<string, { bytes: Uint8Array; contentType: string }>();
  deleted: string[] = [];

  /** Simula o PUT do cliente na URL assinada. */
  put(key: string, bytes: Uint8Array, contentType = 'application/octet-stream'): void {
    this.objects.set(key, { bytes, contentType });
  }

  putObject(input: { key: string; body: Uint8Array; contentType: string }): Promise<void> {
    this.put(input.key, input.body, input.contentType);
    return Promise.resolve();
  }

  presignUpload(input: { key: string; contentType: string; expiresInSeconds: number }) {
    return Promise.resolve({
      url: `https://armazenamento.teste/${input.key}?expires=${input.expiresInSeconds}`,
      headers: { 'Content-Type': input.contentType },
    });
  }

  presignDownload(input: { key: string; expiresInSeconds: number }) {
    return Promise.resolve(
      `https://armazenamento.teste/${input.key}?download&expires=${input.expiresInSeconds}`,
    );
  }

  head(key: string): Promise<StoredObject | null> {
    const object = this.objects.get(key);
    return Promise.resolve(
      object ? { sizeBytes: object.bytes.length, contentType: object.contentType } : null,
    );
  }

  readStart(key: string, length: number): Promise<Uint8Array> {
    return Promise.resolve(this.objects.get(key)?.bytes.slice(0, length) ?? new Uint8Array());
  }

  delete(key: string): Promise<void> {
    this.objects.delete(key);
    this.deleted.push(key);
    return Promise.resolve();
  }
}

/** Começos de arquivo reais o bastante para a checagem por assinatura. */
export const SAMPLE_BYTES = {
  jpeg: Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1]),
  png: Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d]),
  mp4: Uint8Array.from([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32]),
  pdf: new TextEncoder().encode('%PDF-1.7\n%âãÏÓ\n'),
  exe: Uint8Array.from([0x4d, 0x5a, 0x90, 0, 3, 0, 0, 0, 4, 0, 0, 0]),
};
