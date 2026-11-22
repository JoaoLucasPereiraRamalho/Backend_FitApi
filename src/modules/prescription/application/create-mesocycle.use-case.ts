import { Inject, Injectable } from '@nestjs/common';
import {
  CLOCK,
  ID_GENERATOR,
  type Clock,
  type IdGenerator,
} from '../../../platform/clock-and-ids/index.js';
import { UnitOfWork } from '../../../platform/database/index.js';
import type { AuthenticatedUser } from '../../../shared-kernel/auth/index.js';
import { Mesocycle } from '../domain/mesocycle.js';
import { MesocycleAccess } from './mesocycle-access.js';
import { toContent, type MesocycleInput } from './mesocycle-input.js';
import { MesocycleViews, type MesocycleView } from './mesocycle-view.js';
import { MESOCYCLE_REPOSITORY, type MesocycleRepository } from './ports/mesocycle.repository.js';

/** POST /mesocycles: cria um rascunho (pode estar incompleto). */
@Injectable()
export class CreateMesocycleUseCase {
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
    input: MesocycleInput & { studentId?: string },
  ): Promise<MesocycleView> {
    const scope = await this.access.creatorScope(user, input.studentId);
    const mesocycle = Mesocycle.draft({
      id: this.ids.next(),
      ...scope,
      content: toContent(input, this.ids),
      now: this.clock.now(),
    });
    await this.access.assertExercisesUsable(mesocycle.snapshot, scope.ownerId);
    await this.uow.run((tx) => this.mesocycles.save(tx, mesocycle));
    return this.views.detail(mesocycle);
  }
}
