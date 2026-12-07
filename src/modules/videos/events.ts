/** Aluno fechou o envio de um vídeo: o treinador recebe o aviso. */
export const VIDEO_SUBMITTED = 'VideoSubmitted';
/** Treinador revisou: o aluno recebe o aviso. */
export const VIDEO_REVIEWED = 'VideoReviewed';

export interface VideoEventPayload {
  [key: string]: string;
  videoId: string;
  studentId: string;
  trainerId: string;
  exerciseId: string;
}
