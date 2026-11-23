import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../../platform/database/index.js';
import { OBJECT_STORAGE, type ObjectStorage } from '../../platform/storage/index.js';

/** Arquivos que o titular enviou (só os dados do arquivo; o conteúdo continua no armazenamento). */
@Injectable()
export class FilesPersonalData {
  readonly section = 'arquivos';

  constructor(
    private readonly prisma: PrismaService,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
  ) {}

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

  /**
   * Apaga do armazenamento os arquivos do titular (anexos do chat, documentos, envios do aluno).
   * A mídia de exercício do treinador fica: os exercícios continuam nas fichas dos alunos.
   */
  async erase(user: { id: string }, now: Date): Promise<void> {
    const files = await this.prisma.storedFile.findMany({
      where: { ownerId: user.id, deletedAt: null, purpose: { not: 'EXERCISE_MEDIA' } },
      select: { id: true, storageKey: true },
    });
    for (const file of files) await this.storage.delete(file.storageKey);
    await this.prisma.studentFile.deleteMany({ where: { studentId: user.id } });
    await this.prisma.storedFile.updateMany({
      where: { id: { in: files.map((file) => file.id) } },
      data: { deletedAt: now },
    });
  }
}
