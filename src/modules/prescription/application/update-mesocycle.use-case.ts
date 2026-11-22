import { Inject, Injectable } from '@nestjs/common';
import {
  CLOCK,
  ID_GENERATOR,
  type Clock,
  type IdGenerator,
} from '../../../platform/clock-and-ids/index.js';
import { UnitOfWork } from '../../../platform/database/index.js';
import type { AuthenticatedUser } from '../../../shared-kernel/auth/index.js';
import { MesocycleAccess } from './mesocycle-access.js';
import { toContent, type MesocycleInput } from './mesocycle-input.js';
import { MesocycleViews, type MesocycleView } from './mesocycle-view.js';
import { MESOCYCLE_REPOSITORY, type MesocycleRepository } from './ports/mesocycle.repository.js';

/**
 * PUT /mesocycles/:id: troca a árvore inteira do rascunho numa transação (salvamento automático
 * do construtor). A linha fica travada e a versão lida precisa ser a atual (409 se não for).
 */
@Injectable()
export class UpdateMesocycleUseCase {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(MESOCYCLE_REPOSITORY) private readonly mesocycles: MesocycleRepository,
    private readonly access: MesocycleAccess,
    private readonly views: MesocycleViews,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(ID_GENERATOR) private readonly ids: IdGenerator,
  ) {}

  async execute(
    user: AuthenticatedUser,
    mesocycleId: string,
    input: MesocycleInput & { version: number },
  ): Promise<MesocycleView> {
    const content = toContent(input, this.ids);
    const current = await this.uow.run((tx) => this.mesocycles.findById(tx, mesocycleId));
    await this.access.assertCanManage(user, current);
    await this.access.assertExercisesUsable(content, user.id);
    const saved = await this.uow.run(async (tx) => {
      const mesocycle = await this.access.assertCanManage(
        user,
        await this.mesocycles.findByIdForUpdate(tx, mesocycleId),
      );
      mesocycle.edit(content, this.clock.now(), input.version);
      await this.mesocycles.save(tx, mesocycle);
      return mesocycle;
    });
    return this.views.detail(saved);
  }
}
