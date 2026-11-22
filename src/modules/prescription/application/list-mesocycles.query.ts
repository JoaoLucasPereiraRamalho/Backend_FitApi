import { Inject, Injectable } from '@nestjs/common';
import { UnitOfWork } from '../../../platform/database/index.js';
import type { AuthenticatedUser } from '../../../shared-kernel/auth/index.js';
import { ValidationError } from '../../../shared-kernel/errors/index.js';
import { LinkingQueries } from '../../linking/index.js';
import type { MesocycleStatus } from '../domain/mesocycle.js';
import { MesocycleViews, type MesocycleSummaryView } from './mesocycle-view.js';
import { MESOCYCLE_REPOSITORY, type MesocycleRepository } from './ports/mesocycle.repository.js';

/**
 * GET /mesocycles?studentId=&status=: o histórico de fichas do aluno (aba Treinos). O treinador
 * vê as fichas que ele prescreveu para um aluno dele; o aluno autônomo, as próprias.
 */
@Injectable()
export class ListMesocyclesQuery {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(MESOCYCLE_REPOSITORY) private readonly mesocycles: MesocycleRepository,
    private readonly linking: LinkingQueries,
    private readonly views: MesocycleViews,
  ) {}

  async execute(
    user: AuthenticatedUser,
    query: { studentId?: string; status?: MesocycleStatus },
  ): Promise<MesocycleSummaryView[]> {
    let studentId = user.id;
    if (user.role === 'TRAINER') {
      if (!query.studentId) {
        throw new ValidationError([
          { field: 'studentId', rule: 'required', message: 'Informe o aluno.' },
        ]);
      }
      await this.linking.assertTrainerOwnsStudent(user.id, query.studentId);
      studentId = query.studentId;
    }
    const rows = await this.uow.run((tx) =>
      this.mesocycles.listForStudent(tx, studentId, query.status),
    );
    return rows
      .filter((mesocycle) => mesocycle.snapshot.ownerId === user.id)
      .map((mesocycle) => this.views.summary(mesocycle));
  }
}
