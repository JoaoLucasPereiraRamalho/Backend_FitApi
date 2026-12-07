import { Inject, Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';
import type { AthleteVideo } from '../../generated/prisma/client.js';
import {
  CLOCK,
  ID_GENERATOR,
  type Clock,
  type IdGenerator,
} from '../../platform/clock-and-ids/index.js';
import { UnitOfWork } from '../../platform/database/index.js';
import { OutboxWriter } from '../../platform/outbox/index.js';
import { OBJECT_STORAGE, type ObjectStorage } from '../../platform/storage/index.js';
import type { AuthenticatedUser } from '../../shared-kernel/auth/index.js';
import { NotFoundError, ValidationError } from '../../shared-kernel/errors/index.js';
import { buildPage, decodeCursor, type PageEnvelope } from '../../shared-kernel/http/index.js';
import { IdentityQueries } from '../identity/index.js';
import { ExerciseQueries } from '../library/index.js';
import { LinkingQueries } from '../linking/index.js';
import { VIDEO_REVIEWED, VIDEO_SUBMITTED, type VideoEventPayload } from './events.js';
import type {
  ListMyVideosQuery,
  ListTrainerVideosQuery,
  ReviewVideoInput,
  StartVideoInput,
} from './schemas/videos.schema.js';
import { VIDEO_CONTENT_TYPES } from './schemas/videos.schema.js';
import { monthRange } from './video-time.js';
import {
  NoActiveTrainerError,
  UnsupportedVideoError,
  VideoDailyLimitError,
  VideoNotUploadingError,
  VideoTooLargeError,
  VideoUploadIncompleteError,
} from './videos.errors.js';
import { toVideoResponse, type VideoNames, type VideoResponse } from './videos.mapper.js';
import { VideosRepository } from './videos.repository.js';

/** O S3 exige partes de pelo menos 5 MiB (menos a última); 8 MiB dá 13 partes num vídeo de 100 MB. */
export const VIDEO_PART_BYTES = 8 * 1024 * 1024;
const UPLOAD_URL_SECONDS = 3600;
const PLAYBACK_URL_SECONDS = 3600;
const DAY_MS = 86_400_000;

const cursorSchema = z.object({ createdAt: z.iso.datetime(), id: z.uuid() });

export interface VideoUpload {
  partSizeBytes: number;
  parts: { partNumber: number; url: string }[];
  receivedParts: number[];
  expiresAt: string;
}

const partCount = (sizeBytes: number) => Math.max(1, Math.ceil(sizeBytes / VIDEO_PART_BYTES));

/** MP4 e MOV têm a caixa "ftyp" nos bytes 4 a 7. */
const isIsoMediaFile = (bytes: Uint8Array) =>
  bytes.length >= 8 &&
  bytes[4] === 0x66 &&
  bytes[5] === 0x74 &&
  bytes[6] === 0x79 &&
  bytes[7] === 0x70;

/**
 * Vídeos de técnica: o aluno envia em partes direto ao armazenamento, a API abre, confere e fecha o
 * envio; o treinador do vínculo assiste e revisa (docs/API.md, seção 9).
 */
@Injectable()
export class VideosService {
  private readonly logger = new Logger(VideosService.name);

  constructor(
    private readonly uow: UnitOfWork,
    private readonly videos: VideosRepository,
    private readonly identity: IdentityQueries,
    private readonly linking: LinkingQueries,
    private readonly exercises: ExerciseQueries,
    private readonly outbox: OutboxWriter,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(ID_GENERATOR) private readonly ids: IdGenerator,
  ) {}

  // ---------------------------------------------------------------- aluno

  async start(
    user: AuthenticatedUser,
    input: StartVideoInput,
  ): Promise<{ video: VideoResponse; upload: VideoUpload }> {
    const settings = await this.identity.getVideoSettings();
    const invalid: { field: string; rule: string; message: string }[] = [];
    if (input.durationSeconds > settings.videoMaxDurationSeconds) {
      invalid.push({
        field: 'durationSeconds',
        rule: 'max',
        message: `O vídeo pode ter até ${settings.videoMaxDurationSeconds} segundos.`,
      });
    }
    if (input.sizeBytes > settings.videoMaxBytes) {
      invalid.push({
        field: 'sizeBytes',
        rule: 'max',
        message: `O vídeo pode ter até ${Math.floor(settings.videoMaxBytes / 1_048_576)} MB.`,
      });
    }
    if (invalid.length > 0) throw new ValidationError(invalid);

    const trainerId = await this.linking.activeTrainerOf(user.id);
    if (!trainerId) throw new NoActiveTrainerError();
    const exercise = (await this.exercises.cards([input.exerciseId])).get(input.exerciseId);
    if (!exercise || (exercise.ownerId !== null && exercise.ownerId !== trainerId)) {
      throw new ValidationError([
        { field: 'exerciseId', rule: 'exists', message: 'Exercício não encontrado.' },
      ]);
    }

    const now = this.clock.now();
    const recent = await this.uow.run((tx) =>
      this.videos.createdSince(tx, user.id, new Date(now.getTime() - DAY_MS)),
    );
    if (recent.length >= settings.videoDailyLimit) {
      const freesAt = (recent[recent.length - settings.videoDailyLimit] ?? now).getTime() + DAY_MS;
      throw new VideoDailyLimitError(Math.max(1, Math.ceil((freesAt - now.getTime()) / 1000)));
    }

    const id = this.ids.next();
    const month = now.toISOString().slice(0, 7).replace('-', '/');
    const extension = input.contentType === 'video/quicktime' ? 'mov' : 'mp4';
    const storageKey = `videos/${month}/${user.id}/${id}.${extension}`;
    const uploadId = await this.storage.createMultipartUpload({
      key: storageKey,
      contentType: input.contentType,
    });
    let video: AthleteVideo;
    try {
      video = await this.uow.run((tx) =>
        this.videos.create(tx, {
          id,
          createdAt: now,
          studentId: user.id,
          trainerId,
          exerciseId: exercise.id,
          note: input.note || null,
          contentType: input.contentType,
          sizeBytes: input.sizeBytes,
          durationSeconds: input.durationSeconds,
          storageKey,
          multipartUpload: uploadId,
        }),
      );
    } catch (error) {
      await this.storage.abortMultipartUpload({ key: storageKey, uploadId }).catch(() => undefined);
      throw error;
    }
    const names = await this.namesOf([video]);
    return {
      video: toVideoResponse(video, names),
      upload: await this.uploadOf({ ...video, uploadId }, []),
    };
  }

  /** Para retomar: URLs novas e o que já chegou. */
  async resume(user: AuthenticatedUser, videoId: string): Promise<VideoUpload> {
    const video = await this.uploadingOf(user, videoId);
    const received = await this.storage.listParts({
      key: video.storageKey,
      uploadId: video.uploadId,
    });
    if (!received) throw new VideoNotUploadingError();
    return this.uploadOf(
      video,
      received.map((part) => part.partNumber),
    );
  }

  async complete(user: AuthenticatedUser, videoId: string): Promise<VideoResponse> {
    const video = await this.uploadingOf(user, videoId);
    const location = { key: video.storageKey, uploadId: video.uploadId };
    const received = await this.storage.listParts(location);
    if (!received) throw new VideoNotUploadingError();
    const expected = partCount(video.sizeBytes);
    const byNumber = new Map(received.map((part) => [part.partNumber, part]));
    const missing = Array.from({ length: expected }, (_, i) => i + 1).filter(
      (n) => !byNumber.has(n),
    );
    if (missing.length > 0) throw new VideoUploadIncompleteError(missing);

    const parts = Array.from({ length: expected }, (_, i) => byNumber.get(i + 1)!);
    const settings = await this.identity.getVideoSettings();
    const total = parts.reduce((sum, part) => sum + part.sizeBytes, 0);
    if (total > video.sizeBytes || total > settings.videoMaxBytes) {
      await this.discard(video);
      throw new VideoTooLargeError(Math.min(video.sizeBytes, settings.videoMaxBytes));
    }
    await this.storage.completeMultipartUpload({ ...location, parts });
    if (!isIsoMediaFile(await this.storage.readStart(video.storageKey, 12))) {
      await this.discard(video);
      throw new UnsupportedVideoError(VIDEO_CONTENT_TYPES);
    }

    const now = this.clock.now();
    const submitted = await this.uow.run(async (tx) => {
      const row = await this.videos.markSubmitted(tx, video, total, now);
      await this.outbox.append(tx, { type: VIDEO_SUBMITTED, payload: this.eventOf(row) });
      return row;
    });
    return toVideoResponse(submitted, await this.namesOf([submitted]));
  }

  /** Cancela o envio ou apaga o vídeo enviado (é do aluno). */
  async remove(user: AuthenticatedUser, videoId: string): Promise<void> {
    const video = await this.uow.run((tx) => this.videos.findById(tx, videoId));
    if (!video || video.studentId !== user.id) throw new NotFoundError('Vídeo não encontrado.');
    await this.discard(video);
  }

  async listMine(
    user: AuthenticatedUser,
    query: ListMyVideosQuery,
  ): Promise<PageEnvelope<VideoResponse>> {
    return this.page(query, {
      studentId: user.id,
      exerciseId: query.exerciseId,
      status: query.status,
    });
  }

  async mine(user: AuthenticatedUser, videoId: string): Promise<VideoResponse> {
    const video = await this.uow.run((tx) => this.videos.findById(tx, videoId));
    if (!video || video.studentId !== user.id) throw new NotFoundError('Vídeo não encontrado.');
    return this.detail(video);
  }

  // ------------------------------------------------------------ treinador

  async listReceived(
    user: AuthenticatedUser,
    query: ListTrainerVideosQuery,
  ): Promise<PageEnvelope<VideoResponse>> {
    let studentIds = await this.activeStudentsOf(user.id);
    if (query.studentId) {
      if (!studentIds.includes(query.studentId)) throw new NotFoundError('Aluno não encontrado.');
      studentIds = [query.studentId];
    }
    return this.page(query, {
      trainer: { id: user.id, studentIds },
      exerciseId: query.exerciseId,
      status: query.status,
      excludeUploading: true,
    });
  }

  async pendingCount(user: AuthenticatedUser): Promise<{ pending: number }> {
    const studentIds = await this.activeStudentsOf(user.id);
    const pending = await this.uow.run((tx) => this.videos.pendingCount(tx, user.id, studentIds));
    return { pending };
  }

  async received(user: AuthenticatedUser, videoId: string): Promise<VideoResponse> {
    return this.detail(await this.receivedOf(user, videoId));
  }

  async review(
    user: AuthenticatedUser,
    videoId: string,
    input: ReviewVideoInput,
  ): Promise<VideoResponse> {
    const video = await this.receivedOf(user, videoId);
    const now = this.clock.now();
    const reviewed = await this.uow.run(async (tx) => {
      const row = await this.videos.markReviewed(tx, video, input.feedback || null, now);
      await this.outbox.append(tx, { type: VIDEO_REVIEWED, payload: this.eventOf(row) });
      return row;
    });
    return this.detail(reviewed);
  }

  // ------------------------------------------------------------- internos

  private async uploadingOf(
    user: AuthenticatedUser,
    videoId: string,
  ): Promise<AthleteVideo & { uploadId: string }> {
    const video = await this.uow.run((tx) => this.videos.findById(tx, videoId));
    if (!video || video.studentId !== user.id) throw new NotFoundError('Vídeo não encontrado.');
    if (video.status !== 'UPLOADING' || !video.multipartUpload) throw new VideoNotUploadingError();
    return { ...video, uploadId: video.multipartUpload };
  }

  /** Treinador só vê vídeo enviado a ele, de aluno ainda vinculado; o resto é 404. */
  private async receivedOf(user: AuthenticatedUser, videoId: string): Promise<AthleteVideo> {
    const video = await this.uow.run((tx) => this.videos.findById(tx, videoId));
    if (
      !video ||
      video.trainerId !== user.id ||
      video.status === 'UPLOADING' ||
      !(await this.linking.isTrainerOf(user.id, video.studentId))
    ) {
      throw new NotFoundError('Vídeo não encontrado.');
    }
    return video;
  }

  private async activeStudentsOf(trainerId: string): Promise<string[]> {
    return (await this.linking.activeStudentsOf(trainerId)).map((link) => link.studentId);
  }

  private async page(
    query: ListMyVideosQuery | ListTrainerVideosQuery,
    filter: Omit<Parameters<VideosRepository['list']>[1], 'limit' | 'after' | 'createdAt'>,
  ): Promise<PageEnvelope<VideoResponse>> {
    const after = query.cursor ? decodeCursor(query.cursor, cursorSchema) : undefined;
    const rows = await this.uow.run((tx) =>
      this.videos.list(tx, {
        ...filter,
        createdAt: query.month ? monthRange(query.month) : undefined,
        after: after && { createdAt: new Date(after.createdAt), id: after.id },
        limit: query.limit,
      }),
    );
    const names = await this.namesOf(rows);
    return buildPage(
      rows,
      query.limit,
      (row) => toVideoResponse(row, names),
      (row) => ({ createdAt: row.createdAt.toISOString(), id: row.id }),
    );
  }

  private async detail(video: AthleteVideo): Promise<VideoResponse> {
    const playbackUrl =
      video.status === 'UPLOADING'
        ? null
        : await this.storage.presignDownload({
            key: video.storageKey,
            expiresInSeconds: PLAYBACK_URL_SECONDS,
          });
    return toVideoResponse(video, await this.namesOf([video]), playbackUrl);
  }

  private async uploadOf(
    video: AthleteVideo & { uploadId: string },
    receivedParts: number[],
  ): Promise<VideoUpload> {
    const total = partCount(video.sizeBytes);
    const parts = await Promise.all(
      Array.from({ length: total }, async (_, i) => ({
        partNumber: i + 1,
        url: await this.storage.presignUploadPart({
          key: video.storageKey,
          uploadId: video.uploadId,
          partNumber: i + 1,
          expiresInSeconds: UPLOAD_URL_SECONDS,
        }),
      })),
    );
    return {
      partSizeBytes: VIDEO_PART_BYTES,
      parts,
      receivedParts,
      expiresAt: new Date(this.clock.now().getTime() + UPLOAD_URL_SECONDS * 1000).toISOString(),
    };
  }

  /** Apaga bytes e linha. O armazenamento primeiro: sem a linha, ninguém acharia o objeto. */
  private async discard(video: AthleteVideo): Promise<void> {
    if (video.multipartUpload) {
      await this.storage.abortMultipartUpload({
        key: video.storageKey,
        uploadId: video.multipartUpload,
      });
    }
    await this.storage.delete(video.storageKey);
    await this.uow.run((tx) => this.videos.delete(tx, video));
    this.logger.log({ msg: 'vídeo descartado', videoId: video.id, status: video.status });
  }

  private async namesOf(videos: AthleteVideo[]): Promise<VideoNames> {
    const [people, cards] = await Promise.all([
      this.identity.getUserSummaries(videos.map((video) => video.studentId)),
      this.exercises.cards([...new Set(videos.map((video) => video.exerciseId))]),
    ]);
    return {
      students: new Map([...people].map(([id, person]) => [id, person.name])),
      exercises: new Map([...cards].map(([id, card]) => [id, card.name])),
    };
  }

  private eventOf(video: AthleteVideo): VideoEventPayload {
    return {
      videoId: video.id,
      studentId: video.studentId,
      trainerId: video.trainerId,
      exerciseId: video.exerciseId,
    };
  }
}
