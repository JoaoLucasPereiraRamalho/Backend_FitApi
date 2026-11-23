import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../platform/database/index.js';
import type { PersonalDataSource } from '../identity/index.js';

/** Exercícios que o treinador criou na biblioteca. */
@Injectable()
export class LibraryPersonalData implements PersonalDataSource {
  readonly section = 'exercicios';

  constructor(private readonly prisma: PrismaService) {}

  async collect(user: { id: string; role: 'TRAINER' | 'STUDENT' }): Promise<unknown> {
    if (user.role !== 'TRAINER') return null;
    return this.prisma.exercise.findMany({
      where: { ownerId: user.id, deletedAt: null },
      orderBy: { createdAt: 'asc' },
      omit: { ownerId: true, deletedAt: true, seedKey: true },
    });
  }

  /** Exercícios do treinador ficam: podem estar nas fichas dos alunos e não têm dado pessoal. */
  erase(): Promise<void> {
    return Promise.resolve();
  }
}
