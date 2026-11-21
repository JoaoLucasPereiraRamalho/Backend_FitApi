import type { StoredFile } from '../../../generated/prisma/client.js';
import { FixedClock } from '../../../platform/clock-and-ids/index.js';
import type { TransactionContext, UnitOfWork } from '../../../platform/database/index.js';
import { FilesCleanup } from '../files-cleanup.js';
import { FakeObjectStorage, InMemoryFiles } from './in-memory-files.js';

const NOW = new Date('2026-11-21T12:00:00Z');
const hoursAgo = (hours: number) => new Date(NOW.getTime() - hours * 3_600_000);

function file(id: string, status: StoredFile['status'], createdAt: Date): StoredFile {
  return {
    id,
    ownerId: '00000000-0000-7000-8000-00000000000a',
    purpose: 'EXERCISE_MEDIA',
    status,
    storageKey: `exercise_media/dono/${id}`,
    fileName: `${id}.mp4`,
    contentType: 'video/mp4',
    sizeBytes: 10,
    createdAt,
    completedAt: status === 'READY' ? createdAt : null,
    deletedAt: null,
  };
}

describe('FilesCleanup', () => {
  it('remove só os pendentes com mais de 24 h, do armazenamento e do banco', async () => {
    const db = new InMemoryFiles();
    const storage = new FakeObjectStorage();
    db.rows = [
      file('velho', 'PENDING', hoursAgo(25)),
      file('recente', 'PENDING', hoursAgo(2)),
      file('pronto', 'READY', hoursAgo(72)),
    ];
    const uow = {
      run: <T>(work: (tx: TransactionContext) => Promise<T>) => work({} as TransactionContext),
    } as unknown as UnitOfWork;
    const cleanup = new FilesCleanup(uow, db.repository, storage, new FixedClock(NOW));

    expect(await cleanup.removeAbandonedUploads()).toBe(1);
    expect(db.rows.map((row) => row.id)).toEqual(['recente', 'pronto']);
    expect(storage.deleted).toEqual(['exercise_media/dono/velho']);
    expect(await cleanup.removeAbandonedUploads()).toBe(0);
  });
});
