import { Injectable } from '@nestjs/common';
import { ForbiddenRoleError, type AuthenticatedUser } from '../../../shared-kernel/auth/index.js';
import { NotFoundError, ValidationError } from '../../../shared-kernel/errors/index.js';
import { ExerciseQueries, type ExerciseCard } from '../../library/index.js';
import { LinkingQueries } from '../../linking/index.js';
import type { Mesocycle, MesocycleContent } from '../domain/mesocycle.js';

/** Exercício que o dono da ficha pode usar: existe, não está arquivado e é da base ou dele. */
export function isUsableBy(card: ExerciseCard | undefined, ownerId: string): boolean {
  return (
    card !== undefined && !card.archived && (card.ownerId === null || card.ownerId === ownerId)
  );
}

/**
 * Quem pode o quê com uma ficha (RN04): o dono (treinador com vínculo ativo com o aluno, ou o
 * aluno autônomo) gerencia; o aluno da ficha lê. O resto é 404, nunca 403.
 */
@Injectable()
export class MesocycleAccess {
  constructor(
    private readonly linking: LinkingQueries,
    private readonly exercises: ExerciseQueries,
  ) {}

  /** Para criar: treinador indica um aluno dele; aluno autônomo cria para si mesmo. */
  async creatorScope(
    user: AuthenticatedUser,
    studentId: string | undefined,
  ): Promise<{ ownerId: string; studentId: string }> {
    if (user.role === 'TRAINER') {
      if (!studentId) {
        throw new ValidationError([
          { field: 'studentId', rule: 'required', message: 'Informe o aluno da ficha.' },
        ]);
      }
      await this.linking.assertTrainerOwnsStudent(user.id, studentId);
      return { ownerId: user.id, studentId };
    }
    if (studentId && studentId !== user.id) throw new NotFoundError();
    // Aluno com treinador usa as fichas que o treinador prescreve.
    if ((await this.linking.activeTrainerOf(user.id)) !== null) throw new ForbiddenRoleError();
    return { ownerId: user.id, studentId: user.id };
  }

  /** Dono e, se for treinador, ainda com vínculo ativo com o aluno. */
  async assertCanManage(user: AuthenticatedUser, mesocycle: Mesocycle | null): Promise<Mesocycle> {
    if (!mesocycle || mesocycle.snapshot.ownerId !== user.id) throw new NotFoundError();
    if (user.role === 'TRAINER') {
      await this.linking.assertTrainerOwnsStudent(user.id, mesocycle.snapshot.studentId);
    }
    return mesocycle;
  }

  /** Leitura: quem gerencia e o aluno da ficha. */
  async assertCanRead(user: AuthenticatedUser, mesocycle: Mesocycle | null): Promise<Mesocycle> {
    if (mesocycle && mesocycle.snapshot.studentId === user.id) return mesocycle;
    return this.assertCanManage(user, mesocycle);
  }

  /**
   * Cada exercício precisa existir, não estar arquivado e ser visível ao dono da ficha (base ou
   * dele). Problema vira 422 no item (`sessions[0].items[1].exerciseId`).
   */
  async assertExercisesUsable(content: MesocycleContent, ownerId: string): Promise<void> {
    const ids = content.sessions.flatMap((session) => session.items.map((item) => item.exerciseId));
    const cards = await this.exercises.cards(ids);
    const issues = content.sessions.flatMap((session, s) =>
      session.items.flatMap((item, i) =>
        isUsableBy(cards.get(item.exerciseId), ownerId)
          ? []
          : [
              {
                field: `sessions[${s}].items[${i}].exerciseId`,
                rule: 'exercise',
                message: 'Exercício não encontrado na sua biblioteca.',
              },
            ],
      ),
    );
    if (issues.length > 0) throw new ValidationError(issues);
  }
}
