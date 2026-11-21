import 'dotenv/config';
import { BucketAlreadyOwnedByYou, CreateBucketCommand, S3Client } from '@aws-sdk/client-s3';
import { FilesRepository } from '../../src/modules/files/files.repository.js';
import { FilesService } from '../../src/modules/files/files.service.js';
import type { LinkingQueries } from '../../src/modules/linking/index.js';
import { SAMPLE_BYTES } from '../../src/modules/files/__tests__/in-memory-files.js';
import { FixedClock, UuidV7Generator } from '../../src/platform/clock-and-ids/index.js';
import { loadConfig } from '../../src/platform/config/index.js';
import { PrismaService, UnitOfWork } from '../../src/platform/database/index.js';
import { S3ObjectStorage } from '../../src/platform/storage/index.js';
import { FilesCleanup } from '../../src/modules/files/files-cleanup.js';

const NOW = new Date('2026-11-21T12:00:00Z');
const ids = new UuidV7Generator(new FixedClock(NOW));

/** Envio e confirmação contra o MinIO e o PostgreSQL de verdade. */
describe('arquivos (MinIO + PostgreSQL)', () => {
  const config = loadConfig(process.env);
  let prisma: PrismaService;
  let storage: S3ObjectStorage;
  let service: FilesService;
  const ownerId = ids.next();
  const owner = { id: ownerId, role: 'TRAINER' as const, sessionId: ids.next() };

  /** O PUT que o cliente faria na URL assinada. */
  const put = (url: string, contentType: string, bytes: Uint8Array) =>
    fetch(url, { method: 'PUT', headers: { 'Content-Type': contentType }, body: bytes });

  beforeAll(async () => {
    const s3 = new S3Client({
      endpoint: config.storage.endpoint,
      region: config.storage.region,
      forcePathStyle: config.storage.forcePathStyle,
      credentials: {
        accessKeyId: config.storage.accessKeyId,
        secretAccessKey: config.storage.secretAccessKey,
      },
    });
    await s3.send(new CreateBucketCommand({ Bucket: config.storage.bucket })).catch((error) => {
      if (!(error instanceof BucketAlreadyOwnedByYou)) throw error;
    });
    storage = new S3ObjectStorage(config.storage, s3);
    prisma = new PrismaService(config);
    await prisma.onModuleInit();
    await prisma.user.create({
      data: {
        id: ownerId,
        name: 'Treinador arquivos',
        email: `${ownerId}@teste.local`,
        role: 'TRAINER',
        timezone: 'America/Sao_Paulo',
        createdAt: NOW,
        updatedAt: NOW,
      },
    });
    service = new FilesService(
      new UnitOfWork(prisma),
      new FilesRepository(),
      { isTrainerOf: () => Promise.resolve(false) } as unknown as LinkingQueries,
      storage,
      new FixedClock(NOW),
      ids,
    );
  });

  afterAll(async () => {
    const rows = await prisma.storedFile.findMany({ where: { ownerId } });
    await Promise.all(rows.map((row) => storage.delete(row.storageKey)));
    await prisma.storedFile.deleteMany({ where: { ownerId } });
    await prisma.user.delete({ where: { id: ownerId } });
    await prisma.onModuleDestroy();
  });

  it('envia pela URL assinada e confirma: READY com tipo e tamanho reais', async () => {
    const target = await service.requestUpload(owner, {
      purpose: 'EXERCISE_MEDIA',
      fileName: 'supino.png',
      contentType: 'image/png',
      sizeBytes: SAMPLE_BYTES.png.length,
    });

    expect((await put(target.uploadUrl, 'image/png', SAMPLE_BYTES.png)).ok).toBe(true);
    const ready = await service.complete(owner, target.fileId);

    expect(ready).toMatchObject({ status: 'READY', contentType: 'image/png' });
    expect(await prisma.storedFile.findUnique({ where: { id: target.fileId } })).toMatchObject({
      status: 'READY',
      sizeBytes: SAMPLE_BYTES.png.length,
    });
  });

  it('a assinatura não aceita tamanho diferente do declarado', async () => {
    const target = await service.requestUpload(owner, {
      purpose: 'EXERCISE_MEDIA',
      fileName: 'grande.png',
      contentType: 'image/png',
      sizeBytes: 4,
    });

    expect((await put(target.uploadUrl, 'image/png', SAMPLE_BYTES.png)).ok).toBe(false);
  });

  it('recusa conteúdo que não é do tipo aceito e apaga o objeto', async () => {
    const target = await service.requestUpload(owner, {
      purpose: 'EXERCISE_MEDIA',
      fileName: 'foto.jpg',
      contentType: 'image/jpeg',
      sizeBytes: SAMPLE_BYTES.exe.length,
    });
    await put(target.uploadUrl, 'image/jpeg', SAMPLE_BYTES.exe);
    const row = await prisma.storedFile.findUniqueOrThrow({ where: { id: target.fileId } });

    await expect(service.complete(owner, target.fileId)).rejects.toMatchObject({
      code: 'UNSUPPORTED_MEDIA_TYPE',
    });
    expect(await storage.head(row.storageKey)).toBeNull();
  });

  it('a limpeza remove do MinIO e do banco o envio pendente há mais de 24 h', async () => {
    const target = await service.requestUpload(owner, {
      purpose: 'EXERCISE_MEDIA',
      fileName: 'esquecido.png',
      contentType: 'image/png',
      sizeBytes: SAMPLE_BYTES.png.length,
    });
    await put(target.uploadUrl, 'image/png', SAMPLE_BYTES.png);
    const row = await prisma.storedFile.findUniqueOrThrow({ where: { id: target.fileId } });
    const later = new FixedClock(new Date(NOW.getTime() + 25 * 3_600_000));
    const cleanup = new FilesCleanup(new UnitOfWork(prisma), new FilesRepository(), storage, later);

    expect(await cleanup.removeAbandonedUploads()).toBeGreaterThanOrEqual(1);
    expect(await prisma.storedFile.findUnique({ where: { id: target.fileId } })).toBeNull();
    expect(await storage.head(row.storageKey)).toBeNull();
    expect(
      await prisma.storedFile.count({ where: { ownerId, status: 'READY' } }),
    ).toBeGreaterThanOrEqual(1);
  });
});
