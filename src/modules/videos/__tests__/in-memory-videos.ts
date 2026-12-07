import type { AthleteVideo } from '../../../generated/prisma/client.js';
import type { TransactionContext } from '../../../platform/database/index.js';
import type { NewVideo, VideoListFilter } from '../videos.repository.js';

/** Tabela athlete_videos em memória, com o mesmo contrato do repositório (sem partições). */
export class InMemoryVideos {
  rows: AthleteVideo[] = [];
  /** Meses pedidos ao ensurePartitions, para o teste do job. */
  partitionRequests: { from: Date; months: number }[] = [];

  private same(a: Pick<AthleteVideo, 'id'>, b: Pick<AthleteVideo, 'id'>) {
    return a.id === b.id;
  }

  readonly repository = {
    create: (_tx: TransactionContext, video: NewVideo): Promise<AthleteVideo> => {
      const row: AthleteVideo = {
        ...video,
        status: 'UPLOADING',
        submittedAt: null,
        reviewedAt: null,
        feedback: null,
        updatedAt: video.createdAt,
      };
      this.rows.push(row);
      return Promise.resolve({ ...row });
    },
    findById: (_tx: TransactionContext, id: string): Promise<AthleteVideo | null> => {
      const row = this.rows.find((video) => video.id === id);
      return Promise.resolve(row ? { ...row } : null);
    },
    list: (_tx: TransactionContext, filter: VideoListFilter): Promise<AthleteVideo[]> => {
      const rows = this.rows
        .filter((video) => !filter.studentId || video.studentId === filter.studentId)
        .filter(
          (video) =>
            !filter.trainer ||
            (video.trainerId === filter.trainer.id &&
              filter.trainer.studentIds.includes(video.studentId)),
        )
        .filter((video) => !filter.exerciseId || video.exerciseId === filter.exerciseId)
        .filter((video) =>
          filter.status
            ? video.status === filter.status
            : !filter.excludeUploading || video.status !== 'UPLOADING',
        )
        .filter(
          (video) =>
            !filter.createdAt ||
            (video.createdAt >= filter.createdAt.gte && video.createdAt < filter.createdAt.lt),
        )
        .filter((video) => {
          if (!filter.after) return true;
          const at = video.createdAt.getTime();
          const after = filter.after.createdAt.getTime();
          return at < after || (at === after && video.id < filter.after.id);
        })
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1));
      return Promise.resolve(rows.slice(0, filter.limit + 1).map((row) => ({ ...row })));
    },
    createdSince: (_tx: TransactionContext, studentId: string, since: Date): Promise<Date[]> =>
      Promise.resolve(
        this.rows
          .filter((video) => video.studentId === studentId && video.createdAt >= since)
          .map((video) => video.createdAt)
          .sort((a, b) => a.getTime() - b.getTime()),
      ),
    pendingCount: (
      _tx: TransactionContext,
      trainerId: string,
      studentIds: string[],
    ): Promise<number> =>
      Promise.resolve(
        this.rows.filter(
          (video) =>
            video.trainerId === trainerId &&
            studentIds.includes(video.studentId) &&
            video.status === 'PENDING_REVIEW',
        ).length,
      ),
    markSubmitted: (
      _tx: TransactionContext,
      video: AthleteVideo,
      sizeBytes: number,
      now: Date,
    ): Promise<AthleteVideo> =>
      this.update(video, {
        status: 'PENDING_REVIEW',
        multipartUpload: null,
        sizeBytes,
        submittedAt: now,
        updatedAt: now,
      }),
    markReviewed: (
      _tx: TransactionContext,
      video: AthleteVideo,
      feedback: string | null,
      now: Date,
    ): Promise<AthleteVideo> =>
      this.update(video, {
        status: 'REVIEWED',
        feedback,
        reviewedAt: video.reviewedAt ?? now,
        updatedAt: now,
      }),
    delete: (_tx: TransactionContext, video: AthleteVideo): Promise<void> => {
      this.rows = this.rows.filter((row) => !this.same(row, video));
      return Promise.resolve();
    },
    staleUploads: (_tx: TransactionContext, before: Date, limit: number) =>
      Promise.resolve(
        this.rows
          .filter((video) => video.status === 'UPLOADING' && video.updatedAt < before)
          .slice(0, limit)
          .map((row) => ({ ...row })),
      ),
    allOfStudent: (_tx: TransactionContext, studentId: string) =>
      Promise.resolve(
        this.rows.filter((video) => video.studentId === studentId).map((row) => ({ ...row })),
      ),
    clearFeedbackOf: (_tx: TransactionContext, trainerId: string): Promise<void> => {
      for (const row of this.rows) if (row.trainerId === trainerId) row.feedback = null;
      return Promise.resolve();
    },
    ensurePartitions: (_tx: TransactionContext, from: Date, months: number): Promise<void> => {
      this.partitionRequests.push({ from, months });
      return Promise.resolve();
    },
  };

  private update(video: AthleteVideo, changes: Partial<AthleteVideo>): Promise<AthleteVideo> {
    const row = this.rows.find((item) => this.same(item, video));
    if (!row) return Promise.reject(new Error(`vídeo ${video.id} não existe`));
    Object.assign(row, changes);
    return Promise.resolve({ ...row });
  }
}
