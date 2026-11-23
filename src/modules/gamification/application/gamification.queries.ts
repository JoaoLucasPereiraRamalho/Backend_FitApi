import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { CLOCK, type Clock } from '../../../platform/clock-and-ids/index.js';
import { UnitOfWork } from '../../../platform/database/index.js';
import { NotFoundError, ValidationError } from '../../../shared-kernel/errors/index.js';
import {
  buildPage,
  decodeCursor,
  paged,
  type PageEnvelope,
} from '../../../shared-kernel/http/index.js';
import {
  addDays,
  InvalidLocalDateError,
  localDateOf,
  parseLocalDate,
  weekStartOf,
} from '../../../shared-kernel/time/index.js';
import type { LocalDate } from '../../../shared-kernel/types/index.js';
import { IdentityQueries, type GamificationSettings } from '../../identity/index.js';
import { evaluateBadges, type BadgeProgress } from '../domain/badge-rules/index.js';
import type { BadgeAward, BadgeCategory, BadgeDefinition, TrainingDay } from '../domain/model.js';
import {
  badgeState,
  buildTrack,
  nextStreakGoal,
  percentOf,
  type BadgeState,
  type TrackState,
} from '../domain/overview.js';
import { recalculate } from '../domain/recalculation.js';
import { streakAtRisk } from '../domain/streak-at-risk.js';
import {
  GAMIFICATION_REPOSITORY,
  type GamificationRepository,
  type GamificationState,
  type StoredWeek,
} from './ports/gamification.repository.js';
import { SESSION_FACTS_SOURCE, type SessionFactsSource } from './ports/session-facts.port.js';
import { TRAINER_ROSTER, type TrainerRoster } from './ports/trainer-roster.port.js';
import { validDayRulesOf } from './rules.js';

const FALLBACK_TIMEZONE = 'America/Sao_Paulo';
const RECENT_BADGES = 3;

export interface BadgeSummaryView {
  key: string;
  name: string;
  unlockedAt: string;
}

export interface GamificationOverview {
  weeklyGoalDays: number;
  currentStreak: number;
  bestStreak: number;
  completedWeeks: number;
  currentWeek: {
    weekStart: LocalDate;
    weekEnd: LocalDate;
    trainedDays: number;
    /** Treinos que faltam para a meta da semana. */
    remainingDays: number;
    completed: boolean;
    trainedLocalDates: LocalDate[];
  };
  nextGoal: ReturnType<typeof nextStreakGoal>;
  track: { weekNumber: number; weekStart: LocalDate; state: TrackState }[];
  recentBadges: BadgeSummaryView[];
  streakAtRisk: boolean;
}

export interface WeekView {
  weekStart: LocalDate;
  weekEnd: LocalDate;
  trainedDays: number;
  goalDays: number;
  completed: boolean;
  completedAt: string | null;
  closed: boolean;
}

export interface WeekDetailView extends WeekView {
  days: { localDate: LocalDate; valid: boolean; reason: string | null }[];
}

export interface BadgeView {
  key: string;
  name: string;
  description: string;
  category: BadgeCategory;
  icon: string;
  state: BadgeState;
  progress: BadgeProgress & { percent: number };
  unlockedAt: string | null;
  origin: { type: 'SESSION'; sessionId: string } | { type: 'WEEK'; weekStart: LocalDate } | null;
}

export interface StudentGamificationCard {
  currentStreak: number;
  bestStreak: number;
  completedWeeks: number;
  trainedDaysThisWeek: number;
  goalDays: number;
  latestBadges: BadgeSummaryView[];
}

export interface PortfolioItem {
  student: { id: string; name: string };
  currentStreak: number;
  bestStreak: number;
  latestBadge: BadgeSummaryView | null;
  streakAtRisk: boolean;
}

/** O que o app mostra fora da tela de gamificação (início do treino e pull). */
export interface GamificationSummary {
  currentStreak: number;
  bestStreak: number;
  completedWeeks: number;
  trainedDaysThisWeek: number;
  goalDays: number;
}

