import { FixedClock, SequentialIdGenerator } from '../../../platform/clock-and-ids/index.js';
import type { TransactionContext, UnitOfWork } from '../../../platform/database/index.js';
import type { AuthenticatedUser } from '../../../shared-kernel/auth/index.js';
import type { LinkingQueries } from '../../linking/index.js';
import { FilesService } from '../files.service.js';
import { FakeObjectStorage, InMemoryFiles, SAMPLE_BYTES } from './in-memory-files.js';

const NOW = new Date('2026-11-21T12:00:00Z');
const trainer: AuthenticatedUser = {
  id: '00000000-0000-7000-8000-00000000000a',
  role: 'TRAINER',
  sessionId: '00000000-0000-7000-8000-0000000000aa',
};
const student: AuthenticatedUser = {
  ...trainer,
  id: '00000000-0000-7000-8000-00000000000b',
  role: 'STUDENT',
};

function setup() {
  const db = new InMemoryFiles();
  const storage = new FakeObjectStorage();
  const uow = {
    run: <T>(work: (tx: TransactionContext) => Promise<T>) => work({} as TransactionContext),
  } as unknown as UnitOfWork;
  const ids = new SequentialIdGenerator(
    Array.from(
      { length: 20 },
      (_, i) => `00000000-0000-7000-8000-${String(i + 1).padStart(12, '0')}`,
    ),
  );
  /** Pares (treinador, aluno) com vínculo ativo. */
  const links = new Set<string>();
  const linking = {
    isTrainerOf: (trainerId: string, studentId: string) =>
      Promise.resolve(links.has(`${trainerId}:${studentId}`)),
  } as unknown as LinkingQueries;
  const service = new FilesService(uow, db.repository, linking, storage, new FixedClock(NOW), ids);
  return { db, storage, service, links };
}

const video = {
  purpose: 'EXERCISE_MEDIA',
  fileName: 'supino.mp4',
  contentType: 'video/mp4',
  sizeBytes: 12,
} as const;

