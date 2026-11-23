import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../platform/database/index.js';

/** Arquivos que o titular enviou (só os dados do arquivo; o conteúdo continua no armazenamento). */
@Injectable()
export class FilesPersonalData {
  readonly section = 'arquivos';

  constructor(private readonly prisma: PrismaService) {}

  collect(user: { id: string }): Promise<unknown> {
    return this.prisma.storedFile.findMany({
      where: { ownerId: user.id, deletedAt: null },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        purpose: true,
        fileName: true,
        contentType: true,
        sizeBytes: true,
        createdAt: true,
        studentFile: { select: { title: true } },
      },
    });
  }
}
