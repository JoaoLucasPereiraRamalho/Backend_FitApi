import type { RegisteredTrainer } from './identity.service.js';

export interface TrainerRegistrationResponse {
  userId: string;
  name: string;
  email: string;
  role: 'TRAINER';
  emailVerified: boolean;
  /** Fica false até o envio do e-mail de verificação existir (FT-9, Parte 4). */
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
    emailVerificationSent: false,
    trainerProfile: trainer.trainerProfile,
  };
}
