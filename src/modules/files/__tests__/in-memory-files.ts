import type { StoredFile } from '../../../generated/prisma/client.js';
import type { TransactionContext } from '../../../platform/database/index.js';
import type { ObjectStorage, StoredObject, UploadedPart } from '../../../platform/storage/index.js';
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

  /** Envios em partes abertos: uploadId → objeto e partes recebidas. */
  uploads = new Map<string, { key: string; contentType: string; parts: Map<number, Uint8Array> }>();
  aborted: string[] = [];

  createMultipartUpload(input: { key: string; contentType: string }): Promise<string> {
    const uploadId = `envio-${this.uploads.size + 1}`;
    this.uploads.set(uploadId, {
      key: input.key,
      contentType: input.contentType,
      parts: new Map(),
    });
    return Promise.resolve(uploadId);
  }

  presignUploadPart(input: {
    key: string;
    uploadId: string;
    partNumber: number;
    expiresInSeconds: number;
  }): Promise<string> {
    return Promise.resolve(
      `https://armazenamento.teste/${input.key}?uploadId=${input.uploadId}&partNumber=${input.partNumber}&expires=${input.expiresInSeconds}`,
    );
  }

  /** Simula o PUT do cliente na URL de uma parte. */
  putPart(uploadId: string, partNumber: number, bytes: Uint8Array): void {
    const upload = this.uploads.get(uploadId);
    if (!upload) throw new Error(`envio ${uploadId} não existe`);
    upload.parts.set(partNumber, bytes);
  }

  listParts(input: { key: string; uploadId: string }): Promise<UploadedPart[] | null> {
    const upload = this.uploads.get(input.uploadId);
    if (!upload) return Promise.resolve(null);
    return Promise.resolve(
      [...upload.parts]
        .sort(([a], [b]) => a - b)
        .map(([partNumber, bytes]) => ({
          partNumber,
          etag: `"etag-${partNumber}"`,
          sizeBytes: bytes.length,
        })),
    );
  }

  completeMultipartUpload(input: {
    key: string;
    uploadId: string;
    parts: UploadedPart[];
  }): Promise<void> {
    const upload = this.uploads.get(input.uploadId);
    if (!upload) return Promise.reject(new Error(`envio ${input.uploadId} não existe`));
    const chunks = input.parts.map((part) => upload.parts.get(part.partNumber) ?? new Uint8Array());
    const body = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
    let offset = 0;
    for (const chunk of chunks) {
      body.set(chunk, offset);
      offset += chunk.length;
    }
    this.put(input.key, body, upload.contentType);
    this.uploads.delete(input.uploadId);
    return Promise.resolve();
  }

  abortMultipartUpload(input: { key: string; uploadId: string }): Promise<void> {
    this.uploads.delete(input.uploadId);
    this.aborted.push(input.uploadId);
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
