import type { AthleteVideo } from '../../generated/prisma/client.js';

export interface VideoResponse {
  id: string;
  student: { id: string; name: string };
  exercise: { id: string; name: string };
  note: string | null;
  status: AthleteVideo['status'];
  durationSeconds: number;
  sizeBytes: number;
  createdAt: string;
  submittedAt: string | null;
  reviewedAt: string | null;
  feedback: string | null;
  playbackUrl: string | null;
}

export interface VideoNames {
  students: Map<string, string>;
  exercises: Map<string, string>;
}

export function toVideoResponse(
  video: AthleteVideo,
  names: VideoNames,
  playbackUrl: string | null = null,
): VideoResponse {
  return {
    id: video.id,
    student: { id: video.studentId, name: names.students.get(video.studentId) ?? 'Aluno' },
    exercise: {
      id: video.exerciseId,
      name: names.exercises.get(video.exerciseId) ?? 'Exercício',
    },
    note: video.note,
    status: video.status,
    durationSeconds: video.durationSeconds,
    sizeBytes: video.sizeBytes,
    createdAt: video.createdAt.toISOString(),
    submittedAt: video.submittedAt?.toISOString() ?? null,
    reviewedAt: video.reviewedAt?.toISOString() ?? null,
    feedback: video.feedback,
    playbackUrl,
  };
}
