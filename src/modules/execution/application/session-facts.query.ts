import { Inject, Injectable } from '@nestjs/common';
import { UnitOfWork, type TransactionContext } from '../../../platform/database/index.js';
import type { LocalDate } from '../../../shared-kernel/types/index.js';
import { ExerciseQueries } from '../../library/index.js';
import {
  SESSION_FACTS_READER,
  type FinishedSessionRow,
  type SessionFactsReader,
} from './ports/session-facts.reader.js';

/** Sessão finalizada com as séries dos exercícios base de força (os que têm badgeKey, RN10). */
export interface SessionFacts extends Omit<FinishedSessionRow, 'sets'> {
  strengthSets: {
    setId: string;
    exerciseBadgeKey: string;
    loadKg: number;
    reps: number;
    completedAt: Date;
  }[];
}

/**
 * Fatos das sessões do aluno para a gamificação (API pública). Recebe a transação de quem chama,
 * para o gancho da finalização enxergar a sessão que acabou de ser gravada.
 */
@Injectable()
export class SessionFactsQuery {
  constructor(
    @Inject(SESSION_FACTS_READER) private readonly reader: SessionFactsReader,
    private readonly exercises: ExerciseQueries,
    private readonly uow: UnitOfWork,
  ) {}

  /** Página de alunos com sessão finalizada (backfill da gamificação), em ordem de id. */
  studentsWithFinishedSessions(after: string | null, limit: number): Promise<string[]> {
    return this.uow.run((tx) => this.reader.studentsWithFinished(tx, after, limit));
  }

  async factsOf(
    tx: TransactionContext,
    studentId: string,
    range?: { from: LocalDate; to: LocalDate },
  ): Promise<SessionFacts[]> {
    const rows = await this.reader.finishedOf(tx, studentId, range);
    const badgeKeys = await this.exercises.badgeKeys(
      rows.flatMap((row) => row.sets.map((set) => set.exerciseId)),
    );
    return rows.map(({ sets, ...session }) => ({
      ...session,
      strengthSets: sets.flatMap((set) => {
        const exerciseBadgeKey = badgeKeys.get(set.exerciseId);
        return exerciseBadgeKey
          ? [
              {
                setId: set.setId,
                exerciseBadgeKey,
                loadKg: set.loadKg,
                reps: set.reps,
                completedAt: set.completedAt,
              },
            ]
          : [];
      }),
    }));
  }
}
