import { z } from 'zod';

const timestamp = z.iso.datetime();

export const videoResponse = z.object({
  id: z.uuid(),
  student: z.object({ id: z.uuid(), name: z.string() }),
  exercise: z.object({ id: z.uuid(), name: z.string() }),
  note: z.string().nullable(),
  status: z.enum(['UPLOADING', 'PENDING_REVIEW', 'REVIEWED']),
  durationSeconds: z.number().int(),
  sizeBytes: z.number().int(),
  createdAt: timestamp,
  submittedAt: timestamp.nullable(),
  reviewedAt: timestamp.nullable(),
  feedback: z.string().nullable(),
  playbackUrl: z
    .url()
    .nullable()
    .meta({ description: 'Só no detalhe de vídeo enviado; vale 1 hora e aceita Range' }),
});

export const videoUploadResponse = z.object({
  partSizeBytes: z.number().int(),
  parts: z.array(z.object({ partNumber: z.number().int(), url: z.url() })),
  receivedParts: z.array(z.number().int()),
  expiresAt: timestamp,
});

export const startVideoResponse = z.object({ video: videoResponse, upload: videoUploadResponse });

export const pendingVideosResponse = z.object({ pending: z.number().int() });
