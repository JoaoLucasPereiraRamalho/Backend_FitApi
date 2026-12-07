import type { AthleteVideo } from '../../../generated/prisma/client.js';
import type { UnitOfWork } from '../../../platform/database/index.js';
import { FixedClock } from '../../../platform/clock-and-ids/index.js';
import type { IdentityQueries } from '../../identity/index.js';
import { FakeObjectStorage } from '../../files/__tests__/in-memory-files.js';
import { VideoPartitionsJob } from '../video-partitions.job.js';
import { VideoUploadsCleanupJob } from '../video-uploads-cleanup.job.js';
import { VideosPersonalData } from '../videos-personal-data.js';
import type { VideosRepository } from '../videos.repository.js';
import { InMemoryVideos } from './in-memory-videos.js';

const NOW = new Date('2026-12-06T12:00:00Z');
const uow = { run: <T>(work: (tx: never) => Promise<T>) => work(undefined as never) };

function video(overrides: Partial<AthleteVideo>): AthleteVideo {
  return {
    id: '0193fa00-0000-7000-8000-000000000001',
    createdAt: NOW,
    studentId: 'aluno',
    trainerId: 'treinador',
    exerciseId: 'agachamento',
    note: null,
    contentType: 'video/mp4',
    sizeBytes: 1000,
    durationSeconds: 30,
    storageKey: 'videos/2026/12/aluno/v1.mp4',
    multipartUpload: null,
    status: 'PENDING_REVIEW',
    submittedAt: NOW,
    reviewedAt: null,
    feedback: null,
    updatedAt: NOW,
    ...overrides,
  };
}

function world() {
  const videos = new InMemoryVideos();
  const storage = new FakeObjectStorage();
  const repository: VideosRepository = videos.repository;
  return { videos, storage, repository };
}

describe('jobs e LGPD dos vídeos', () => {
  it('cria as partições do mês atual e dos três seguintes', async () => {
    const { videos, repository } = world();

    await new VideoPartitionsJob(
      uow as unknown as UnitOfWork,
      repository,
      new FixedClock(NOW),
    ).run();

    expect(videos.partitionRequests).toEqual([{ from: NOW, months: 4 }]);
  });

  it('descarta envios parados além do prazo, cancelando as partes no armazenamento', async () => {
    const { videos, storage, repository } = world();
    const identity = {
      getVideoSettings: () => Promise.resolve({ videoUploadExpiresHours: 24 }),
    } as unknown as IdentityQueries;
    videos.rows = [
      video({
        id: 'parado',
        status: 'UPLOADING',
        multipartUpload: 'envio-velho',
        updatedAt: new Date('2026-12-05T11:00:00Z'),
      }),
      video({
        id: 'recente',
        status: 'UPLOADING',
        multipartUpload: 'envio-novo',
        updatedAt: new Date('2026-12-06T10:00:00Z'),
      }),
      video({ id: 'enviado', updatedAt: new Date('2026-11-01T00:00:00Z') }),
    ];

    const removed = await new VideoUploadsCleanupJob(
      uow as unknown as UnitOfWork,
      repository,
      identity,
      storage,
      new FixedClock(NOW),
    ).run();

    expect(removed).toBe(1);
    expect(storage.aborted).toEqual(['envio-velho']);
    expect(videos.rows.map((row) => row.id)).toEqual(['recente', 'enviado']);
  });

  it('exclusão do aluno apaga arquivos e linhas; a do treinador só tira o comentário dele', async () => {
    const { videos, storage, repository } = world();
    const data = new VideosPersonalData(uow as unknown as UnitOfWork, repository, storage);
    videos.rows = [
      video({ id: 'v1', feedback: 'Desça mais.', status: 'REVIEWED' }),
      video({ id: 'v2', status: 'UPLOADING', multipartUpload: 'envio-2', storageKey: 'k2' }),
      video({ id: 'v3', studentId: 'outro', feedback: 'Boa.' }),
    ];

    expect(await data.collect({ id: 'aluno', role: 'STUDENT' })).toEqual([
      expect.objectContaining({ id: 'v1', comentarioDoTreinador: 'Desça mais.' }),
    ]);

    await data.erase({ id: 'treinador', role: 'TRAINER' });
    expect(videos.rows.map((row) => row.feedback)).toEqual([null, null, null]);

    await data.erase({ id: 'aluno', role: 'STUDENT' });
    expect(videos.rows.map((row) => row.id)).toEqual(['v3']);
    expect(storage.deleted).toEqual(['videos/2026/12/aluno/v1.mp4', 'k2']);
    expect(storage.aborted).toEqual(['envio-2']);
  });
});
