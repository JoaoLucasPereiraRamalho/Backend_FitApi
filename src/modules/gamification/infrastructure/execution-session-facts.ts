import { Injectable } from '@nestjs/common';
import type { TransactionContext } from '../../../platform/database/index.js';
import { localDateOf } from '../../../shared-kernel/time/index.js';
import type { LocalDate } from '../../../shared-kernel/types/index.js';
import { SessionFactsQuery } from '../../execution/index.js';
import type { SessionFactsSource } from '../application/ports/session-facts.port.js';
import type { SessionFact } from '../domain/model.js';

/** Lê os fatos pela API pública de execution, nunca pelas tabelas dela. */
@Injectable()
export class ExecutionSessionFacts implements SessionFactsSource {
  constructor(private readonly sessions: SessionFactsQuery) {}

  async factsOf(
    tx: TransactionContext,
    studentId: string,
    range?: { from: LocalDate; to: LocalDate },
  ): Promise<SessionFact[]> {
    const rows = await this.sessions.factsOf(tx, studentId, range);
    return rows.map((row) => ({
      sessionId: row.sessionId,
      localDate: row.localDate,
      finishedAt: row.finishedAt,
      receivedLocalDate: localDateOf(row.receivedAt, row.timezone),
      durationSeconds: row.durationSeconds,
      completedSets: row.completedSets,
      prescribedSets: row.prescribedSets,
      volumeKg: row.volumeKg,
      strengthSets: row.strengthSets,
    }));
  }

  studentsWithSessions(after: string | null, limit: number): Promise<string[]> {
    return this.sessions.studentsWithFinishedSessions(after, limit);
  }
}
