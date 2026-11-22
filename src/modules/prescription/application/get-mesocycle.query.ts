import { Inject, Injectable } from '@nestjs/common';
import { UnitOfWork } from '../../../platform/database/index.js';
import type { AuthenticatedUser } from '../../../shared-kernel/auth/index.js';
import { MesocycleAccess } from './mesocycle-access.js';
import { MesocycleViews, type MesocycleView } from './mesocycle-view.js';
import { MESOCYCLE_REPOSITORY, type MesocycleRepository } from './ports/mesocycle.repository.js';

/** GET /mesocycles/:id: o dono ou o aluno da ficha; somente leitura se não for rascunho. */
@Injectable()
export class GetMesocycleQuery {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(MESOCYCLE_REPOSITORY) private readonly mesocycles: MesocycleRepository,
    private readonly access: MesocycleAccess,
    private readonly views: MesocycleViews,
  ) {}

  async execute(user: AuthenticatedUser, mesocycleId: string): Promise<MesocycleView> {
    const mesocycle = await this.uow.run((tx) => this.mesocycles.findById(tx, mesocycleId));
    return this.views.detail(await this.access.assertCanRead(user, mesocycle));
  }
}
