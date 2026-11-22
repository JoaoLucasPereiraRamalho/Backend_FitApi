import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../../platform/clock-and-ids/index.js';
import { UnitOfWork } from '../../../platform/database/index.js';
import type { AuthenticatedUser } from '../../../shared-kernel/auth/index.js';
import { MesocycleAccess } from './mesocycle-access.js';
import { MesocycleViews, type MesocycleView } from './mesocycle-view.js';
import { MESOCYCLE_REPOSITORY, type MesocycleRepository } from './ports/mesocycle.repository.js';

/**
 * POST /mesocycles/:id/archive: encerra a ficha ativa sem pôr outra no lugar (o aluno fica sem
 * treino ativo). Arquivar de novo não muda nada; rascunho que nunca ativou é 409.
 */
@Injectable()
export class ArchiveMesocycleUseCase {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(MESOCYCLE_REPOSITORY) private readonly mesocycles: MesocycleRepository,
    private readonly access: MesocycleAccess,
    private readonly views: MesocycleViews,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(user: AuthenticatedUser, mesocycleId: string): Promise<MesocycleView> {
    await this.access.assertCanManage(
      user,
      await this.uow.run((tx) => this.mesocycles.findById(tx, mesocycleId)),
    );
    const archived = await this.uow.run(async (tx) => {
      const mesocycle = await this.access.assertCanManage(
        user,
        await this.mesocycles.findByIdForUpdate(tx, mesocycleId),
      );
      if (mesocycle.archive(this.clock.now())) await this.mesocycles.save(tx, mesocycle);
      return mesocycle;
    });
    return this.views.detail(archived);
  }
}