const weekCursor = z.object({ weekStart: z.iso.date() });
const offsetCursor = z.object({ offset: z.number().int().nonnegative() });

const EMPTY_STATE: Pick<GamificationState, 'currentStreak' | 'bestStreak' | 'completedWeeks'> = {
  currentStreak: 0,
  bestStreak: 0,
  completedWeeks: 0,
};

/**
 * Leituras da gamificação para os clientes. Só leitura (RN12): nenhum valor é editável por aqui,
 * e tudo vem do que o recálculo gravou ou das mesmas funções de domínio que ele usa.
 */
@Injectable()
export class GamificationQueries {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(GAMIFICATION_REPOSITORY) private readonly store: GamificationRepository,
    @Inject(SESSION_FACTS_SOURCE) private readonly facts: SessionFactsSource,
    @Inject(TRAINER_ROSTER) private readonly roster: TrainerRoster,
    private readonly identity: IdentityQueries,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** GET /me/gamification */
  async overview(studentId: string): Promise<GamificationOverview> {
    const [settings, today] = await Promise.all([this.settings(), this.todayOf(studentId)]);
    const weekStart = weekStartOf(today);
    const weekEnd = addDays(weekStart, 6);
    const { state, weeks, awards, catalog, days } = await this.uow.run(async (tx) => {
      const [state, weeks, awards, catalog, days] = await Promise.all([
        this.store.stateOf(tx, studentId),
        this.store.weeksOf(tx, studentId),
        this.store.awardsOf(tx, studentId),
        this.store.badgeCatalog(tx),
        this.store.daysOf(tx, studentId, { from: weekStart, to: weekEnd }),
      ]);
      return { state, weeks, awards, catalog, days };
    });
    const streak = state ?? EMPTY_STATE;
    const goal = goalOf(weeks, weekStart, settings);
    const trainedLocalDates = days.filter((day) => day.valid).map((day) => day.localDate);
    const completed = trainedLocalDates.length >= goal;
    const owned = new Set(awards.map((award) => award.badgeKey));
    const nextGoal = nextStreakGoal(catalog, owned, streak.currentStreak);
    return {
      weeklyGoalDays: goal,
      currentStreak: streak.currentStreak,
      bestStreak: streak.bestStreak,
      completedWeeks: streak.completedWeeks,
      currentWeek: {
        weekStart,
        weekEnd,
        trainedDays: trainedLocalDates.length,
        remainingDays: Math.max(0, goal - trainedLocalDates.length),
        completed,
        trainedLocalDates,
      },
      nextGoal,
      track: buildTrack({
        currentWeek: weekStart,
        currentWeekCompleted: completed,
        currentStreak: streak.currentStreak,
        targetWeeks: nextGoal?.targetWeeks ?? null,
      }),
      recentBadges: recentBadges(awards, catalog, RECENT_BADGES),
      streakAtRisk: streakAtRisk({
        currentStreak: streak.currentStreak,
        trainedDays: trainedLocalDates.length,
        goalDays: goal,
        today,
      }).atRisk,
    };
  }

  /** GET /me/gamification/weeks: semanas gravadas, da mais recente para a mais antiga. */
  async weeks(
    studentId: string,
    page: { cursor?: string; limit: number },
  ): Promise<PageEnvelope<WeekView>> {
    const currentWeek = weekStartOf(await this.todayOf(studentId));
    const after = page.cursor ? decodeCursor(page.cursor, weekCursor).weekStart : null;
    const weeks = await this.uow.run((tx) => this.store.weeksOf(tx, studentId));
    const rows = weeks
      .filter((week) => week.weekStart <= currentWeek && (!after || week.weekStart < after))
      .sort((a, b) => b.weekStart.localeCompare(a.weekStart))
      .slice(0, page.limit + 1);
    return buildPage(rows, page.limit, toWeekView, (week) => ({ weekStart: week.weekStart }));
  }

