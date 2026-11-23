import { Injectable } from '@nestjs/common';
import type {
  LoadUnit,
  Role,
  StudentProfile,
  TrainerProfile,
  User,
} from '../../generated/prisma/client.js';
import { isUniqueViolation, type TransactionContext } from '../../platform/database/index.js';
import { EmailAlreadyExistsError } from './identity.errors.js';

/** O que outros módulos sabem de um treinador: só dados profissionais públicos. */
/** Dados do aluno para o treinador (perfil e último acesso). */
export interface StudentCard {
  id: string;
  name: string;
  timezone: string;
  /** Data local AAAA-MM-DD. */
  birthDate: string | null;
  heightCm: number | null;
  goal: string | null;
  level: 'BEGINNER' | 'INTERMEDIATE' | 'ADVANCED' | null;
  /** Último uso de uma sessão de login (refresh), ou null se nunca entrou. */
  lastAccessAt: Date | null;
}

export interface TrainerCard {
  id: string;
  name: string;
  timezone: string;
  cref: string;
  specialties: string[];
}

export type UserWithProfiles = User & {
  studentProfile: StudentProfile | null;
  trainerProfile: TrainerProfile | null;
};

export interface ProfileChanges {
  name?: string;
  timezone?: string;
  loadUnit?: LoadUnit;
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

@Injectable()
export class UsersRepository {
  findByEmail(tx: TransactionContext, email: string): Promise<User | null> {
    return tx.user.findUnique({ where: { email } });
  }

  /** Nome e papel para exibição (quem leu, quem editou); excluídos aparecem como removidos. */
  findSummaries(
    tx: TransactionContext,
    ids: string[],
  ): Promise<Pick<User, 'id' | 'name' | 'role' | 'deletedAt'>[]> {
    return tx.user.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true, role: true, deletedAt: true },
    });
  }

  findById(tx: TransactionContext, id: string): Promise<User | null> {
    return tx.user.findUnique({ where: { id } });
  }

  /** Conta ativa (não excluída) com o perfil do papel, para GET /me. */
  findWithProfiles(tx: TransactionContext, id: string): Promise<UserWithProfiles | null> {
    return tx.user.findFirst({
      where: { id, deletedAt: null },
      include: { studentProfile: true, trainerProfile: true },
    });
  }

  async updateProfile(
    tx: TransactionContext,
    id: string,
    changes: ProfileChanges,
    now: Date,
  ): Promise<void> {
    await tx.user.update({ where: { id }, data: { ...changes, updatedAt: now } });
  }

  /** Alunos ativos (não excluídos) com perfil e último acesso. */
  async findStudentCards(tx: TransactionContext, ids: string[]): Promise<StudentCard[]> {
    const users = await tx.user.findMany({
      where: { id: { in: ids }, role: 'STUDENT', deletedAt: null },
      select: {
        id: true,
        name: true,
        timezone: true,
        studentProfile: { select: { birthDate: true, heightCm: true, goal: true, level: true } },
        loginSessions: { orderBy: { lastUsedAt: 'desc' }, take: 1, select: { lastUsedAt: true } },
      },
    });
    return users.map((user) => ({
      id: user.id,
      name: user.name,
      timezone: user.timezone,
      birthDate: user.studentProfile?.birthDate?.toISOString().slice(0, 10) ?? null,
      heightCm: user.studentProfile?.heightCm ?? null,
      goal: user.studentProfile?.goal ?? null,
      level: user.studentProfile?.level ?? null,
      lastAccessAt: user.loginSessions[0]?.lastUsedAt ?? null,
    }));
  }

  /** Treinador ativo (não excluído) com perfil, ou null. */
  async findTrainerCard(tx: TransactionContext, id: string): Promise<TrainerCard | null> {
    const user = await tx.user.findFirst({
      where: { id, role: 'TRAINER', deletedAt: null },
      select: {
        id: true,
        name: true,
        timezone: true,
        trainerProfile: { select: { cref: true, specialties: true } },
      },
    });
    if (!user?.trainerProfile) return null;
    return {
      id: user.id,
      name: user.name,
      timezone: user.timezone,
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
      if (isUniqueViolation(error, 'email')) throw new EmailAlreadyExistsError();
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

  async scheduleDeletion(
    tx: TransactionContext,
    input: { id: string; requestedAt: Date; scheduledFor: Date },
  ): Promise<void> {
    await tx.user.update({
      where: { id: input.id },
      data: { deletionRequestedAt: input.requestedAt, deletionScheduledFor: input.scheduledFor },
    });
  }

  /** Cancela só se ainda estiver no prazo; devolve se havia o que cancelar. */
  async cancelDeletion(tx: TransactionContext, id: string, now: Date): Promise<boolean> {
    const { count } = await tx.user.updateMany({
      where: { id, deletedAt: null, deletionScheduledFor: { gt: now } },
      data: { deletionRequestedAt: null, deletionScheduledFor: null },
    });
    return count > 0;
  }

  /** Contas com o prazo de arrependimento vencido e ainda não anonimizadas. */
  findDueForDeletion(
    tx: TransactionContext,
    now: Date,
    limit: number,
  ): Promise<Pick<User, 'id' | 'name' | 'email' | 'role'>[]> {
    return tx.user.findMany({
      where: { deletedAt: null, deletionScheduledFor: { lte: now } },
      orderBy: { deletionScheduledFor: 'asc' },
      take: limit,
      select: { id: true, name: true, email: true, role: true },
    });
  }
}
