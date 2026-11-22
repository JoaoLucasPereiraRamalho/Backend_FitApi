import { Inject, Injectable } from '@nestjs/common';
import {
  CLOCK,
  ID_GENERATOR,
  type Clock,
  type IdGenerator,
} from '../../../platform/clock-and-ids/index.js';
import { UnitOfWork } from '../../../platform/database/index.js';
import type { AuthenticatedUser } from '../../../shared-kernel/auth/index.js';
import { Template } from '../domain/template.js';
import { MesocycleAccess } from './mesocycle-access.js';
import { MESOCYCLE_REPOSITORY, type MesocycleRepository } from './ports/mesocycle.repository.js';
import { TEMPLATE_REPOSITORY, type TemplateRepository } from './ports/template.repository.js';
import { TemplateViews, type TemplateView } from './template-view.js';

/** POST /templates: guarda a estrutura de uma ficha do treinador como modelo (RF-W07). */
@Injectable()
export class CreateTemplateUseCase {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(MESOCYCLE_REPOSITORY) private readonly mesocycles: MesocycleRepository,
    @Inject(TEMPLATE_REPOSITORY) private readonly templates: TemplateRepository,
    private readonly access: MesocycleAccess,
    private readonly views: TemplateViews,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(ID_GENERATOR) private readonly ids: IdGenerator,
  ) {}

  async execute(
    user: AuthenticatedUser,
    input: { name: string; description: string | null; fromMesocycleId: string },
  ): Promise<TemplateView> {
    const source = await this.access.assertCanManage(
      user,
      await this.uow.run((tx) => this.mesocycles.findById(tx, input.fromMesocycleId)),
    );
    const template = Template.fromMesocycle({
      id: this.ids.next(),
      ownerId: user.id,
      name: input.name,
      description: input.description,
      source: source.snapshot,
      now: this.clock.now(),
    });
    await this.uow.run((tx) => this.templates.save(tx, template));
    return this.views.detail(template);
  }
}
