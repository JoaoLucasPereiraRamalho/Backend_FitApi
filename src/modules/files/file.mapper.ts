import type { StoredFile } from '../../generated/prisma/client.js';

export interface UploadTargetResponse {
  fileId: string;
  uploadUrl: string;
  headers: Record<string, string>;
  expiresAt: string;
}

export interface FileResponse {
  id: string;
  purpose: StoredFile['purpose'];
  status: StoredFile['status'];
  fileName: string;
  contentType: string;
  sizeBytes: number;
  createdAt: string;
  completedAt: string | null;
}

export function toFileResponse(file: StoredFile): FileResponse {
  return {
    id: file.id,
    purpose: file.purpose,
    status: file.status,
    fileName: file.fileName,
    contentType: file.contentType,
    sizeBytes: file.sizeBytes,
    createdAt: file.createdAt.toISOString(),
    completedAt: file.completedAt?.toISOString() ?? null,
  };
}

export interface DownloadUrlResponse {
  url: string;
  expiresAt: string;
}
