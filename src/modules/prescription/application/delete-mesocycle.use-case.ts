import { Inject, Injectable } from '@nestjs/common';
import { UnitOfWork } from '../../../platform/database/index.js';
import type { AuthenticatedUser } from '../../../shared-kernel/auth/index.js';
import { MesocycleAccess } from './mesocycle-access.js';
import { MESOCYCLE_REPOSITORY, type MesocycleRepository } from './ports/mesocycle.repository.js';

/** DELETE /mesocycles/:id: só rascunho; ativa e arquivada são histórico do aluno. */
@Injectable()
export class DeleteMesocycleUseCase {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(MESOCYCLE_REPOSITORY) private readonly mesocycles: MesocycleRepository,
    private readonly access: MesocycleAccess,
  ) {}

  async execute(user: AuthenticatedUser, mesocycleId: string): Promise<void> {
    const current = await this.uow.run((tx) => this.mesocycles.findById(tx, mesocycleId));
    await this.access.assertCanManage(user, current);
    await this.uow.run(async (tx) => {
      const mesocycle = await this.mesocycles.findByIdForUpdate(tx, mesocycleId);
      if (!mesocycle) return;
      mesocycle.assertDeletable();
      await this.mesocycles.delete(tx, mesocycleId);
    });
  }
}
