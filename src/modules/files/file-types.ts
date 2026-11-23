import type { FilePurpose } from '../../generated/prisma/client.js';

/** Limite de qualquer arquivo (API.md, seção 9); o banco repete a regra em CHECK. */
export const MAX_FILE_BYTES = 10 * 1024 * 1024;

export type AcceptedContentType = 'image/jpeg' | 'image/png' | 'video/mp4' | 'application/pdf';

export const ACCEPTED_TYPES: Record<FilePurpose, readonly AcceptedContentType[]> = {
  EXERCISE_MEDIA: ['image/jpeg', 'image/png', 'video/mp4'],
  STUDENT_DOCUMENT: ['application/pdf'],
  CHAT_ATTACHMENT: ['image/jpeg', 'image/png', 'application/pdf'],
  STUDENT_UPLOAD: ['image/jpeg', 'image/png', 'application/pdf'],
};

/** Quantos bytes do começo do arquivo bastam para reconhecer os tipos aceitos. */
export const SIGNATURE_BYTES = 16;

const startsWith = (bytes: Uint8Array, signature: number[], offset = 0) =>
  signature.every((byte, index) => bytes[offset + index] === byte);

/**
 * Tipo real pelo conteúdo (assinatura de bytes), nunca pela extensão nem pelo tipo declarado.
 * `null` para qualquer coisa fora dos tipos aceitos.
 */
export function detectContentType(bytes: Uint8Array): AcceptedContentType | null {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) return 'application/pdf'; // %PDF-
  // MP4 (ISO base media): tamanho da caixa em 4 bytes e depois "ftyp".
  if (startsWith(bytes, [0x66, 0x74, 0x79, 0x70], 4)) return 'video/mp4';
  return null;
}
