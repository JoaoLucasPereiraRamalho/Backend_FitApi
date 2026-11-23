import { z } from 'zod';

/** POST /me/data-export: a senha confirma que é o titular quem pede, agora. */
export const requestDataExportSchema = z.object({ password: z.string().min(1).max(128) });
export type RequestDataExportInput = z.infer<typeof requestDataExportSchema>;

const timestamp = z.iso.datetime();

export const dataExportResponse = z
  .object({
    id: z.uuid(),
    status: z.enum(['PENDING', 'READY', 'EXPIRED', 'FAILED']),
    requestedAt: timestamp,
    completedAt: timestamp.nullable(),
    expiresAt: timestamp.nullable().describe('Até quando o arquivo pode ser baixado'),
    downloadUrl: z
      .url()
      .nullable()
      .describe('URL assinada de curta duração (15 min); só com status READY'),
    sizeBytes: z.number().int().nullable(),
  })
  .nullable();
