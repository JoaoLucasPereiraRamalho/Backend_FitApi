import { Injectable } from '@nestjs/common';
import { Prisma, type LoadUnit, type Role, type User } from '../../generated/prisma/client.js';
import type { TransactionContext } from '../../platform/database/index.js';
import { EmailAlreadyExistsError } from './identity.errors.js';

/** O que outros módulos sabem de um treinador: só dados profissionais públicos. */
export interface TrainerCard {
  id: string;
  name: string;
  cref: string;
  specialties: string[];
}

export interface NewUser {
  id: string;
  name: string;
  /** Já normalizado (normalizeEmail). */
  email: string;
  passwordHash: string;
  role: Role;
  timezone: string;
  loadUnit: LoadUnit;
  now: Date;
}

const UNIQUE_VIOLATION = 'P2002';

function isEmailUniqueViolation(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return false;
  if (error.code !== UNIQUE_VIOLATION) return false;
  const target = (error.meta as { target?: unknown } | undefined)?.target;
  return Array.isArray(target) ? target.includes('email') : String(target).includes('email');
}

@Injectable()
export class UsersRepository {
  findByEmail(tx: TransactionContext, email: string): Promise<User | null> {
    return tx.user.findUnique({ where: { email } });
  }

  findById(tx: TransactionContext, id: string): Promise<User | null> {
    return tx.user.findUnique({ where: { id } });
  }

  /** Treinador ativo (não excluído) com perfil, ou null. */
  async findTrainerCard(tx: TransactionContext, id: string): Promise<TrainerCard | null> {
    const user = await tx.user.findFirst({
      where: { id, role: 'TRAINER', deletedAt: null },
      select: {
        id: true,
        name: true,
        trainerProfile: { select: { cref: true, specialties: true } },
      },
    });
    if (!user?.trainerProfile) return null;
    return {
      id: user.id,
      name: user.name,
      cref: user.trainerProfile.cref,
      specialties: user.trainerProfile.specialties,
    };
  }

  async markEmailVerified(tx: TransactionContext, userId: string, now: Date): Promise<void> {
    await tx.user.updateMany({
      where: { id: userId, emailVerifiedAt: null },
      data: { emailVerifiedAt: now, updatedAt: now },
    });
  }

  async create(tx: TransactionContext, user: NewUser): Promise<User> {
    try {
      return await tx.user.create({
        data: {
          id: user.id,
          name: user.name,
          email: user.email,
          passwordHash: user.passwordHash,
          role: user.role,
          timezone: user.timezone,
          loadUnit: user.loadUnit,
          createdAt: user.now,
          updatedAt: user.now,
        },
      });
    } catch (error) {
      // Dois cadastros simultâneos com o mesmo e-mail passam pela consulta prévia; o índice único
      // do banco decide, e o perdedor recebe o mesmo erro de negócio.
      if (isEmailUniqueViolation(error)) throw new EmailAlreadyExistsError();
      throw error;
    }
  }

  /**
   * Soma uma falha de login com incremento atômico, para tentativas simultâneas não escaparem
   * da contagem. Ao atingir o limite, bloqueia até `lockedUntil` e zera o contador: depois do
   * bloqueio, o usuário volta a ter todas as tentativas.
   */
  async registerFailedLogin(
    tx: TransactionContext,
    userId: string,
    { maxAttempts, lockedUntil, now }: { maxAttempts: number; lockedUntil: Date; now: Date },
  ): Promise<{ locked: boolean }> {
    const updated = await tx.user.update({
      where: { id: userId },
      data: { failedLoginCount: { increment: 1 }, updatedAt: now },
      select: { failedLoginCount: true },
    });
    if (updated.failedLoginCount < maxAttempts) return { locked: false };
    await tx.user.update({
      where: { id: userId },
      data: { failedLoginCount: 0, lockedUntil, updatedAt: now },
    });
    return { locked: true };
  }

  async clearLoginFailures(tx: TransactionContext, userId: string, now: Date): Promise<void> {
    await tx.user.update({
      where: { id: userId },
      data: { failedLoginCount: 0, lockedUntil: null, updatedAt: now },
    });
  }

  async updatePasswordHash(
    tx: TransactionContext,
    userId: string,
    passwordHash: string,
    now: Date,
  ): Promise<void> {
    await tx.user.update({ where: { id: userId }, data: { passwordHash, updatedAt: now } });
  }

  /** Nova senha pelo link: zera o bloqueio de login, já que a posse do e-mail foi provada. */
  async resetPassword(
    tx: TransactionContext,
    userId: string,
    passwordHash: string,
    now: Date,
  ): Promise<void> {
    await tx.user.update({
      where: { id: userId },
      data: { passwordHash, failedLoginCount: 0, lockedUntil: null, updatedAt: now },
    });
  }
}
