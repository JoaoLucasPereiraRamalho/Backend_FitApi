import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { CLOCK, type Clock } from '../../../platform/clock-and-ids/index.js';
import { UnitOfWork } from '../../../platform/database/index.js';
import { decodeCursor, encodeCursor } from '../../../shared-kernel/http/index.js';
import { ExerciseQueries } from '../../library/index.js';
import { PrescribedSessionQuery } from '../../prescription/index.js';
import { PULL_SOURCES, type PullSources } from './ports/pull-sources.port.js';
import {
  SESSION_HISTORY_REPOSITORY,
  type SessionChangesRepository,
} from './ports/session-history.repository.js';

/** Mudanças de sessão por página; com mais, o app chama de novo na hora com o cursor novo. */
export const PULL_PAGE = 100;
/**
 * Atraso de segurança: só entra o que mudou até alguns segundos atrás, para uma transação que
 * ainda não terminou (com updatedAt anterior) não ficar para trás do cursor.
 */
export const PULL_SAFETY_LAG_MS = 5_000;

const cursorSchema = z.object({
  v: z.literal(1),
  mesocycleId: z.uuid().nullable(),
  mesocycleVersion: z.number().int().nullable(),
  exercisesAt: z.iso.datetime().nullable(),
  session: z.object({ at: z.iso.datetime(), id: z.uuid() }).nullable(),
});

type PullCursor = z.infer<typeof cursorSchema>;

export interface SyncPullView {
  activeMesocycle: { id: string; version: number } | null;
  /** O app baixa GET /me/mesocycle/active de novo (ficha nova, versão nova ou exercício alterado). */
  mesocycleChanged: boolean;
  link: { status: 'ACTIVE' | 'NONE'; trainerId: string | null };
  gamification: { currentStreak: number; bestStreak: number; completedWeeks: number };
  /** Mensagens na Sprint 8. */
  newMessages: null;
  unreadNotifications: number;
  /** Sessões que mudaram no servidor (ex.: fechada por inatividade, excluída). */
  sessionChanges: {
    sessionId: string;
    status: 'IN_PROGRESS' | 'FINISHED';
    closedBy: 'STUDENT' | 'SYSTEM' | null;
    finishedAt: string | null;
    deleted: boolean;
    updatedAt: string;
  }[];
  hasMore: boolean;
  nextPullCursor: string;
}

/**
 * GET /sync/pull: o cursor guarda o estado que o app já tem (ficha e versão, última mudança dos
 * exercícios, posição na lista de mudanças de sessão). Comparar estados e seguir uma ordem
 * estável (updatedAt, id) é o que garante não perder nem repetir mudança.
 */
@Injectable()
export class SyncPullQuery {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(SESSION_HISTORY_REPOSITORY) private readonly changes: SessionChangesRepository,
    private readonly prescriptions: PrescribedSessionQuery,
    private readonly exercises: ExerciseQueries,
    @Inject(PULL_SOURCES) private readonly sources: PullSources,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(studentId: string, rawCursor?: string): Promise<SyncPullView> {
    const previous = rawCursor ? decodeCursor(rawCursor, cursorSchema) : null;
    const until = new Date(this.clock.now().getTime() - PULL_SAFETY_LAG_MS);

    const plan = await this.prescriptions.activeForStudent(studentId);
    const exerciseIds = plan?.sessions.flatMap((s) => s.items.map((i) => i.exerciseId)) ?? [];
    const exercisesAt = (await this.exercises.lastChangedAt(exerciseIds))?.toISOString() ?? null;
    const [trainerId, unreadNotifications, gamification] = await Promise.all([
      this.sources.activeTrainerOf(studentId),
      this.sources.unreadNotifications(studentId),
      this.sources.gamificationOf(studentId),
    ]);

    const mesocycleChanged =
      previous === null
        ? plan !== null
        : previous.mesocycleId !== (plan?.mesocycleId ?? null) ||
          previous.mesocycleVersion !== (plan?.version ?? null) ||
          previous.exercisesAt !== exercisesAt;

    const { page, hasMore, position } = await this.uow.run(async (tx) => {
      if (!previous) {
        // Primeira chamada: o estado inicial vem pelo resto da resposta; as mudanças começam aqui.
        const latest = await this.changes.latestChange(tx, studentId, until);
        return { page: [], hasMore: false, position: latest };
      }
      const after = previous.session
        ? { updatedAt: new Date(previous.session.at), id: previous.session.id }
        : null;
      const rows = await this.changes.changesSince(tx, studentId, after, until, PULL_PAGE);
      const visible = rows.slice(0, PULL_PAGE);
      const last = visible.at(-1);
      return {
        page: visible,
        hasMore: rows.length > PULL_PAGE,
        position: last ? { updatedAt: last.updatedAt, id: last.sessionId } : after,
      };
    });

    const next: PullCursor = {
      v: 1,
      mesocycleId: plan?.mesocycleId ?? null,
      mesocycleVersion: plan?.version ?? null,
      exercisesAt,
      session: position ? { at: position.updatedAt.toISOString(), id: position.id } : null,
    };
    return {
      activeMesocycle: plan ? { id: plan.mesocycleId, version: plan.version } : null,
      mesocycleChanged,
      link: { status: trainerId ? 'ACTIVE' : 'NONE', trainerId },
      gamification: {
        currentStreak: gamification.currentStreak,
        bestStreak: gamification.bestStreak,
        completedWeeks: gamification.completedWeeks,
      },
      newMessages: null,
      unreadNotifications,
      sessionChanges: page.map((change) => ({
        sessionId: change.sessionId,
        status: change.status,
        closedBy: change.closedBy,
        finishedAt: change.finishedAt?.toISOString() ?? null,
        deleted: change.deleted,
        updatedAt: change.updatedAt.toISOString(),
      })),
      hasMore,
      nextPullCursor: encodeCursor(next),
    };
  }
}
