import { Injectable } from '@nestjs/common';
import { UnitOfWork } from '../../platform/database/index.js';
import { NotFoundError } from '../../shared-kernel/errors/index.js';
import { LinksRepository } from './links.repository.js';

/** Vínculo visto de fora do módulo (ex.: a conversa do chat é uma por vínculo). */
export interface LinkSummary {
  linkId: string;
  trainerId: string;
  studentId: string;
  active: boolean;
  startedAt: Date;
}

const toSummary = (link: {
  id: string;
  trainerId: string;
  studentId: string;
  status: string;
  startedAt: Date;
}): LinkSummary => ({
  linkId: link.id,
  trainerId: link.trainerId,
  studentId: link.studentId,
  active: link.status === 'ACTIVE',
  startedAt: link.startedAt,
});

/** Consultas de vínculo para outros módulos (API pública, via index.ts). */
@Injectable()
export class LinkingQueries {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly links: LinksRepository,
  ) {}

  async isTrainerOf(trainerId: string, studentId: string): Promise<boolean> {
    return (await this.uow.run((tx) => this.links.findActive(tx, trainerId, studentId))) !== null;
  }

  /** Desde quando o vínculo ativo existe, ou `null` se não há vínculo (posse de quem chama). */
  async activeLinkSince(trainerId: string, studentId: string): Promise<Date | null> {
    const link = await this.uow.run((tx) => this.links.findActive(tx, trainerId, studentId));
    return link?.startedAt ?? null;
  }

  /** Alunos com vínculo ativo com o treinador e desde quando. */
  async activeStudentsOf(trainerId: string): Promise<{ studentId: string; since: Date }[]> {
    const links = await this.uow.run((tx) => this.links.listActiveByTrainer(tx, trainerId));
    return links.map((link) => ({ studentId: link.studentId, since: link.startedAt }));
  }

  /**
   * Alunos cujo vínculo com o treinador terminou a partir de `since` e que não voltaram a ter
   * vínculo ativo com ele (o histórico fica, RN02). Um por aluno: o encerramento mais recente.
   */
  async recentlyEndedStudentsOf(
    trainerId: string,
    since: Date,
  ): Promise<{ studentId: string; since: Date; endedAt: Date }[]> {
    const { active, ended } = await this.uow.run(async (tx) => ({
      active: await this.links.listActiveByTrainer(tx, trainerId),
      ended: await this.links.listEndedByTrainerSince(tx, trainerId, since),
    }));
    const activeIds = new Set(active.map((link) => link.studentId));
    const seen = new Set<string>();
    return ended.flatMap((link) => {
      if (activeIds.has(link.studentId) || seen.has(link.studentId) || !link.endedAt) return [];
      seen.add(link.studentId);
      return [{ studentId: link.studentId, since: link.startedAt, endedAt: link.endedAt }];
    });
  }

  /** Treinador com vínculo ativo com o aluno, ou `null` para aluno autônomo. */
  async activeTrainerOf(studentId: string): Promise<string | null> {
    const link = await this.uow.run((tx) => this.links.findActiveByStudent(tx, studentId));
    return link?.trainerId ?? null;
  }

  /**
   * Regra de propriedade: o treinador só vê aluno com quem tem vínculo ativo. Sem vínculo,
   * 404, como se o aluno não existisse (nunca 403, que confirmaria a existência).
   */
  async assertTrainerOwnsStudent(trainerId: string, studentId: string): Promise<void> {
    if (!(await this.isTrainerOf(trainerId, studentId))) throw new NotFoundError();
  }

  /** Vínculos do usuário (como treinador ou aluno), ativos e encerrados, mais recentes antes. */
  async linksOf(userId: string): Promise<LinkSummary[]> {
    return (await this.uow.run((tx) => this.links.listByParticipant(tx, userId))).map(toSummary);
  }

  async linkById(linkId: string): Promise<LinkSummary | null> {
    const link = await this.uow.run((tx) => this.links.findById(tx, linkId));
    return link ? toSummary(link) : null;
  }
}
