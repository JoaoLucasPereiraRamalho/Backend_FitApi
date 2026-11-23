import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../../platform/clock-and-ids/index.js';
import { UnitOfWork } from '../../../platform/database/index.js';
import { NotFoundError } from '../../../shared-kernel/errors/index.js';
import {
  localDateOf,
  weekDates,
  weekdayOf,
  weekStartOf,
} from '../../../shared-kernel/time/index.js';
import type { LocalDate, Weekday } from '../../../shared-kernel/types/index.js';
import { PULL_SOURCES, type PullSources } from './ports/pull-sources.port.js';
import { IdentityQueries } from '../../identity/index.js';
import { ExerciseQueries } from '../../library/index.js';
import {
  PrescribedSessionQuery,
  type ActivePlanInfo,
  type PrescribedSessionInfo,
} from '../../prescription/index.js';
import {
  EXECUTED_SESSION_REPOSITORY,
  type ExecutedSessionRepository,
} from './ports/executed-session.repository.js';
import {
  SESSION_HISTORY_REPOSITORY,
  type PreviousSet,
  type SessionHistoryRepository,
} from './ports/session-history.repository.js';

export interface TodayWorkoutView {
  greetingName: string;
  workout: {
    prescribedSessionId: string;
    mesocycleId: string;
    name: string;
    subtitle: string | null;
    order: number;
    estimatedMinutes: number;
    exerciseCount: number;
    items: {
      prescribedItemId: string;
      order: number;
      exercise: { id: string; name: string; thumbnailUrl: string | null } | null;
      sets: number;
      repsMin: number;
      repsMax: number;
      restSeconds: number;
      cadence: string | null;
      note: string | null;
      group: { key: string; type: 'BISET' | 'SUPERSET' | 'CIRCUIT' } | null;
      previousSets: PreviousSet[];
      canSubstitute: boolean;
    }[];
  } | null;
  weekFrequency: { localDate: LocalDate; weekday: Weekday; trained: boolean; isToday: boolean }[];
  /** Vem do módulo de mensagens (Sprint 6); null até lá. */
  lastTrainerMessage: null;
  /** Decidido pela gamificação; o app só mostra. */
  gamification: { currentStreak: number; trainedDaysThisWeek: number; goalDays: number };
  activeSession: { sessionId: string; prescribedSessionId: string; startedAt: string } | null;
}

/**
 * GET /me/workouts/today (ESTRUTURA.md, GetTodayWorkout): a sessão em andamento, se houver; senão
 * a próxima da rotação depois da última finalizada (A, B, C... e volta). A semana é a do fuso do
 * aluno, de segunda a domingo.
 */
@Injectable()
export class GetTodayWorkoutQuery {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(EXECUTED_SESSION_REPOSITORY) private readonly sessions: ExecutedSessionRepository,
    @Inject(SESSION_HISTORY_REPOSITORY) private readonly history: SessionHistoryRepository,
    private readonly prescriptions: PrescribedSessionQuery,
    private readonly exercises: ExerciseQueries,
    private readonly identity: IdentityQueries,
    @Inject(PULL_SOURCES) private readonly sources: PullSources,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(studentId: string): Promise<TodayWorkoutView> {
    const card = (await this.identity.getStudentCards([studentId])).get(studentId);
    if (!card) throw new NotFoundError('Aluno não encontrado.');
    const today = localDateOf(this.clock.now(), card.timezone);
    const week = weekDates(weekStartOf(today));
    const [plan, gamification] = await Promise.all([
      this.prescriptions.activeForStudent(studentId),
      this.sources.gamificationOf(studentId),
    ]);

    const { active, last, trained } = await this.uow.run(async (tx) => ({
      active: await this.sessions.findInProgressForStudent(tx, studentId),
      last: plan
        ? await this.history.lastFinishedOf(
            tx,
            studentId,
            plan.sessions.map((s) => s.prescribedSessionId),
          )
        : null,
      trained: new Set(await this.history.trainedDays(tx, studentId, week[0]!, week[6]!)),
    }));

    const next = plan
      ? this.pick(
          plan,
          active?.snapshot.prescribedSessionId ?? null,
          last?.snapshot.prescribedSessionId ?? null,
        )
      : null;

    return {
      greetingName: card.name.trim().split(/\s+/)[0] ?? card.name,
      workout: next ? await this.workoutView(studentId, next) : null,
      weekFrequency: week.map((localDate) => ({
        localDate,
        weekday: weekdayOf(localDate),
        trained: trained.has(localDate),
        isToday: localDate === today,
      })),
      lastTrainerMessage: null,
      gamification: {
        currentStreak: gamification.currentStreak,
        trainedDaysThisWeek: gamification.trainedDaysThisWeek,
        goalDays: gamification.goalDays,
      },
      activeSession: active
        ? {
            sessionId: active.id,
            prescribedSessionId: active.snapshot.prescribedSessionId,
            startedAt: active.snapshot.startedAt.toISOString(),
          }
        : null,
    };
  }

  /** Em andamento manda; senão a seguinte à última feita; sem histórico, a primeira. */
  private pick(
    plan: ActivePlanInfo,
    inProgressId: string | null,
    lastId: string | null,
  ): PrescribedSessionInfo | null {
    const ordered = [...plan.sessions].sort((a, b) => a.order - b.order);
    const current = ordered.find((s) => s.prescribedSessionId === inProgressId);
    if (current) return current;
    const lastIndex = ordered.findIndex((s) => s.prescribedSessionId === lastId);
    return ordered[(lastIndex + 1) % ordered.length] ?? null;
  }

  private async workoutView(
    studentId: string,
    session: PrescribedSessionInfo,
  ): Promise<NonNullable<TodayWorkoutView['workout']>> {
    const exerciseIds = session.items.map((item) => item.exerciseId);
    const [cards, alternatives, previous] = await Promise.all([
      this.exercises.cards(exerciseIds),
      this.exercises.alternativeIds(exerciseIds, session.ownerId),
      this.uow.run((tx) => this.history.previousSets(tx, studentId, exerciseIds)),
    ]);
    return {
      prescribedSessionId: session.prescribedSessionId,
      mesocycleId: session.mesocycleId,
      name: session.name,
      subtitle: session.subtitle,
      order: session.order,
      estimatedMinutes: session.estimatedMinutes,
      exerciseCount: session.items.length,
      items: session.items.map((item) => {
        const card = cards.get(item.exerciseId);
        return {
          prescribedItemId: item.prescribedItemId,
          order: item.order,
          exercise: card ? { id: card.id, name: card.name, thumbnailUrl: card.thumbnailUrl } : null,
          sets: item.sets,
          repsMin: item.repsMin,
          repsMax: item.repsMax,
          restSeconds: item.restSeconds,
          cadence: item.cadence,
          note: item.note,
          group: item.group,
          previousSets: previous.get(item.exerciseId) ?? [],
          canSubstitute: (alternatives.get(item.exerciseId) ?? []).length > 0,
        };
      }),
    };
  }
}
