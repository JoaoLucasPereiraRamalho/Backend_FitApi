import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../../platform/clock-and-ids/index.js';
import { UnitOfWork } from '../../../platform/database/index.js';
import { OutboxWriter } from '../../../platform/outbox/index.js';
import { addDays, localDateOf, weekStartOf } from '../../../shared-kernel/time/index.js';
import type { LocalDate } from '../../../shared-kernel/types/index.js';
import { IdentityQueries } from '../../identity/index.js';
import { WEEK_CLOSED, type WeekClosedPayload } from '../domain/events.js';
import { computeStreak } from '../domain/streak.js';
import {
  GAMIFICATION_REPOSITORY,
  type GamificationRepository,
} from './ports/gamification.repository.js';
import { RecalculateStudentGamificationUseCase } from './recalculate-student-gamification.use-case.js';

const BATCH = 200;
/** O fuso mais adiantado (UTC+14): nenhum aluno tem semana encerrada depois da dele. */
const EARLIEST_ZONE = 'Pacific/Kiritimati';
const FALLBACK_TIMEZONE = 'America/Sao_Paulo';

/**
 * Fecha as semanas que já terminaram no fuso de cada aluno (domingo 23:59 local passou): marca a
 * semana (concluída ou não), atualiza a sequência pelo recálculo e registra o marco no outbox.
 * Fechar de novo não muda nada: closedThrough guarda a última semana fechada.
 */
@Injectable()
export class CloseWeeksUseCase {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(GAMIFICATION_REPOSITORY) private readonly store: GamificationRepository,
    private readonly recalculation: RecalculateStudentGamificationUseCase,
    private readonly identity: IdentityQueries,
    private readonly outbox: OutboxWriter,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(): Promise<number> {
    const now = this.clock.now();
    const before = addDays(weekStartOf(localDateOf(now, EARLIEST_ZONE)), -7);
    const { weeklyGoalDays } = await this.identity.getGamificationSettings();
    let closed = 0;
    let after: string | null = null;
    for (;;) {
      const page = await this.uow.run((tx) => this.store.statesToClose(tx, before, after, BATCH));
      const cards = await this.identity.getStudentCards(page.map((row) => row.studentId));
      for (const candidate of page) {
        const timezone = cards.get(candidate.studentId)?.timezone ?? FALLBACK_TIMEZONE;
        const lastEnded = addDays(weekStartOf(localDateOf(now, timezone)), -7);
        if (candidate.closedThrough !== null && candidate.closedThrough >= lastEnded) continue;
        await this.closeUpTo(candidate.studentId, lastEnded, { timezone, weeklyGoalDays });
        closed += 1;
      }
      if (page.length < BATCH) return closed;
      after = page.at(-1)?.studentId ?? null;
    }
  }

  private closeUpTo(
    studentId: string,
    lastEnded: LocalDate,
    context: { timezone: string; weeklyGoalDays: number },
  ): Promise<void> {
    const now = this.clock.now();
    return this.uow.run(async (tx) => {
      const outcome = await this.recalculation.inTransaction(tx, studentId);
      const closedThrough = outcome.state.closedThrough;
      // Semanas entre a última fechada e a que acabou agora (o worker pode ter ficado parado).
      const first = closedThrough === null ? lastEnded : addDays(closedThrough, 7);
      for (let week = first; week <= lastEnded; week = addDays(week, 7)) {
        const goalDays =
          outcome.weeks.find((w) => w.weekStart === week)?.goalDays ?? context.weeklyGoalDays;
        await this.store.closeWeek(tx, studentId, {
          weekStart: week,
          goalDays,
          timezone: context.timezone,
          at: now,
        });
      }
      await this.store.saveState(tx, studentId, { ...outcome.state, closedThrough: lastEnded });

      const completed = outcome.weeks.some((w) => w.weekStart === lastEnded && w.completed);
      // Sequência no domingo da semana que fechou (ela ainda em andamento): a que se perdeu.
      const before = computeStreak(outcome.weeks, addDays(lastEnded, 6)).current;
      const payload: WeekClosedPayload = {
        studentId,
        weekStart: lastEnded,
        completed,
        currentStreak: outcome.state.currentStreak,
        brokenStreak: completed ? 0 : before,
      };
      await this.outbox.append(tx, { type: WEEK_CLOSED, payload });
    });
  }
}
