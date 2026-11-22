import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { UnitOfWork } from '../../../platform/database/index.js';
import { NotFoundError } from '../../../shared-kernel/errors/index.js';
import { buildPage, decodeCursor, type PageEnvelope } from '../../../shared-kernel/http/index.js';
import type { LocalDate } from '../../../shared-kernel/types/index.js';
import { IdentityQueries } from '../../identity/index.js';
import { ExerciseQueries } from '../../library/index.js';
import { PrescribedSessionQuery } from '../../prescription/index.js';
import type { ExecutedItemStatus, ExecutedSession } from '../domain/executed-session.js';
import {
  EXECUTED_SESSION_REPOSITORY,
  type ExecutedSessionRepository,
} from './ports/executed-session.repository.js';
import {
  SESSION_HISTORY_REPOSITORY,
  type SessionHistoryRepository,
} from './ports/session-history.repository.js';
import { SessionPlans } from './session-plans.js';

export interface SessionSummaryView {
  id: string;
  prescribedSessionId: string;
  workoutName: string;
  status: 'IN_PROGRESS' | 'FINISHED';
  closedBy: 'STUDENT' | 'SYSTEM' | null;
  startedAt: string;
  finishedAt: string | null;
  localDate: LocalDate;
  durationSeconds: number | null;
  rpe: number | null;
  volumeKg: number | null;
  completedSets: number | null;
  prescribedSets: number | null;
  /** Decidido pela gamificação (Sprint 7); null até lá. */
  countedForGamification: boolean | null;
}

export interface SessionDetailView extends SessionSummaryView {
  editableUntil: string | null;
  exercises: {
    prescribedItemId: string;
    exercise: { id: string; name: string } | null;
    status: ExecutedItemStatus;
    substitutedFrom: { id: string; name: string } | null;
    note: string | null;
    sets: {
      setId: string;
      setNumber: number;
      loadKg: number;
      reps: number;
      actualRestSeconds: number | null;
      isExtra: boolean;
      completedAt: string;
    }[];
  }[];
}

const cursorSchema = z.object({ startedAt: z.iso.datetime(), id: z.uuid() });

/** GET /me/sessions, /me/sessions/active e /me/sessions/:id, só do próprio aluno. */
@Injectable()
export class SessionHistoryQuery {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(EXECUTED_SESSION_REPOSITORY) private readonly sessions: ExecutedSessionRepository,
    @Inject(SESSION_HISTORY_REPOSITORY) private readonly history: SessionHistoryRepository,
    private readonly prescriptions: PrescribedSessionQuery,
    private readonly plans: SessionPlans,
    private readonly exercises: ExerciseQueries,
    private readonly identity: IdentityQueries,
  ) {}

  async list(
    studentId: string,
    query: { from?: LocalDate; to?: LocalDate; cursor?: string; limit: number },
  ): Promise<PageEnvelope<SessionSummaryView>> {
    const after = query.cursor ? decodeCursor(query.cursor, cursorSchema) : undefined;
    const rows = await this.uow.run((tx) =>
      this.history.listFinished(tx, studentId, {
        from: query.from,
        to: query.to,
        after: after && { startedAt: new Date(after.startedAt), id: after.id },
        limit: query.limit,
      }),
    );
    const names = await this.prescriptions.sessionNames(
      rows.map((row) => row.snapshot.prescribedSessionId),
    );
    return buildPage(
      rows,
      query.limit,
      (row) => summaryOf(row, names.get(row.snapshot.prescribedSessionId) ?? 'Treino'),
      (row) => ({ startedAt: row.snapshot.startedAt.toISOString(), id: row.id }),
    );
  }

  async active(studentId: string): Promise<SessionDetailView | null> {
    const session = await this.uow.run((tx) =>
      this.sessions.findInProgressForStudent(tx, studentId),
    );
    return session ? this.detailOf(session) : null;
  }

  async detail(studentId: string, sessionId: string): Promise<SessionDetailView> {
    const session = await this.uow.run((tx) => this.sessions.findById(tx, sessionId));
    if (!session || session.snapshot.studentId !== studentId || session.snapshot.deletedAt) {
      throw new NotFoundError('Sessão não encontrada.');
    }
    return this.detailOf(session);
  }

  private async detailOf(session: ExecutedSession): Promise<SessionDetailView> {
    const s = session.snapshot;
    const resolved = await this.plans.resolve(s.studentId, s.prescribedSessionId);
    if (!resolved) throw new NotFoundError('Sessão não encontrada.');
    const { sessionEditWindowHours } = await this.identity.getExecutionSettings();
    const statuses = session.itemStatuses(resolved.plan);
    const cards = await this.exercises.cards([
      ...resolved.info.items.map((item) => item.exerciseId),
      ...s.items.flatMap((item) => (item.substituteExerciseId ? [item.substituteExerciseId] : [])),
    ]);
    const nameOf = (id: string) => {
      const card = cards.get(id);
      return card ? { id: card.id, name: card.name } : null;
    };
    return {
      ...summaryOf(session, resolved.info.name),
      editableUntil: session.editableUntil(sessionEditWindowHours)?.toISOString() ?? null,
      exercises: resolved.info.items.map((item) => {
        const state = s.items.find((i) => i.prescribedItemId === item.prescribedItemId);
        const substitute = state?.substituteExerciseId ?? null;
        return {
          prescribedItemId: item.prescribedItemId,
          exercise: nameOf(substitute ?? item.exerciseId),
          status: statuses.get(item.prescribedItemId) ?? 'PENDING',
          substitutedFrom: substitute ? nameOf(item.exerciseId) : null,
          note: state?.note ?? null,
          sets: s.sets
            .filter((set) => set.prescribedItemId === item.prescribedItemId)
            .map((set) => ({
              setId: set.id,
              setNumber: set.setNumber,
              loadKg: set.loadKg,
              reps: set.reps,
              actualRestSeconds: set.actualRestSeconds,
              isExtra: set.isExtra,
              completedAt: set.completedAt.toISOString(),
            })),
        };
      }),
    };
  }
}

function summaryOf(session: ExecutedSession, workoutName: string): SessionSummaryView {
  const s = session.snapshot;
  return {
    id: s.id,
    prescribedSessionId: s.prescribedSessionId,
    workoutName,
    status: s.status,
    closedBy: s.closedBy,
    startedAt: s.startedAt.toISOString(),
    finishedAt: s.finishedAt?.toISOString() ?? null,
    localDate: s.localDate,
    durationSeconds: s.totals?.durationSeconds ?? null,
    rpe: s.rpe,
    volumeKg: s.totals?.volumeKg ?? null,
    completedSets: s.totals?.completedSets ?? null,
    prescribedSets: s.totals?.prescribedSets ?? null,
    countedForGamification: s.gamification?.counted ?? null,
  };
}
