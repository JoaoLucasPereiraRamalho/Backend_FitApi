import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import type { TransactionContext } from '../../platform/database/index.js';

export interface StoredAnamnesisVersion {
  number: number;
  content: Prisma.JsonValue;
  authorId: string;
  createdAt: Date;
}

@Injectable()
export class AnamnesisRepository {
  /** Versão mais recente do aluno, ou `null` se ele nunca preencheu. */
  async findCurrent(
    tx: TransactionContext,
    studentId: string,
  ): Promise<StoredAnamnesisVersion | null> {
    const anamnesis = await tx.anamnesis.findUnique({
      where: { studentId },
      select: {
        versions: {
          orderBy: { number: 'desc' },
          take: 1,
          select: { number: true, content: true, authorId: true, createdAt: true },
        },
      },
    });
    return anamnesis?.versions[0] ?? null;
  }

  /**
   * Grava uma versão nova (a anterior fica no histórico). A primeira cria a anamnese; o número
   * único por anamnese (anamnesis_versions_anamnesis_id_number_key) resolve salvamentos simultâneos.
   */
  async addVersion(
    tx: TransactionContext,
    input: {
      anamnesisId: string;
      versionId: string;
      studentId: string;
      authorId: string;
      content: Prisma.InputJsonValue;
      now: Date;
    },
  ): Promise<StoredAnamnesisVersion> {
    const anamnesis = await tx.anamnesis.upsert({
      where: { studentId: input.studentId },
      create: {
        id: input.anamnesisId,
        studentId: input.studentId,
        createdAt: input.now,
        updatedAt: input.now,
      },
      update: { updatedAt: input.now },
      select: {
        id: true,
        versions: { orderBy: { number: 'desc' }, take: 1, select: { number: true } },
      },
    });
    return tx.anamnesisVersion.create({
      data: {
        id: input.versionId,
        anamnesisId: anamnesis.id,
        number: (anamnesis.versions[0]?.number ?? 0) + 1,
        content: input.content,
        authorId: input.authorId,
        createdAt: input.now,
      },
      select: { number: true, content: true, authorId: true, createdAt: true },
    });
  }
}
