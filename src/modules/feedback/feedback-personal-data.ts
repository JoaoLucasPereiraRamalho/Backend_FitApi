import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../platform/database/index.js';
import type { PersonalDataSource } from '../identity/index.js';

@Injectable()
export class FeedbackPersonalData implements PersonalDataSource {
  readonly section = 'feedback';

  constructor(private readonly prisma: PrismaService) {}

  collect(user: { id: string }): Promise<unknown> {
    return this.prisma.feedback.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: 'asc' },
      select: { category: true, message: true, screen: true, createdAt: true },
    });
  }

  async erase(user: { id: string }): Promise<void> {
    await this.prisma.feedback.deleteMany({ where: { userId: user.id } });
  }
}
