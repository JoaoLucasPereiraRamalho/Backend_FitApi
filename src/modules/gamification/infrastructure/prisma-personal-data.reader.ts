import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../platform/database/index.js';
import type { PersonalDataSource } from '../../identity/index.js';

/** Sequência, semanas e conquistas do aluno, como o servidor calculou. */
@Injectable()
export class GamificationPersonalData implements PersonalDataSource {
  readonly section = 'conquistas';

  constructor(private readonly prisma: PrismaService) {}

  async collect(user: { id: string; role: 'TRAINER' | 'STUDENT' }): Promise<unknown> {
    if (user.role !== 'STUDENT') return null;
    const [state, weeks, badges] = await Promise.all([
      this.prisma.gamificationState.findUnique({
        where: { studentId: user.id },
        omit: { studentId: true },
      }),
      this.prisma.weekProgress.findMany({
        where: { studentId: user.id },
        orderBy: { weekStart: 'asc' },
        omit: { studentId: true },
      }),
      this.prisma.studentBadge.findMany({
        where: { studentId: user.id },
        orderBy: { unlockedAt: 'asc' },
        omit: { studentId: true },
      }),
    ]);
    return { estado: state, semanas: weeks, badges };
  }

  /** Nada a apagar: sequência e badges ficam presos à conta anonimizada. */
  erase(): Promise<void> {
    return Promise.resolve();
  }
}
