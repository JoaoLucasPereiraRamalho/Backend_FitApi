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