  /** GET /me/gamification/weeks/{weekStart} */
  async week(studentId: string, rawWeekStart: string): Promise<WeekDetailView> {
    const weekStart = mondayOf(rawWeekStart);
    const settings = await this.settings();
    const weekEnd = addDays(weekStart, 6);
    const { weeks, days } = await this.uow.run(async (tx) => ({
      weeks: await this.store.weeksOf(tx, studentId),
      days: await this.store.daysOf(tx, studentId, { from: weekStart, to: weekEnd }),
    }));
    const stored = weeks.find((week) => week.weekStart === weekStart);
    const valid = days.filter((day) => day.valid).length;
    const base = stored
      ? toWeekView(stored)
      : toWeekView({
          weekStart,
          trainedDays: valid,
          goalDays: settings.weeklyGoalDays,
          completedAt: null,
          closedAt: null,
        });
    return { ...base, days: days.map(toDayView) };
  }

  /** GET /me/badges: o catálogo com o estado e o progresso do aluno. */
  async badges(
    studentId: string,
    filters: { category?: BadgeCategory; state?: BadgeState } = {},
  ): Promise<BadgeView[]> {
    const views = await this.badgeViews(studentId);
    return views.filter(
      (view) =>
        (!filters.category || view.category === filters.category) &&
        (!filters.state || view.state === filters.state),
    );
  }

  /** GET /me/badges/{badgeKey} */
  async badge(studentId: string, badgeKey: string): Promise<BadgeView> {
    const view = (await this.badgeViews(studentId)).find((item) => item.key === badgeKey);
    if (!view) throw new NotFoundError('Badge não encontrado.');
    return view;
  }

  /** GET /students/{studentId}/gamification (treinador, só leitura). */
  async studentCard(trainerId: string, studentId: string): Promise<StudentGamificationCard> {
    await this.roster.assertTrainerOwnsStudent(trainerId, studentId);
    const [summary, { awards, catalog }] = await Promise.all([
      this.summaryOf(studentId),
      this.uow.run(async (tx) => ({
        awards: await this.store.awardsOf(tx, studentId),
        catalog: await this.store.badgeCatalog(tx),
      })),
    ]);
    return {
      currentStreak: summary.currentStreak,
      bestStreak: summary.bestStreak,
      completedWeeks: summary.completedWeeks,
      trainedDaysThisWeek: summary.trainedDaysThisWeek,
      goalDays: summary.goalDays,
      latestBadges: recentBadges(awards, catalog, RECENT_BADGES),
    };
  }

  /** GET /students/{studentId}/badges: o mesmo catálogo que o aluno vê, só leitura. */
  async studentBadges(
    trainerId: string,
    studentId: string,
    filters: { category?: BadgeCategory; state?: BadgeState } = {},
  ): Promise<BadgeView[]> {
    await this.roster.assertTrainerOwnsStudent(trainerId, studentId);
    return this.badges(studentId, filters);
  }

  /** GET /students/{studentId}/gamification/weeks: o mesmo histórico que o aluno vê. */
  async studentWeeks(
    trainerId: string,
    studentId: string,
    page: { cursor?: string; limit: number },
  ): Promise<PageEnvelope<WeekView>> {
    await this.roster.assertTrainerOwnsStudent(trainerId, studentId);
    return this.weeks(studentId, page);
  }

