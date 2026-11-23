import { z } from 'zod';

/** POST /files/uploads: o que o cliente declara antes de enviar os bytes. */
export const requestUploadSchema = z.object({
  purpose: z.enum(['EXERCISE_MEDIA', 'STUDENT_DOCUMENT', 'CHAT_ATTACHMENT', 'STUDENT_UPLOAD']),
  fileName: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .refine(
      (name) => ![...name].some((char) => char === '/' || char === '\\' || char.charCodeAt(0) < 32),
      'Nome de arquivo inválido.',
    ),
  contentType: z.string().trim().toLowerCase().min(1).max(100),
  sizeBytes: z.number().int().positive(),
});

/** :fileId */
export const fileIdSchema = z.uuid();

export type RequestUploadInput = z.infer<typeof requestUploadSchema>;
