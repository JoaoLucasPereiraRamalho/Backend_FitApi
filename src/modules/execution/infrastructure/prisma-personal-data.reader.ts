import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../platform/database/index.js';
import type { PersonalDataSource } from '../../identity/index.js';

/** Treinos executados pelo aluno, com as séries e as observações, mais antigos primeiro. */
@Injectable()
export class ExecutionPersonalData implements PersonalDataSource {
  readonly section = 'treinos';

  constructor(private readonly prisma: PrismaService) {}

  async collect(user: { id: string; role: 'TRAINER' | 'STUDENT' }): Promise<unknown> {
    if (user.role !== 'STUDENT') return null;
    return this.prisma.executedSession.findMany({
      where: { studentId: user.id, deletedAt: null },
      orderBy: { startedAt: 'asc' },
      omit: { studentId: true, deletedAt: true },
      include: {
        items: { omit: { sessionId: true } },
        sets: { orderBy: { completedAt: 'asc' }, omit: { sessionId: true } },
      },
    });
  }

  /** Os treinos ficam, sem as observações escritas pelo aluno (o resto não identifica ninguém). */
  async erase(user: { id: string; role: 'TRAINER' | 'STUDENT' }): Promise<void> {
    if (user.role !== 'STUDENT') return;
    await this.prisma.executedItem.updateMany({
      where: { session: { studentId: user.id }, note: { not: null } },
      data: { note: null },
    });
  }
}
