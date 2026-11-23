import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../../platform/clock-and-ids/index.js';
import { UnitOfWork, type TransactionContext } from '../../../platform/database/index.js';
import { OutboxWriter } from '../../../platform/outbox/index.js';
import { addDays, localDateOf, weekStartOf } from '../../../shared-kernel/time/index.js';
import { IdentityQueries } from '../../identity/index.js';
import { changedOrigins, newAwards } from '../domain/awards.js';
import { evaluateBadges, type BadgeEvaluation } from '../domain/badge-rules/index.js';
import { BADGE_UNLOCKED, type BadgeUnlockedPayload } from '../domain/events.js';
import type { BadgeDefinition } from '../domain/model.js';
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

export interface UnlockedBadge {
  key: string;
  name: string;
  icon: string;
  unlockedAt: Date;
}

export interface RecalculationOutcome extends RecalculationResult {
  state: GamificationState;
  badges: Map<string, BadgeEvaluation>;
  /** Concedidos neste recálculo (vazio quando nada novo foi atingido). */
  unlocked: UnlockedBadge[];
}

export interface RecalculationOptions {
  /** false no backfill: calcula do histórico sem avisar o aluno (RF-G12). */
  notify?: boolean;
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
    private readonly outbox: OutboxWriter,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  execute(studentId: string, options: RecalculationOptions = {}): Promise<RecalculationOutcome> {
    return this.uow.run((tx) => this.inTransaction(tx, studentId, options));
  }

  /** Na transação de quem chama (o gancho do SESSION_FINISH, RNF07). */
  async inTransaction(
    tx: TransactionContext,
    studentId: string,
    options: RecalculationOptions = {},
  ): Promise<RecalculationOutcome> {
    const settings = await this.identity.getGamificationSettings();
    const timezone =
      (await this.identity.getStudentCards([studentId])).get(studentId)?.timezone ??
      FALLBACK_TIMEZONE;
    const now = this.clock.now();
    const today = localDateOf(now, timezone);

    await this.store.lockStudent(tx, studentId);
    const [sessions, storedWeeks, previous, catalog, owned] = await Promise.all([
      this.facts.factsOf(tx, studentId),
      this.store.weeksOf(tx, studentId),
      this.store.stateOf(tx, studentId),
      this.store.badgeCatalog(tx),
      this.store.awardsOf(tx, studentId),
    ]);
    const goals = new Map(storedWeeks.map((week) => [week.weekStart, week.goalDays]));
    const result = recalculate({
      sessions,
      today,
      rules: validDayRulesOf(settings),
      lateSyncWindowDays: settings.lateSyncWindowDays,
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
      // Aluno novo: o weekly-close começa pela semana atual (nada antes dela para fechar).
      closedThrough: previous?.closedThrough ?? addDays(weekStartOf(today), -7),
      streakAtRiskNotifiedOn: previous?.streakAtRiskNotifiedOn ?? null,
      recalculatedAt: now,
    };
    await this.store.saveState(tx, studentId, state);

    const badges = evaluateBadges(catalog, {
      countedSessions: result.countedSessions,
      weeks: result.weeks,
      currentStreak: result.streak.current,
    });
    await this.store.refreshAwardOrigins(tx, studentId, changedOrigins(badges, owned));
    const candidates = newAwards(badges, new Set(owned.map((award) => award.badgeKey)), now);
    const inserted = new Set(await this.store.insertAwards(tx, studentId, candidates));
    const unlocked = candidates
      .filter((award) => inserted.has(award.badgeKey))
      .flatMap((award) => {
        const badge = catalog.find((item) => item.key === award.badgeKey);
        return badge ? [unlockedBadge(badge, award.unlockedAt)] : [];
      });
    if (options.notify !== false) {
      for (const badge of unlocked) await this.outbox.append(tx, badgeUnlocked(studentId, badge));
    }
    return { ...result, state, badges, unlocked };
  }
}

const unlockedBadge = (badge: BadgeDefinition, unlockedAt: Date): UnlockedBadge => ({
  key: badge.key,
  name: badge.name,
  icon: badge.icon,
  unlockedAt,
});

function badgeUnlocked(
  studentId: string,
  badge: UnlockedBadge,
): { type: typeof BADGE_UNLOCKED; payload: BadgeUnlockedPayload } {
  return {
    type: BADGE_UNLOCKED,
    payload: {
      studentId,
      badgeKey: badge.key,
      badgeName: badge.name,
      unlockedAt: badge.unlockedAt.toISOString(),
    },
  };
}
