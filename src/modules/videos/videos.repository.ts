import { Injectable } from '@nestjs/common';
import type { AthleteVideo, AthleteVideoStatus, Prisma } from '../../generated/prisma/client.js';
import type { TransactionContext } from '../../platform/database/index.js';
import { createdAtWindow } from './video-time.js';

export type NewVideo = Omit<
  AthleteVideo,
  'status' | 'submittedAt' | 'reviewedAt' | 'feedback' | 'updatedAt'
>;

export interface VideoListFilter {
  studentId?: string;
  /** Caixa do treinador: só os vídeos dele, dos alunos ainda vinculados. */
  trainer?: { id: string; studentIds: string[] };
  exerciseId?: string;
  status?: AthleteVideoStatus;
  /** Sem status: o treinador nunca vê vídeo em envio. */
  excludeUploading?: boolean;
  createdAt?: { gte: Date; lt: Date };
  after?: { createdAt: Date; id: string };
  limit: number;
}

/** A chave primária de uma tabela particionada leva a coluna de partição. */
const key = (video: Pick<AthleteVideo, 'id' | 'createdAt'>) => ({
  id_createdAt: { id: video.id, createdAt: video.createdAt },
});

@Injectable()
export class VideosRepository {
  async create(tx: TransactionContext, video: NewVideo): Promise<AthleteVideo> {
    return tx.athleteVideo.create({
      data: { ...video, status: 'UPLOADING', updatedAt: video.createdAt },
    });
  }

  /** Por id, lendo só a partição do mês do id (o UUID v7 leva o instante de criação). */
  findById(tx: TransactionContext, id: string): Promise<AthleteVideo | null> {
    const window = createdAtWindow(id);
    return tx.athleteVideo.findFirst({ where: { id, ...(window && { createdAt: window }) } });
  }

  /** Mais recentes primeiro, por cursor (createdAt, id); `limit + 1` linhas para saber se há mais. */
  list(tx: TransactionContext, filter: VideoListFilter): Promise<AthleteVideo[]> {
    const where: Prisma.AthleteVideoWhereInput = {
      ...(filter.studentId && { studentId: filter.studentId }),
      ...(filter.trainer && {
        trainerId: filter.trainer.id,
        studentId: { in: filter.trainer.studentIds },
      }),
      ...(filter.exerciseId && { exerciseId: filter.exerciseId }),
      ...(filter.status
        ? { status: filter.status }
        : filter.excludeUploading && { status: { not: 'UPLOADING' } }),
      ...(filter.createdAt && { createdAt: filter.createdAt }),
      ...(filter.after && {
        OR: [
          { createdAt: { lt: filter.after.createdAt } },
          { createdAt: filter.after.createdAt, id: { lt: filter.after.id } },
        ],
      }),
    };
    return tx.athleteVideo.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: filter.limit + 1,
    });
  }

  /** Envios do aluno a partir de um instante (limite de 24 h), do mais antigo ao mais novo. */
  createdSince(tx: TransactionContext, studentId: string, since: Date): Promise<Date[]> {
    return tx.athleteVideo
      .findMany({
        where: { studentId, createdAt: { gte: since } },
        select: { createdAt: true },
        orderBy: { createdAt: 'asc' },
      })
      .then((rows) => rows.map((row) => row.createdAt));
  }

  pendingCount(tx: TransactionContext, trainerId: string, studentIds: string[]): Promise<number> {
    return tx.athleteVideo.count({
      where: { trainerId, studentId: { in: studentIds }, status: 'PENDING_REVIEW' },
    });
  }

  async markSubmitted(
    tx: TransactionContext,
    video: AthleteVideo,
    sizeBytes: number,
    now: Date,
  ): Promise<AthleteVideo> {
    return tx.athleteVideo.update({
      where: key(video),
      data: {
        status: 'PENDING_REVIEW',
        multipartUpload: null,
        sizeBytes,
        submittedAt: now,
        updatedAt: now,
      },
    });
  }

  async markReviewed(
    tx: TransactionContext,
    video: AthleteVideo,
    feedback: string | null,
    now: Date,
  ): Promise<AthleteVideo> {
    return tx.athleteVideo.update({
      where: key(video),
      data: {
        status: 'REVIEWED',
        feedback,
        reviewedAt: video.reviewedAt ?? now,
        updatedAt: now,
      },
    });
  }

  async delete(tx: TransactionContext, video: AthleteVideo): Promise<void> {
    await tx.athleteVideo.deleteMany({ where: { id: video.id, createdAt: video.createdAt } });
  }

  /** Envios em partes parados desde antes de `before` (o job descarta). */
  staleUploads(tx: TransactionContext, before: Date, limit: number): Promise<AthleteVideo[]> {
    return tx.athleteVideo.findMany({
      where: { status: 'UPLOADING', updatedAt: { lt: before } },
      orderBy: { updatedAt: 'asc' },
      take: limit,
    });
  }

  /** Todos os vídeos do aluno (exportação e exclusão da conta). */
  allOfStudent(tx: TransactionContext, studentId: string): Promise<AthleteVideo[]> {
    return tx.athleteVideo.findMany({ where: { studentId }, orderBy: { createdAt: 'asc' } });
  }

  /** Exclusão da conta do treinador: o comentário é dele; o vídeo continua com o aluno. */
  async clearFeedbackOf(tx: TransactionContext, trainerId: string): Promise<void> {
    await tx.athleteVideo.updateMany({
      where: { trainerId, feedback: { not: null } },
      data: { feedback: null },
    });
  }

  /** Cria as partições dos meses à frente (função da migração; não faz nada se já existem). */
  async ensurePartitions(tx: TransactionContext, from: Date, months: number): Promise<void> {
    for (let offset = 0; offset < months; offset++) {
      const month = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + offset, 1));
      const day = month.toISOString().slice(0, 10);
      await tx.$executeRaw`SELECT "ensure_athlete_video_partition"(${day}::date)`;
    }
  }
}
