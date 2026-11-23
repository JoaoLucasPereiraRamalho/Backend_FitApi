import { z } from 'zod';

/** POST /me/attachments */
export const attachStudentFileSchema = z.object({
  fileId: z.uuid(),
  title: z.string().trim().min(1, 'Dê um título ao arquivo.').max(120),
});
export type AttachStudentFileInput = z.infer<typeof attachStudentFileSchema>;

export const studentFileIdSchema = z.uuid();
export const studentIdParamSchema = z.uuid();

export const studentFileResponse = z.object({
  id: z.uuid(),
  title: z.string(),
  fileName: z.string(),
  contentType: z.string(),
  sizeBytes: z.number().int(),
  uploadedAt: z.iso.datetime(),
});

export const downloadUrlResponse = z.object({ url: z.url(), expiresAt: z.iso.datetime() });
