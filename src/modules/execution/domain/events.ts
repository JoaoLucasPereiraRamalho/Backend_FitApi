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
