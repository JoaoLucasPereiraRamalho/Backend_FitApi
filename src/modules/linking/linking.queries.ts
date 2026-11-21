import { Injectable } from '@nestjs/common';
import { UnitOfWork } from '../../platform/database/index.js';
import { NotFoundError } from '../../shared-kernel/errors/index.js';
import { LinksRepository } from './links.repository.js';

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
}
