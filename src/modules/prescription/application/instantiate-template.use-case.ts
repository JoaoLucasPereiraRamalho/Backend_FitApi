import { Inject, Injectable } from '@nestjs/common';
import {
  CLOCK,
  ID_GENERATOR,
  type Clock,
  type IdGenerator,
} from '../../../platform/clock-and-ids/index.js';
import { UnitOfWork } from '../../../platform/database/index.js';
import type { AuthenticatedUser } from '../../../shared-kernel/auth/index.js';
import { ExerciseQueries } from '../../library/index.js';
import { cloneContent } from '../domain/clone.js';
import { Mesocycle } from '../domain/mesocycle.js';
import type { CloneResult } from './clone-mesocycle.use-case.js';
import { isUsableBy, MesocycleAccess } from './mesocycle-access.js';
import { MesocycleViews } from './mesocycle-view.js';
import { MESOCYCLE_REPOSITORY, type MesocycleRepository } from './ports/mesocycle.repository.js';
import { TEMPLATE_REPOSITORY, type TemplateRepository } from './ports/template.repository.js';
import { assertOwnsTemplate } from './template-access.js';

/**
 * POST /templates/:id/instantiate: rascunho novo e independente para um aluno do treinador.
 * Exercício que deixou de estar disponível desde que o modelo foi salvo fica de fora e é
 * informado, como no clone.
 */
@Injectable()
export class InstantiateTemplateUseCase {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(TEMPLATE_REPOSITORY) private readonly templates: TemplateRepository,
    @Inject(MESOCYCLE_REPOSITORY) private readonly mesocycles: MesocycleRepository,
    private readonly access: MesocycleAccess,
    private readonly exercises: ExerciseQueries,
    private readonly views: MesocycleViews,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(ID_GENERATOR) private readonly ids: IdGenerator,
  ) {}

  async execute(
    user: AuthenticatedUser,
    templateId: string,
    input: { studentId: string; name?: string },
  ): Promise<CloneResult> {
    const template = assertOwnsTemplate(
      user,
      await this.uow.run((tx) => this.templates.findById(tx, templateId)),
    );
    const scope = await this.access.creatorScope(user, input.studentId);
    const source = template.toContent(input.name);
    const cards = await this.exercises.cards(
      source.sessions.flatMap((s) => s.items.map((i) => i.exerciseId)),
    );
    const { content, removed } = cloneContent(source, {
      newId: () => this.ids.next(),
      usable: (exerciseId) => isUsableBy(cards.get(exerciseId), scope.ownerId),
    });
    const draft = Mesocycle.draft({
      id: this.ids.next(),
      ...scope,
      content,
      now: this.clock.now(),
    });
    await this.uow.run((tx) => this.mesocycles.save(tx, draft));
    return {
      ...(await this.views.detail(draft)),
      removedItems: removed.map((item) => ({
        ...item,
        exerciseName: cards.get(item.exerciseId)?.name ?? null,
      })),
    };
  }
}
