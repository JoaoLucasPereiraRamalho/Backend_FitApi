import { Injectable } from '@nestjs/common';
import type { TrainerNote } from '../../generated/prisma/client.js';
import type { TransactionContext } from '../../platform/database/index.js';

export interface NewTrainerNote {
  id: string;
  trainerId: string;
  studentId: string;
  content: string;
  createdAt: Date;
}

/** Anotações privadas: sempre filtradas pelo treinador autor e pelo aluno. */
@Injectable()
export class TrainerNotesRepository {
  create(tx: TransactionContext, note: NewTrainerNote): Promise<TrainerNote> {
    return tx.trainerNote.create({ data: { ...note, updatedAt: note.createdAt } });
  }

  /** Mais recentes primeiro (pela criação); lê `limit + 1` para saber se há próxima página. */
  list(
    tx: TransactionContext,
    owner: { trainerId: string; studentId: string },
    options: { after?: { createdAt: Date; id: string }; limit: number },
  ): Promise<TrainerNote[]> {
    const { after, limit } = options;
    return tx.trainerNote.findMany({
      where: {
        ...owner,
        ...(after && {
          OR: [
            { createdAt: { lt: after.createdAt } },
            { createdAt: after.createdAt, id: { lt: after.id } },
          ],
        }),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
    });
  }

  /** Só altera a nota do próprio treinador sobre esse aluno; `null` se não existe para ele. */
  async update(
    tx: TransactionContext,
    owner: { id: string; trainerId: string; studentId: string },
    content: string,
    now: Date,
  ): Promise<TrainerNote | null> {
    const { count } = await tx.trainerNote.updateMany({
      where: owner,
      data: { content, updatedAt: now },
    });
    return count === 0 ? null : tx.trainerNote.findUnique({ where: { id: owner.id } });
  }

  async delete(
    tx: TransactionContext,
    owner: { id: string; trainerId: string; studentId: string },
  ): Promise<boolean> {
    const { count } = await tx.trainerNote.deleteMany({ where: owner });
    return count > 0;
  }
}
