import type { TrainerCard, UserWithProfiles } from './users.repository.js';
import type { RegisteredTrainer } from './identity.service.js';

export interface TrainerRegistrationResponse {
  userId: string;
  name: string;
  email: string;
  role: 'TRAINER';
  emailVerified: boolean;
  /** false quando o envio do e-mail falhou; o usuário pede outro em resend-verification. */
  emailVerificationSent: boolean;
  trainerProfile: { cref: string; specialties: string[] };
}

export function toTrainerRegistrationResponse(
  trainer: RegisteredTrainer,
): TrainerRegistrationResponse {
  return {
    userId: trainer.id,
    name: trainer.name,
    email: trainer.email,
    role: 'TRAINER',
    emailVerified: trainer.emailVerified,
    emailVerificationSent: trainer.emailVerificationSent,
    trainerProfile: trainer.trainerProfile,
  };
}

export interface ProfileView {
  id: string;
  name: string;
  email: string;
  role: 'TRAINER' | 'STUDENT';
  timezone: string;
  loadUnit: 'KG' | 'LBS';
  studentProfile: {
    birthDate: string | null;
    heightCm: number | null;
    goal: string | null;
    level: 'BEGINNER' | 'INTERMEDIATE' | 'ADVANCED' | null;
  } | null;
  trainerProfile: { cref: string; specialties: string[]; plan: string } | null;
  link: {
    status: 'ACTIVE';
    trainer: { id: string; name: string; cref: string; specialties: string[] };
  } | null;
  unreadNotifications: number;
}

/** GET /me. Treinador do vínculo que não existe mais (conta excluída) conta como sem vínculo. */
export function toProfileView(
  account: UserWithProfiles,
  trainer: TrainerCard | null,
  unreadNotifications: number,
): ProfileView {
  const student = account.role === 'STUDENT' ? account.studentProfile : null;
  const professional = account.role === 'TRAINER' ? account.trainerProfile : null;
  return {
    id: account.id,
    name: account.name,
    email: account.email,
    role: account.role,
    timezone: account.timezone,
    loadUnit: account.loadUnit,
    studentProfile:
      account.role === 'STUDENT'
        ? {
            birthDate: student?.birthDate?.toISOString().slice(0, 10) ?? null,
            heightCm: student?.heightCm ?? null,
            goal: student?.goal ?? null,
            level: student?.level ?? null,
          }
        : null,
    trainerProfile: professional
      ? {
          cref: professional.cref,
          specialties: professional.specialties,
          plan: professional.plan,
        }
      : null,
    link: trainer
      ? {
          status: 'ACTIVE',
          trainer: {
            id: trainer.id,
            name: trainer.name,
            cref: trainer.cref,
            specialties: trainer.specialties,
          },
        }
      : null,
    unreadNotifications,
  };
}
