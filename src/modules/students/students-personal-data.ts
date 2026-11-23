import { Inject, Injectable } from '@nestjs/common';
import { FIELD_CIPHER, type FieldCipher } from '../../platform/crypto/index.js';
import { PrismaService } from '../../platform/database/index.js';
import type { PersonalDataSource } from '../identity/index.js';
import { revealContent } from './anamnesis-storage.js';

/**
 * Dados de saúde do aluno, decifrados (são dele): versões da anamnese, medidas e quem leu. As
 * anotações do treinador ficam fora: são registros do treinador, não do titular.
 */
@Injectable()
export class StudentsPersonalData implements PersonalDataSource {
  readonly section = 'saude';

  constructor(
    private readonly prisma: PrismaService,
    @Inject(FIELD_CIPHER) private readonly cipher: FieldCipher,
  ) {}

  async collect(user: { id: string; role: 'TRAINER' | 'STUDENT' }): Promise<unknown> {
    if (user.role !== 'STUDENT') return null;
    const [anamnesis, measurements, reads] = await Promise.all([
      this.prisma.anamnesisVersion.findMany({
        where: { anamnesis: { studentId: user.id } },
        orderBy: { number: 'asc' },
        select: {
          number: true,
          content: true,
          createdAt: true,
          author: { select: { role: true } },
        },
      }),
      this.prisma.bodyMeasurement.findMany({
        where: { studentId: user.id },
        orderBy: { measuredAt: 'asc' },
        omit: { studentId: true },
      }),
      this.prisma.healthDataAccess.findMany({
        where: { studentId: user.id },
        orderBy: { readAt: 'asc' },
        select: { resource: true, readAt: true, reader: { select: { name: true, role: true } } },
      }),
    ]);
    return {
      anamnese: anamnesis.map((version) => ({
        versao: version.number,
        criadaEm: version.createdAt,
        autor: version.author.role === 'STUDENT' ? 'ALUNO' : 'TREINADOR',
        conteudo: revealContent(version.content, this.cipher, user.id),
      })),
      medidas: measurements,
      leiturasDosDadosDeSaude: reads,
    };
  }

  /** Dados de saúde do aluno e anotações (sobre ele ou escritas pelo treinador que sai). */
  async erase(user: { id: string; role: 'TRAINER' | 'STUDENT' }): Promise<void> {
    if (user.role === 'TRAINER') {
      await this.prisma.trainerNote.deleteMany({ where: { trainerId: user.id } });
      return;
    }
    await this.prisma.$transaction([
      this.prisma.anamnesisVersion.deleteMany({ where: { anamnesis: { studentId: user.id } } }),
      this.prisma.anamnesis.deleteMany({ where: { studentId: user.id } }),
      this.prisma.bodyMeasurement.deleteMany({ where: { studentId: user.id } }),
      this.prisma.healthDataAccess.deleteMany({ where: { studentId: user.id } }),
      this.prisma.trainerNote.deleteMany({ where: { studentId: user.id } }),
    ]);
  }
}
