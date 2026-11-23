import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../platform/database/index.js';

const structure = {
  sessions: {
    orderBy: { position: 'asc' },
    select: {
      name: true,
      subtitle: true,
      position: true,
      items: { orderBy: { position: 'asc' }, omit: { sessionId: true } },
    },
  },
} as const;

/** Fichas do aluno; para o treinador, os templates dele (as fichas que prescreveu são dos alunos). */
@Injectable()
export class PrescriptionPersonalData {
  readonly section = 'fichas';

  constructor(private readonly prisma: PrismaService) {}

  async collect(user: { id: string; role: 'TRAINER' | 'STUDENT' }): Promise<unknown> {
    if (user.role === 'TRAINER') {
      return {
        templates: await this.prisma.template.findMany({
          where: { trainerId: user.id },
          orderBy: { createdAt: 'asc' },
          omit: { trainerId: true },
        }),
      };
    }
    return {
      fichas: await this.prisma.mesocycle.findMany({
        where: { studentId: user.id },
        orderBy: { createdAt: 'asc' },
        omit: { ownerId: true, studentId: true },
        include: structure,
      }),
    };
  }

  /** Templates do treinador saem; fichas ficam (são o histórico do aluno, sem dado pessoal). */
  async erase(user: { id: string; role: 'TRAINER' | 'STUDENT' }): Promise<void> {
    if (user.role === 'TRAINER') {
      await this.prisma.template.deleteMany({ where: { trainerId: user.id } });
    }
  }
}
