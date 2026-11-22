import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../../platform/clock-and-ids/index.js';
import { UnitOfWork, type TransactionContext } from '../../../platform/database/index.js';
import { addDays, localDateOf, weekStartOf } from '../../../shared-kernel/time/index.js';
import { IdentityQueries } from '../../identity/index.js';
import { recalculate, type RecalculationResult } from '../domain/recalculation.js';
import {
  GAMIFICATION_REPOSITORY,
  type GamificationRepository,
  type GamificationState,
} from './ports/gamification.repository.js';
import { SESSION_FACTS_SOURCE, type SessionFactsSource } from './ports/session-facts.port.js';
import { validDayRulesOf } from './rules.js';

/** Fuso usado quando o aluno não é encontrado (conta removida): o mesmo padrão do cadastro. */
const FALLBACK_TIMEZONE = 'America/Sao_Paulo';

export interface RecalculationOutcome extends RecalculationResult {
  state: GamificationState;
}

/**
 * Única fonte de verdade do resultado da gamificação: lê todas as sessões finalizadas do aluno,
 * recalcula dias, semanas e sequência e regrava as tabelas. Rodar de novo com os mesmos fatos dá
 * o mesmo estado. O gancho da finalização, os jobs e o backfill passam todos por aqui.
 */
@Injectable()
export class RecalculateStudentGamificationUseCase {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(GAMIFICATION_REPOSITORY) private readonly store: GamificationRepository,
    @Inject(SESSION_FACTS_SOURCE) private readonly facts: SessionFactsSource,
    private readonly identity: IdentityQueries,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  execute(studentId: string): Promise<RecalculationOutcome> {
    return this.uow.run((tx) => this.inTransaction(tx, studentId));
  }

  /** Na transação de quem chama (o gancho do SESSION_FINISH, RNF07). */
  async inTransaction(tx: TransactionContext, studentId: string): Promise<RecalculationOutcome> {
    const settings = await this.identity.getGamificationSettings();
    const timezone =
      (await this.identity.getStudentCards([studentId])).get(studentId)?.timezone ??
      FALLBACK_TIMEZONE;
    const now = this.clock.now();
    const today = localDateOf(now, timezone);

    await this.store.lockStudent(tx, studentId);
    const [sessions, storedWeeks, previous] = await Promise.all([
      this.facts.factsOf(tx, studentId),
      this.store.weeksOf(tx, studentId),
      this.store.stateOf(tx, studentId),
    ]);
    const goals = new Map(storedWeeks.map((week) => [week.weekStart, week.goalDays]));
    const result = recalculate({
      sessions,
      today,
      rules: validDayRulesOf(settings),
      goalOf: (weekStart) => goals.get(weekStart) ?? settings.weeklyGoalDays,
    });

    await this.store.replaceDays(tx, studentId, result.days, now);
    await this.store.saveWeeks(tx, studentId, result.weeks, { timezone, at: now });
    const state: GamificationState = {
      currentStreak: result.streak.current,
      bestStreak: result.streak.best,
      completedWeeks: result.streak.completedWeeks,
      countedSessions: result.countedSessions.length,
      totalVolumeKg:
        Math.round(result.countedSessions.reduce((sum, s) => sum + s.volumeKg, 0) * 100) / 100,
      // Aluno novo: nada antes da semana passada para o weekly-close fechar.
      closedThrough: previous?.closedThrough ?? addDays(weekStartOf(today), -14),
      streakAtRiskNotifiedOn: previous?.streakAtRiskNotifiedOn ?? null,
      recalculatedAt: now,
    };
    await this.store.saveState(tx, studentId, state);
    return { ...result, state };
  }
}
