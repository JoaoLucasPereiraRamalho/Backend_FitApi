import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../platform/database/index.js';
import type { PersonalDataSource } from '../identity/index.js';

@Injectable()
export class NotificationsPersonalData implements PersonalDataSource {
  readonly section = 'notificacoes';

  constructor(private readonly prisma: PrismaService) {}

  collect(user: { id: string }): Promise<unknown> {
    return this.prisma.notification.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: 'asc' },
      select: { type: true, title: true, body: true, createdAt: true, readAt: true },
    });
  }

  async erase(user: { id: string }): Promise<void> {
    await this.prisma.notification.deleteMany({ where: { userId: user.id } });
  }
}
