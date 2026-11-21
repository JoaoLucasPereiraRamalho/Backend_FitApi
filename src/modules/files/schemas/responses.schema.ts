import { z } from 'zod';

// Formato das respostas de files, para o OpenAPI. A forma real sai do mapper e do service.

const timestamp = z.iso.datetime();

export const uploadTargetResponse = z.object({
  fileId: z.uuid(),
  uploadUrl: z.url().meta({ description: 'PUT direto no armazenamento, com os headers abaixo' }),
  headers: z.record(z.string(), z.string()),
  expiresAt: timestamp,
});

export const fileResponse = z.object({
  id: z.uuid(),
  purpose: z.enum(['EXERCISE_MEDIA', 'STUDENT_DOCUMENT']),
  status: z.enum(['PENDING', 'READY']),
  fileName: z.string(),
  contentType: z.string(),
  sizeBytes: z.number().int(),
  createdAt: timestamp,
  completedAt: timestamp.nullable(),
});

export const downloadUrlResponse = z.object({
  url: z.url().meta({ description: 'GET direto no armazenamento; expira em poucos minutos' }),
  expiresAt: timestamp,
});