  /** GET /gamification/portfolio: alunos ativos do treinador, sem ranking entre eles. */
  async portfolio(
    trainerId: string,
    query: {
      atRisk?: boolean;
      sort: 'currentStreak' | 'bestStreak' | 'latestBadgeAt';
      cursor?: string;
      limit: number;
    },
  ): Promise<PageEnvelope<PortfolioItem>> {
    const students = await this.roster.activeStudentsOf(trainerId);
    const ids = students.map((student) => student.id);
    if (ids.length === 0)
      return paged([], { limit: query.limit, hasMore: false, nextCursor: null });
    const now = this.clock.now();
    const [settings, cards] = await Promise.all([
      this.settings(),
      this.identity.getStudentCards(ids),
    ]);
    const todayOf = (id: string) => localDateOf(now, cards.get(id)?.timezone ?? FALLBACK_TIMEZONE);
    // A semana atual mais antiga entre os fusos dos alunos: basta ler as semanas a partir dela.
    const earliestWeek = ids.map((id) => weekStartOf(todayOf(id))).sort()[0]!;
    const { states, awards, weeks, catalog } = await this.uow.run(async (tx) => ({
      states: await this.store.statesOf(tx, ids),
      awards: await this.store.awardsOfMany(tx, ids),
      weeks: await this.store.weeksSince(tx, ids, earliestWeek),
      catalog: await this.store.badgeCatalog(tx),
    }));
    const items = students.map((student): PortfolioItem & { latestAt: number } => {
      const state = states.get(student.id) ?? EMPTY_STATE;
      const today = todayOf(student.id);
      const week = (weeks.get(student.id) ?? []).find((w) => w.weekStart === weekStartOf(today));
      const latest = recentBadges(awards.get(student.id) ?? [], catalog, 1)[0] ?? null;
      return {
        student: { id: student.id, name: student.name },
        currentStreak: state.currentStreak,
        bestStreak: state.bestStreak,
        latestBadge: latest,
        streakAtRisk: streakAtRisk({
          currentStreak: state.currentStreak,
          trainedDays: week?.trainedDays ?? 0,
          goalDays: week?.goalDays ?? settings.weeklyGoalDays,
          today,
        }).atRisk,
        latestAt: latest ? Date.parse(latest.unlockedAt) : 0,
      };
    });
    const sortValue = (item: (typeof items)[number]) =>
      query.sort === 'latestBadgeAt'
        ? item.latestAt
        : query.sort === 'bestStreak'
          ? item.bestStreak
          : item.currentStreak;
    const ordered = items
      .filter((item) => query.atRisk === undefined || item.streakAtRisk === query.atRisk)
      .sort(
        (a, b) =>
          sortValue(b) - sortValue(a) ||
          a.student.name.localeCompare(b.student.name) ||
          a.student.id.localeCompare(b.student.id),
      );
    const offset = query.cursor ? decodeCursor(query.cursor, offsetCursor).offset : 0;
    const window = ordered.slice(offset, offset + query.limit + 1).map((item, i) => ({
      item,
      position: offset + i + 1,
    }));
    return buildPage(
      window,
      query.limit,
      ({ item: { latestAt: _latestAt, ...item } }) => item,
      ({ position }) => ({ offset: position }),
    );
  }

  /** Resumo para o início do treino e o pull do app. */
  async summaryOf(studentId: string): Promise<GamificationSummary> {
    const [settings, today] = await Promise.all([this.settings(), this.todayOf(studentId)]);
    const weekStart = weekStartOf(today);
    const { state, weeks } = await this.uow.run(async (tx) => ({
      state: await this.store.stateOf(tx, studentId),
      weeks: await this.store.weeksOf(tx, studentId),
    }));
    const streak = state ?? EMPTY_STATE;
    const week = weeks.find((w) => w.weekStart === weekStart);
    return {
      currentStreak: streak.currentStreak,
      bestStreak: streak.bestStreak,
      completedWeeks: streak.completedWeeks,
      trainedDaysThisWeek: week?.trainedDays ?? 0,
      goalDays: goalOf(weeks, weekStart, settings),
    };
  }

