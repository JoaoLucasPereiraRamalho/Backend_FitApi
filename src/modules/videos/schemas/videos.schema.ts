import { z } from 'zod';
import { pageQuerySchema } from '../../../shared-kernel/http/index.js';

export const VIDEO_CONTENT_TYPES = ['video/mp4', 'video/quicktime'] as const;

/** POST /me/videos. Os limites de duração e tamanho vêm de system_settings, no service. */
export const startVideoSchema = z.object({
  exerciseId: z.uuid(),
  note: z.string().trim().max(500).optional(),
  contentType: z.enum(VIDEO_CONTENT_TYPES),
  sizeBytes: z.number().int().positive(),
  durationSeconds: z.number().int().positive(),
});

export const videoIdParamSchema = z.uuid();

const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Mês no formato AAAA-MM.');

const filters = {
  exerciseId: z.uuid().optional(),
  month: month.optional(),
};

/** GET /me/videos */
export const listMyVideosQuerySchema = pageQuerySchema.extend({
  ...filters,
  status: z.enum(['UPLOADING', 'PENDING_REVIEW', 'REVIEWED']).optional(),
});

/** GET /videos (treinador): vídeos ainda em envio não aparecem. */
export const listTrainerVideosQuerySchema = pageQuerySchema.extend({
  ...filters,
  studentId: z.uuid().optional(),
  status: z.enum(['PENDING_REVIEW', 'REVIEWED']).optional(),
});

/** POST /videos/{videoId}/review */
export const reviewVideoSchema = z.object({
  feedback: z.string().trim().max(2000).optional(),
});

export type StartVideoInput = z.infer<typeof startVideoSchema>;
export type ListMyVideosQuery = z.infer<typeof listMyVideosQuerySchema>;
export type ListTrainerVideosQuery = z.infer<typeof listTrainerVideosQuerySchema>;
export type ReviewVideoInput = z.infer<typeof reviewVideoSchema>;
