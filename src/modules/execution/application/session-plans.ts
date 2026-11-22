import { Injectable } from '@nestjs/common';
import { ExerciseQueries } from '../../library/index.js';
import { PrescribedSessionQuery, type PrescribedSessionInfo } from '../../prescription/index.js';
import type { SessionPlan } from '../domain/executed-session.js';

export interface ResolvedPlan {
  plan: SessionPlan;
  info: PrescribedSessionInfo;
}

/**
 * Monta o que a sessão prescrita permite (itens, séries e alternativas aprovadas) a partir das
 * APIs públicas de prescription e library. A ficha não é copiada para a execução (RN05).
 */
@Injectable()
export class SessionPlans {
  constructor(
    private readonly prescriptions: PrescribedSessionQuery,
    private readonly exercises: ExerciseQueries,
  ) {}

  async resolve(studentId: string, prescribedSessionId: string): Promise<ResolvedPlan | null> {
    const info = await this.prescriptions.forStudent(studentId, prescribedSessionId);
    return info ? { info, plan: await this.planOf(info) } : null;
  }

  async planOf(info: PrescribedSessionInfo): Promise<SessionPlan> {
    const alternatives = await this.exercises.alternativeIds(
      info.items.map((item) => item.exerciseId),
      info.ownerId,
    );
    return {
      prescribedSessionId: info.prescribedSessionId,
      items: info.items.map((item) => ({
        prescribedItemId: item.prescribedItemId,
        exerciseId: item.exerciseId,
        sets: item.sets,
        alternativeIds: alternatives.get(item.exerciseId) ?? [],
      })),
    };
  }
}
