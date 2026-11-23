import { Injectable } from '@nestjs/common';
import type { Link, LinkEndedBy } from '../../generated/prisma/client.js';
import { isUniqueViolation, type TransactionContext } from '../../platform/database/index.js';
import { AlreadyLinkedError } from './linking.errors.js';

export interface NewLink {
  id: string;
  trainerId: string;
  studentId: string;
  inviteId: string | null;
  startedAt: Date;
}

@Injectable()
export class LinksRepository {
  /** O índice parcial links_one_active_per_student decide corridas: o segundo vínculo vira 409. */
  async create(tx: TransactionContext, link: NewLink): Promise<Link> {
    try {
      return await tx.link.create({ data: link });
    } catch (error) {
      if (isUniqueViolation(error, 'links_one_active_per_student', 'student_id')) {
        throw new AlreadyLinkedError();
      }
      throw error;
    }
  }

  findActiveByStudent(tx: TransactionContext, studentId: string): Promise<Link | null> {
    return tx.link.findFirst({ where: { studentId, status: 'ACTIVE' } });
  }

  findActive(tx: TransactionContext, trainerId: string, studentId: string): Promise<Link | null> {
    return tx.link.findFirst({ where: { trainerId, studentId, status: 'ACTIVE' } });
  }

  /** Encerra mantendo a linha (histórico); devolve false se já não estava ativo. */
  async end(tx: TransactionContext, id: string, endedBy: LinkEndedBy, now: Date): Promise<boolean> {
    const { count } = await tx.link.updateMany({
      where: { id, status: 'ACTIVE' },
      data: { status: 'ENDED', endedAt: now, endedBy },
    });
    return count === 1;
  }

  /** Vínculos ativos do treinador (a carteira); usa o índice (trainer_id, status). */
  listActiveByTrainer(tx: TransactionContext, trainerId: string): Promise<Link[]> {
    return tx.link.findMany({ where: { trainerId, status: 'ACTIVE' } });
  }

  /** Vínculos do treinador encerrados a partir de `since`, mais recentes primeiro. */
  listEndedByTrainerSince(tx: TransactionContext, trainerId: string, since: Date): Promise<Link[]> {
    return tx.link.findMany({
      where: { trainerId, status: 'ENDED', endedAt: { gte: since } },
      orderBy: { endedAt: 'desc' },
    });
  }

  /** Vínculos em que o usuário é treinador ou aluno, ativos ou encerrados, mais recentes antes. */
  listByParticipant(tx: TransactionContext, userId: string): Promise<Link[]> {
    return tx.link.findMany({
      where: { OR: [{ trainerId: userId }, { studentId: userId }] },
      orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
    });
  }

  findById(tx: TransactionContext, id: string): Promise<Link | null> {
    return tx.link.findUnique({ where: { id } });
  }
}
