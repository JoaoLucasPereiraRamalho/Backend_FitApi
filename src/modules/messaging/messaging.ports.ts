/**
 * Nome e papel de quem conversa, lidos de identity sem messaging importá-lo (matriz da
 * ESTRUTURA.md): a composição em app-ports.module.ts liga a consulta pública.
 */
export interface ParticipantDirectory {
  summariesOf(
    userIds: string[],
  ): Promise<Map<string, { id: string; name: string; role: 'TRAINER' | 'STUDENT' }>>;
}

export const PARTICIPANT_DIRECTORY = Symbol('PARTICIPANT_DIRECTORY');

/** Arquivo anexado a uma mensagem, como o chat mostra. */
export interface ChatAttachment {
  fileId: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
}

/** Arquivos do chat, lidos de files pela composição (messaging não importa files). */
export interface ChatFiles {
  /** Arquivo pronto, do remetente e enviado como anexo de chat; senão null. */
  usable(fileId: string, ownerId: string): Promise<ChatAttachment | null>;
  summaries(fileIds: string[]): Promise<Map<string, ChatAttachment>>;
  downloadUrl(fileId: string): Promise<{ url: string; expiresAt: string } | null>;
}

export const CHAT_FILES = Symbol('CHAT_FILES');
