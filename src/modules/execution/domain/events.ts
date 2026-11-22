/** Sessão finalizada (pelo aluno ou pelo servidor); quem consome lê o resto pela interface pública. */
export const SESSION_FINISHED = 'SessionFinished';

export interface SessionFinishedPayload {
  [key: string]: string | null;
  sessionId: string;
  studentId: string;
  prescribedSessionId: string;
  /** Dia local do início (AAAA-MM-DD), no fuso do aluno. */
  localDate: string;
  finishedAt: string;
  closedBy: 'STUDENT' | 'SYSTEM';
}

/**
 * Sessão já finalizada mudou dentro da janela de edição (série corrigida ou apagada, sessão
 * excluída). Quem decidiu algo a partir dela recalcula.
 */
export const SESSION_CORRECTED = 'SessionCorrected';

export interface SessionCorrectedPayload {
  [key: string]: string | boolean;
  sessionId: string;
  studentId: string;
  localDate: string;
  deleted: boolean;
}
