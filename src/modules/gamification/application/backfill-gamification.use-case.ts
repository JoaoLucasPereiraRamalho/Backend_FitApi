import { Inject, Injectable, Logger } from '@nestjs/common';
import { RecalculateStudentGamificationUseCase } from './recalculate-student-gamification.use-case.js';
import { SESSION_FACTS_SOURCE, type SessionFactsSource } from './ports/session-facts.port.js';

const PAGE = 100;

/**
 * Recalcula do histórico todos os alunos com sessão finalizada (ou só os pedidos), em lotes, sem
 * avisar ninguém (RF-G12). Usado no lançamento do módulo e depois de mudar uma regra. Cada aluno
 * na sua transação, pelo mesmo caso de uso do recálculo incremental: o resultado é o mesmo.
 */
@Injectable()
export class BackfillGamificationUseCase {
  private readonly logger = new Logger(BackfillGamificationUseCase.name);

  constructor(
    private readonly recalculation: RecalculateStudentGamificationUseCase,
    @Inject(SESSION_FACTS_SOURCE) private readonly facts: SessionFactsSource,
  ) {}

  async execute(studentIds?: readonly string[]): Promise<number> {
    if (studentIds && studentIds.length > 0) {
      for (const id of new Set(studentIds)) await this.recalculate(id);
      return new Set(studentIds).size;
    }
    let done = 0;
    let after: string | null = null;
    for (;;) {
      const page = await this.facts.studentsWithSessions(after, PAGE);
      for (const id of page) await this.recalculate(id);
      done += page.length;
      this.logger.log({ done }, 'backfill da gamificação em andamento');
      if (page.length < PAGE) return done;
      after = page.at(-1) ?? null;
    }
  }

  private async recalculate(studentId: string): Promise<void> {
    await this.recalculation.execute(studentId, { notify: false });
  }
}
