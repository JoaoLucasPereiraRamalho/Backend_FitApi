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
import { cloneContent, type RemovedItem } from '../domain/clone.js';
import { Mesocycle } from '../domain/mesocycle.js';
import { MesocycleAccess } from './mesocycle-access.js';
import { MesocycleViews, type MesocycleView } from './mesocycle-view.js';
import { MESOCYCLE_REPOSITORY, type MesocycleRepository } from './ports/mesocycle.repository.js';

export interface CloneResult extends MesocycleView {
  /** Itens que ficaram de fora porque o exercício não está mais disponível. */
  removedItems: (RemovedItem & { exerciseName: string | null })[];
}

/**
 * POST /mesocycles/:id/clone: rascunho novo, com ids novos, a partir de qualquer ficha do dono
 * (ativa, arquivada ou rascunho), para o mesmo aluno ou outro aluno do treinador. É também como
 * se cria a nova versão de uma ficha ativa (RN05): a ativa não muda; o rascunho derivado, quando
 * ativado, arquiva a anterior.
 */
@Injectable()
export class CloneMesocycleUseCase {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(MESOCYCLE_REPOSITORY) private readonly mesocycles: MesocycleRepository,
    private readonly access: MesocycleAccess,
    private readonly exercises: ExerciseQueries,
    private readonly views: MesocycleViews,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(ID_GENERATOR) private readonly ids: IdGenerator,
  ) {}

  async execute(
    user: AuthenticatedUser,
    sourceId: string,
    input: { studentId?: string; name?: string },
  ): Promise<CloneResult> {
    const source = await this.access.assertCanManage(
      user,
      await this.uow.run((tx) => this.mesocycles.findById(tx, sourceId)),
    );
    const scope = await this.access.creatorScope(
      user,
      input.studentId ?? source.snapshot.studentId,
    );
    const exerciseIds = source.snapshot.sessions.flatMap((s) => s.items.map((i) => i.exerciseId));
    const cards = await this.exercises.cards(exerciseIds);
    const { content, removed } = cloneContent(source.snapshot, {
      newId: () => this.ids.next(),
      name: input.name,
      usable: (exerciseId) => {
        const card = cards.get(exerciseId);
        return (
          !!card && !card.archived && (card.ownerId === null || card.ownerId === scope.ownerId)
        );
      },
    });
    const clone = Mesocycle.draft({
      id: this.ids.next(),
      ...scope,
      clonedFromId: source.id,
      content,
      now: this.clock.now(),
    });
    await this.uow.run((tx) => this.mesocycles.save(tx, clone));
    return {
      ...(await this.views.detail(clone)),
      removedItems: removed.map((item) => ({
        ...item,
        exerciseName: cards.get(item.exerciseId)?.name ?? null,
      })),
    };
  }
}