  private async badgeViews(studentId: string): Promise<BadgeView[]> {
    const [settings, today] = await Promise.all([this.settings(), this.todayOf(studentId)]);
    const { sessions, weeks, awards, catalog } = await this.uow.run(async (tx) => ({
      sessions: await this.facts.factsOf(tx, studentId),
      weeks: await this.store.weeksOf(tx, studentId),
      awards: await this.store.awardsOf(tx, studentId),
      catalog: await this.store.badgeCatalog(tx),
    }));
    const goals = new Map(weeks.map((week) => [week.weekStart, week.goalDays]));
    // O progresso sai das mesmas funções do recálculo, sem gravar nada.
    const result = recalculate({
      sessions,
      today,
      rules: validDayRulesOf(settings),
      lateSyncWindowDays: settings.lateSyncWindowDays,
      goalOf: (weekStart) => goals.get(weekStart) ?? settings.weeklyGoalDays,
    });
    const evaluations = evaluateBadges(catalog, {
      countedSessions: result.countedSessions,
      weeks: result.weeks,
      currentStreak: result.streak.current,
    });
    const owned = new Map(awards.map((award) => [award.badgeKey, award]));
    return catalog.map((badge) => {
      const award = owned.get(badge.key);
      const evaluation = evaluations.get(badge.key);
      const base: BadgeProgress = evaluation?.progress ?? {
        current: 0,
        target: 1,
        unit: 'SESSIONS',
      };
      // Conquistado fica completo mesmo se os dados mudarem depois (RN09).
      const progress = award ? { ...base, current: base.target } : base;
      return {
        key: badge.key,
        name: badge.name,
        description: badge.description,
        category: badge.category,
        icon: badge.icon,
        state: badgeState(award !== undefined, evaluation),
        progress: { ...progress, percent: percentOf(progress) },
        unlockedAt: award?.unlockedAt.toISOString() ?? null,
        origin: award?.origin ?? null,
      };
    });
  }

  private settings(): Promise<GamificationSettings> {
    return this.identity.getGamificationSettings();
  }

  private async todayOf(studentId: string): Promise<LocalDate> {
    const card = (await this.identity.getStudentCards([studentId])).get(studentId);
    return localDateOf(this.clock.now(), card?.timezone ?? FALLBACK_TIMEZONE);
  }
}

const goalOf = (
  weeks: readonly StoredWeek[],
  weekStart: LocalDate,
  settings: GamificationSettings,
) => weeks.find((week) => week.weekStart === weekStart)?.goalDays ?? settings.weeklyGoalDays;

function toWeekView(week: StoredWeek): WeekView {
  return {
    weekStart: week.weekStart,
    weekEnd: addDays(week.weekStart, 6),
    trainedDays: week.trainedDays,
    goalDays: week.goalDays,
    completed: week.completedAt !== null,
    completedAt: week.completedAt?.toISOString() ?? null,
    closed: week.closedAt !== null,
  };
}

const toDayView = (day: TrainingDay) => ({
  localDate: day.localDate,
  valid: day.valid,
  reason: day.reason,
});

function recentBadges(
  awards: readonly BadgeAward[],
  catalog: readonly BadgeDefinition[],
  limit: number,
): BadgeSummaryView[] {
  const names = new Map(catalog.map((badge) => [badge.key, badge.name]));
  return [...awards]
    .sort(
      (a, b) =>
        b.unlockedAt.getTime() - a.unlockedAt.getTime() || a.badgeKey.localeCompare(b.badgeKey),
    )
    .slice(0, limit)
    .map((award) => ({
      key: award.badgeKey,
      name: names.get(award.badgeKey) ?? award.badgeKey,
      unlockedAt: award.unlockedAt.toISOString(),
    }));
}

/** weekStart precisa ser uma segunda-feira válida (AAAA-MM-DD). */
function mondayOf(value: string): LocalDate {
  const invalid = () =>
    new ValidationError([
      { field: 'weekStart', rule: 'monday', message: 'Informe a segunda-feira da semana.' },
    ]);
  let date: LocalDate;
  try {
    date = parseLocalDate(value);
  } catch (error) {
    if (error instanceof InvalidLocalDateError) throw invalid();
    throw error;
  }
  if (weekStartOf(date) !== date) throw invalid();
  return date;
}
