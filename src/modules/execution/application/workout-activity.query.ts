import { Inject, Injectable } from '@nestjs/common';
import { UnitOfWork } from '../../../platform/database/index.js';
import {
  SESSION_HISTORY_REPOSITORY,
  type WorkoutActivity,
  type WorkoutActivityRepository,
} from './ports/session-history.repository.js';

/** Último treino e último RPE alto de cada aluno, numa consulta (API pública para students). */
@Injectable()
export class WorkoutActivityQuery {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(SESSION_HISTORY_REPOSITORY) private readonly sessions: WorkoutActivityRepository,
  ) {}

  activityOf(
    studentIds: string[],
    highRpe: { minRpe: number; since: Date },
  ): Promise<Map<string, WorkoutActivity>> {
    const unique = [...new Set(studentIds)];
    if (unique.length === 0) return Promise.resolve(new Map<string, WorkoutActivity>());
    return this.uow.run((tx) => this.sessions.activityOf(tx, unique, highRpe));
  }
}
