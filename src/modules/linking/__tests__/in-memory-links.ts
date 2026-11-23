import type { Link, LinkEndedBy } from '../../../generated/prisma/client.js';
import type { TransactionContext } from '../../../platform/database/index.js';
import { AlreadyLinkedError } from '../linking.errors.js';
import type { NewLink } from '../links.repository.js';

/** Tabela de vínculos em memória; imita o índice parcial de um vínculo ativo por aluno. */
export class InMemoryLinks {
  rows: Link[] = [];

  readonly repository = {
    create: (_tx: TransactionContext, link: NewLink): Promise<Link> => {
      if (this.rows.some((row) => row.studentId === link.studentId && row.status === 'ACTIVE')) {
        return Promise.reject(new AlreadyLinkedError());
      }
      const row: Link = { ...link, status: 'ACTIVE', endedAt: null, endedBy: null };
      this.rows.push(row);
      return Promise.resolve(row);
    },
    findActiveByStudent: (_tx: TransactionContext, studentId: string): Promise<Link | null> =>
      Promise.resolve(
        this.rows.find((row) => row.studentId === studentId && row.status === 'ACTIVE') ?? null,
      ),
    findActive: (
      _tx: TransactionContext,
      trainerId: string,
      studentId: string,
    ): Promise<Link | null> =>
      Promise.resolve(
        this.rows.find(
          (row) =>
            row.trainerId === trainerId && row.studentId === studentId && row.status === 'ACTIVE',
        ) ?? null,
      ),
    listByParticipant: (_tx: TransactionContext, userId: string): Promise<Link[]> =>
      Promise.resolve(
        this.rows
          .filter((row) => row.trainerId === userId || row.studentId === userId)
          .sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime() || (a.id < b.id ? 1 : -1)),
      ),
    findById: (_tx: TransactionContext, id: string): Promise<Link | null> =>
      Promise.resolve(this.rows.find((row) => row.id === id) ?? null),
    listActiveByTrainer: (_tx: TransactionContext, trainerId: string): Promise<Link[]> =>
      Promise.resolve(
        this.rows.filter((row) => row.trainerId === trainerId && row.status === 'ACTIVE'),
      ),
    listEndedByTrainerSince: (
      _tx: TransactionContext,
      trainerId: string,
      since: Date,
    ): Promise<Link[]> =>
      Promise.resolve(
        this.rows
          .filter(
            (row) =>
              row.trainerId === trainerId &&
              row.status === 'ENDED' &&
              row.endedAt !== null &&
              row.endedAt >= since,
          )
          .sort((a, b) => (b.endedAt?.getTime() ?? 0) - (a.endedAt?.getTime() ?? 0)),
      ),
    end: (
      _tx: TransactionContext,
      id: string,
      endedBy: LinkEndedBy,
      now: Date,
    ): Promise<boolean> => {
      const row = this.rows.find((link) => link.id === id && link.status === 'ACTIVE');
      if (!row) return Promise.resolve(false);
      Object.assign(row, { status: 'ENDED', endedAt: now, endedBy });
      return Promise.resolve(true);
    },
  };
}
