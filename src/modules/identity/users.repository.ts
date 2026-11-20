import { Injectable } from '@nestjs/common';
import { Prisma, type LoadUnit, type Role, type User } from '../../generated/prisma/client.js';
import type { TransactionContext } from '../../platform/database/index.js';
import { EmailAlreadyExistsError } from './identity.errors.js';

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
}