describe('FilesService', () => {
  it('pede a URL de envio: arquivo pendente, chave sem o nome original e validade de 15 min', async () => {
    const { service, db } = setup();

    const target = await service.requestUpload(trainer, video);

    expect(target).toMatchObject({
      fileId: '00000000-0000-7000-8000-000000000001',
      headers: { 'Content-Type': 'video/mp4' },
      expiresAt: '2026-11-21T12:15:00.000Z',
    });
    expect(db.rows[0]).toMatchObject({
      status: 'PENDING',
      ownerId: trainer.id,
      storageKey: `exercise_media/${trainer.id}/${target.fileId}`,
      fileName: 'supino.mp4',
    });
  });

  it('recusa tipo fora da finalidade (415) e tamanho acima de 10 MB (413)', async () => {
    const { service, db } = setup();

    await expect(
      service.requestUpload(trainer, { ...video, contentType: 'application/pdf' }),
    ).rejects.toMatchObject({ code: 'UNSUPPORTED_MEDIA_TYPE' });
    await expect(
      service.requestUpload(trainer, { ...video, sizeBytes: 10 * 1024 * 1024 + 1 }),
    ).rejects.toMatchObject({ code: 'FILE_TOO_LARGE' });
    expect(db.rows).toEqual([]);
  });

  it('documento de aluno é só do treinador', async () => {
    const { service } = setup();
    const pdf = {
      purpose: 'STUDENT_DOCUMENT',
      fileName: 'a.pdf',
      contentType: 'application/pdf',
      sizeBytes: 16,
    } as const;

    await expect(service.requestUpload(student, pdf)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(service.requestUpload(trainer, pdf)).resolves.toBeDefined();
  });

  it('confirma o envio conferindo o tipo real e o tamanho; repetir devolve o mesmo', async () => {
    const { service, storage, db } = setup();
    const { fileId } = await service.requestUpload(trainer, video);
    storage.put(db.rows[0]!.storageKey, SAMPLE_BYTES.mp4);

    const ready = await service.complete(trainer, fileId);

    expect(ready).toMatchObject({
      id: fileId,
      status: 'READY',
      contentType: 'video/mp4',
      sizeBytes: SAMPLE_BYTES.mp4.length,
      completedAt: NOW.toISOString(),
    });
    await expect(service.complete(trainer, fileId)).resolves.toEqual(ready);
  });

  it('conteúdo que não é do tipo declarado é recusado (415) e apagado', async () => {
    const { service, storage, db } = setup();
    const { fileId } = await service.requestUpload(trainer, {
      ...video,
      contentType: 'image/png',
      fileName: 'foto.png',
    });
    const key = db.rows[0]!.storageKey;
    storage.put(key, SAMPLE_BYTES.exe);

    await expect(service.complete(trainer, fileId)).rejects.toMatchObject({
      code: 'UNSUPPORTED_MEDIA_TYPE',
    });
    expect(storage.deleted).toEqual([key]);
    expect(db.rows[0]!.status).toBe('PENDING');
  });

  it('aceita imagem enviada como outro tipo aceito da finalidade (o tipo real prevalece)', async () => {
    const { service, storage, db } = setup();
    const { fileId } = await service.requestUpload(trainer, {
      ...video,
      contentType: 'image/png',
      fileName: 'foto.png',
    });
    storage.put(db.rows[0]!.storageKey, SAMPLE_BYTES.jpeg);

    await expect(service.complete(trainer, fileId)).resolves.toMatchObject({
      contentType: 'image/jpeg',
    });
  });

  it('arquivo maior que o declarado é recusado (413)', async () => {
    const { service, storage, db } = setup();
    const { fileId } = await service.requestUpload(trainer, { ...video, sizeBytes: 4 });
    storage.put(db.rows[0]!.storageKey, SAMPLE_BYTES.mp4);

    await expect(service.complete(trainer, fileId)).rejects.toMatchObject({
      code: 'FILE_TOO_LARGE',
    });
  });

  it('sem os bytes no armazenamento, ou arquivo de outro usuário, responde 404', async () => {
    const { service } = setup();
    const { fileId } = await service.requestUpload(trainer, video);

    await expect(service.complete(trainer, fileId)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(service.complete(student, fileId)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  describe('download', () => {
    const otherTrainer: AuthenticatedUser = {
      ...trainer,
      id: '00000000-0000-7000-8000-00000000000c',
    };

    async function readyFile(owner: AuthenticatedUser) {
      const { service, storage, db, links } = setup();
      const { fileId } = await service.requestUpload(owner, video);
      storage.put(db.rows[0]!.storageKey, SAMPLE_BYTES.mp4);
      await service.complete(owner, fileId);
      return { service, links, fileId };
    }

    it('o dono recebe a URL assinada de leitura, válida por 5 min', async () => {
      const { service, fileId } = await readyFile(trainer);

      await expect(service.downloadUrl(trainer, fileId)).resolves.toEqual({
        url: expect.stringContaining('download') as string,
        expiresAt: '2026-11-21T12:05:00.000Z',
      });
    });

    it('aluno vinculado lê arquivo do treinador; sem vínculo, 404', async () => {
      const { service, links, fileId } = await readyFile(trainer);

      await expect(service.downloadUrl(student, fileId)).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
      links.add(`${trainer.id}:${student.id}`);
      await expect(service.downloadUrl(student, fileId)).resolves.toBeDefined();
    });

    it('treinador vinculado lê arquivo do aluno; outro treinador recebe 404', async () => {
      const { service, links, fileId } = await readyFile(student);
      links.add(`${trainer.id}:${student.id}`);

      await expect(service.downloadUrl(trainer, fileId)).resolves.toBeDefined();
      await expect(service.downloadUrl(otherTrainer, fileId)).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
    });

    it('arquivo ainda pendente não tem download', async () => {
      const { service } = setup();
      const { fileId } = await service.requestUpload(trainer, video);

      await expect(service.downloadUrl(trainer, fileId)).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
    });
  });
});
