import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../platform/database/index.js';
import type { PersonalDataSource } from '../identity/index.js';

/** Vínculos do titular e convites que o treinador criou (sem o e-mail de quem foi convidado). */
@Injectable()
export class LinkingPersonalData implements PersonalDataSource {
  readonly section = 'vinculos';

  constructor(private readonly prisma: PrismaService) {}

  async collect(user: { id: string; role: 'TRAINER' | 'STUDENT' }): Promise<unknown> {
    const links = await this.prisma.link.findMany({
      where: user.role === 'TRAINER' ? { trainerId: user.id } : { studentId: user.id },
      orderBy: { startedAt: 'asc' },
      select: {
        id: true,
        status: true,
        startedAt: true,
        endedAt: true,
        endedBy: true,
        ...(user.role === 'STUDENT' && { trainer: { select: { name: true } } }),
      },
    });
    if (user.role === 'STUDENT') return { vinculos: links };
    const invites = await this.prisma.invite.findMany({
      where: { trainerId: user.id },
      orderBy: { createdAt: 'asc' },
      select: { code: true, status: true, createdAt: true, expiresAt: true, usedAt: true },
    });
    return { vinculos: links, convites: invites };
  }
}
